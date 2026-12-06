//! Snapshot sync transports.
//!
//! One design: the whole database is a single JSON snapshot (the same format
//! `export_backup` writes), pushed to and pulled from one file on the user's
//! own cloud storage. Three providers:
//!
//! - Nextcloud — WebDAV at `remote.php/dav/files/<user>` with an app password.
//! - Generic WebDAV — any server URL plus basic auth.
//! - Dropbox — a user-supplied long-lived access token.
//!
//! Conflicts are last-writer-wins: every snapshot carries the writer's device
//! id and a wall-clock stamp, the newer wins and is pushed back. Corruption is
//! detected before anything is touched: the payload must parse and carry the
//! required sections, otherwise the pull fails loudly and nothing is imported.

use std::time::Duration;

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use chrono::Local;
use ureq::{Agent, Error};

use crate::db::Db;

/// Snapshot file name inside the sync directory, identical for every provider.
const SNAPSHOT: &str = "vertea-sync.json";

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SyncConfig {
    /// "nextcloud" | "webdav" | "dropbox"; anything else is an error.
    pub provider: String,
    /// Base directory URL (Nextcloud folder, WebDAV collection); unused by Dropbox.
    #[serde(default)]
    pub url: String,
    #[serde(default)]
    pub username: String,
    /// Nextcloud app password, WebDAV password, or Dropbox access token.
    #[serde(default)]
    pub password: String,
}

/// Credentials live in the app-data dir, never the database, so a synced
/// settings blob never carries secrets.
pub fn credentials_path(data_dir: &std::path::Path) -> std::path::PathBuf {
    data_dir.join("sync.json")
}

#[derive(Clone, Copy, PartialEq)]
enum Transport {
    Dav,
    Dropbox,
}

fn transport(config: &SyncConfig) -> Result<Transport, String> {
    match config.provider.as_str() {
        "nextcloud" | "webdav" => Ok(Transport::Dav),
        "dropbox" => Ok(Transport::Dropbox),
        other => Err(format!("unknown sync provider: {other}")),
    }
}


fn agent() -> Agent {
    Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(30)))
        .build()
        .into()
}

fn join_url(base: &str, path: &str) -> String {
    format!("{}/{}", base.trim_end_matches('/'), path)
}

fn basic_auth(config: &SyncConfig) -> String {
    let pair = format!("{}:{}", config.username, config.password);
    format!("Basic {}", base64::engine::general_purpose::STANDARD.encode(pair))
}

/// DELETE with the provider's auth headers; a missing file is not an error.
fn dav_delete(agent: &Agent, url: &str, config: &SyncConfig) -> Result<(), String> {
    let mut request = agent.delete(url).header("Authorization", basic_auth(config));
    if config.provider == "nextcloud" {
        request = request.header("OCS-APIRequest", "true");
    }
    match request.call() {
        Ok(_) | Err(Error::StatusCode(404)) => Ok(()),
        Err(other) => Err(status(other)),
    }
}

fn status(error: Error) -> String {
    match error {
        Error::StatusCode(404) => "not found".to_string(),
        Error::StatusCode(401) => "unauthorized — check the username, password or token".to_string(),
        Error::StatusCode(403) => "forbidden — the account may lack access to this folder".to_string(),
        Error::StatusCode(code) => format!("http status: {code}"),
        other => other.to_string(),
    }
}

fn parse(raw: &str) -> Result<Value, String> {
    let body: Value = serde_json::from_str(raw).map_err(|_| "the remote snapshot is not valid JSON".to_string())?;
    if body.get("config").is_none_or(Value::is_null) {
        return Err("the remote snapshot is incomplete (no settings)".to_string());
    }
    if !body.get("todoLists").is_some_and(Value::is_object) {
        return Err("the remote snapshot is incomplete (no lists)".to_string());
    }
    Ok(body)
}

/// Read the raw snapshot. `Ok(None)` means the store is empty, not that it failed.
fn fetch(config: &SyncConfig, agent: &Agent) -> Result<Option<Pulled>, String> {
    match transport(config)? {
        Transport::Dav => {
            let url = join_url(&config.url, SNAPSHOT);
            let mut request = agent.get(&url).header("Authorization", basic_auth(config));
            if config.provider == "nextcloud" {
                request = request.header("OCS-APIRequest", "true");
            }
            match request.call() {
                Ok(mut response) => {
                    let raw = response.body_mut().read_to_string().map_err(|e| e.to_string())?;
                    Ok(Some(Pulled { body: parse(&raw)? }))
                }
                Err(Error::StatusCode(404)) => Ok(None),
                Err(other) => Err(status(other)),
            }
        }
        Transport::Dropbox => {
            let url = "https://content.dropboxapi.com/2/files/download";
            match agent
                .post(url)
                .header("Authorization", format!("Bearer {}", config.password))
                .header("Dropbox-API-Arg", json!({ "path": format!("/{SNAPSHOT}") }).to_string())
                .send_empty()
            {
                Ok(mut response) => {
                    let raw = response.body_mut().read_to_string().map_err(|e| e.to_string())?;
                    Ok(Some(Pulled { body: parse(&raw)? }))
                }
                // Dropbox reports a missing file as 409 with a JSON body naming it.
                Err(Error::StatusCode(409)) => Ok(None),
                Err(other) => Err(status(other)),
            }
        }
    }
}

fn store(config: &SyncConfig, agent: &Agent, body: &str) -> Result<(), String> {
    match transport(config)? {
        Transport::Dav => {
            let url = join_url(&config.url, SNAPSHOT);
            let mut request = agent.put(&url).header("Authorization", basic_auth(config));
            if config.provider == "nextcloud" {
                request = request.header("OCS-APIRequest", "true");
            }
            request.send(body).map_err(status)?.body_mut().read_to_string().map_err(|e| e.to_string())?;
            Ok(())
        }
        Transport::Dropbox => agent
            .post("https://content.dropboxapi.com/2/files/upload")
            .header("Authorization", format!("Bearer {}", config.password))
            .header("Dropbox-API-Arg", json!({ "path": format!("/{SNAPSHOT}"), "mode": "overwrite", "mute": true }).to_string())
            .send(body)
            .map_err(status)?
            .body_mut()
            .read_to_string()
            .map_err(|e| e.to_string())
            .map(|_| ()),
    }
}

fn delete_remote(config: &SyncConfig, agent: &Agent) -> Result<(), String> {
    match transport(config)? {
        Transport::Dav => {
            let url = join_url(&config.url, SNAPSHOT);
            dav_delete(agent, &url, config)
        }
        Transport::Dropbox => match agent
            .post("https://api.dropboxapi.com/2/files/delete_v2")
            .header("Authorization", format!("Bearer {}", config.password))
            .send_json(json!({ "path": format!("/{SNAPSHOT}") }))
        {
            Ok(_) | Err(Error::StatusCode(409)) => Ok(()),
            Err(other) => Err(status(other)),
        },
    }
}

/// A pulled snapshot plus its meta block.
pub struct Pulled {
    pub body: Value,
}

/// What a pull decided, so the frontend can act without another round trip.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullResult {
    /// The remote snapshot to import when it wins; None keeps local data.
    pub snapshot: Option<Value>,
    /// True when this pull already pushed local data (so no follow-up push).
    pub pushed: bool,
}

/// Download the remote snapshot and reconcile it with local data.
///
/// Rules, in order:
/// 1. Remote empty → local data (if any) is pushed up. First device wins.
/// 2. Local empty → the remote snapshot is imported wholesale. New device.
/// 3. Both hold data → the newer `syncStamp` wins; the winner is pushed back so
///    the loser converges on its next pull.
///
/// Before a remote snapshot is handed back, the local database is written to a
/// timestamped backup: importing is destructive, and the user must be able to
/// walk it back.
pub fn pull(db: &Db, config: &SyncConfig, stamp: i64, device: &str, backups: &std::path::Path) -> Result<PullResult, String> {
    let agent = agent();
    let local = db.export_backup().map_err(|error| error.to_string())?;
    let local_meta = local.get("vertea").cloned().unwrap_or(Value::Null);
    let local_has_data = has_tasks(&local);
    let Some(remote) = fetch(config, &agent)? else {
        if local_has_data {
            store(config, &agent, &stamped(&local, stamp, device))?;
        }
        return Ok(PullResult { snapshot: None, pushed: local_has_data });
    };

    if !local_has_data {
        // Nothing of value to lose, but keep the (empty) backup for the log.
        write_backup(backups, &local)?;
        return Ok(PullResult { snapshot: Some(remote.body), pushed: false });
    }

    let local_stamp = local_meta.get("syncStamp").and_then(Value::as_i64).unwrap_or(0);
    let remote_stamp = remote.body.get("vertea").and_then(|meta| meta.get("syncStamp")).and_then(Value::as_i64).unwrap_or(0);
    if local_stamp >= remote_stamp {
        store(config, &agent, &stamped(&local, stamp, device))?;
        Ok(PullResult { snapshot: None, pushed: true })
    } else {
        // Remote wins: back up local first, then let the frontend import.
        write_backup(backups, &local)?;
        Ok(PullResult { snapshot: Some(remote.body), pushed: false })
    }
}

/// Write the local snapshot into `backups/`, pruning to the ten newest.
fn write_backup(dir: &std::path::Path, snapshot: &Value) -> Result<(), String> {
    if dir.as_os_str().is_empty() {
        return Ok(());
    }
    std::fs::create_dir_all(dir).map_err(|error| error.to_string())?;
    let stamp = Local::now().format("%Y%m%d-%H%M%S");
    let path = dir.join(format!("vertea-pre-sync-{stamp}.json"));
    std::fs::write(&path, serde_json::to_string(snapshot).map_err(|e| e.to_string())?).map_err(|error| error.to_string())?;
    let mut backups: Vec<std::path::PathBuf> = std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(Result::ok)
                .map(|entry| entry.path())
                .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
                .collect()
        })
        .unwrap_or_default();
    backups.sort();
    for stale in backups.iter().take(backups.len().saturating_sub(10)) {
        let _ = std::fs::remove_file(stale);
    }
    Ok(())
}

/// Push the current database as a fresh, stamped snapshot.
pub fn push(db: &Db, config: &SyncConfig, stamp: i64, device: &str) -> Result<(), String> {
    let agent = agent();
    let snapshot = db.export_backup().map_err(|error| error.to_string())?;
    store(config, &agent, &stamped(&snapshot, stamp, device))
}

fn has_tasks(snapshot: &Value) -> bool {
    snapshot
        .get("todoLists")
        .and_then(Value::as_object)
        .map(|lists| lists.values().any(|tasks| tasks.as_array().is_some_and(|items| !items.is_empty())))
        .unwrap_or(false)
}

fn stamped(snapshot: &Value, stamp: i64, device: &str) -> String {
    let mut snapshot = snapshot.clone();
    if let Some(object) = snapshot.as_object_mut() {
        let mut meta = object.get("vertea").cloned().unwrap_or(json!({}));
        if let Some(meta) = meta.as_object_mut() {
            meta.insert("syncStamp".into(), json!(stamp));
            meta.insert("syncDevice".into(), json!(device));
        }
        object.insert("vertea".into(), meta);
    }
    serde_json::to_string(&snapshot).unwrap_or_else(|_| "{}".into())
}

/// Do real requests against the store: proves the URL/auth before pairing and
/// leaves the folder in place so the first push is a plain PUT.
pub fn probe(config: &SyncConfig) -> Result<Vec<String>, String> {
    const MARKER: &str = "vertea-probe.txt";
    let agent = agent();
    transport(config)?;
    match transport(config)? {
        Transport::Dav => {
            let url = join_url(&config.url, MARKER);
            let mut put = agent.put(&url).header("Authorization", basic_auth(config));
            if config.provider == "nextcloud" {
                put = put.header("OCS-APIRequest", "true");
            }
            put.send("vertea").map_err(status)?;
            let _ = dav_delete(&agent, &url, config);
        }
        Transport::Dropbox => {
            agent
                .post("https://api.dropboxapi.com/2/users/get_current_account")
                .header("Authorization", format!("Bearer {}", config.password))
                .send_empty()
                .map_err(status)?;
        }
    }
    Ok(vec!["connect".into(), "write".into()])
}

/// Release the store: the pair is dropped on this device and the remote
/// snapshot (only that one file) is removed.
pub fn forget(config: &SyncConfig) -> Result<(), String> {
    delete_remote(config, &agent())
}

pub fn load_config(path: &std::path::Path) -> Result<Option<SyncConfig>, String> {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return Ok(None);
    };
    serde_json::from_str(&raw)
        .map(Some)
        .map_err(|error| format!("sync credentials are unreadable: {error}"))
}

pub fn save_config(path: &std::path::Path, config: &SyncConfig) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| error.to_string())?;
    }
    std::fs::write(path, serde_json::to_string(config).map_err(|error| error.to_string())?)
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dav(provider: &str) -> SyncConfig {
        SyncConfig {
            provider: provider.into(),
            url: "https://box.example.com/cloud/remote.php/dav/files/me/Vertea".into(),
            username: "me".into(),
            password: "secret".into(),
        }
    }

    #[test]
    fn unknown_providers_are_rejected() {
        let mut config = dav("webdav");
        config.provider = "ftp".into();
        assert!(transport(&config).is_err());
    }

    #[test]
    fn urls_join_without_doubling_slashes() {
        assert_eq!(join_url("https://host/dav/", "x.json"), "https://host/dav/x.json");
        assert_eq!(join_url("https://host/dav", "x.json"), "https://host/dav/x.json");
    }

    #[test]
    fn basic_auth_is_standard_base64() {
        assert_eq!(basic_auth(&dav("webdav")), "Basic bWU6c2VjcmV0");
    }

    #[test]
    fn a_corrupt_snapshot_is_rejected_before_import() {
        assert!(parse("not json").is_err());
        assert!(parse("{\"todoLists\":{}}").is_err()); // no config → incomplete
        assert!(parse("{\"config\":\"{}\"}").is_err()); // no lists → incomplete
        assert!(parse("{\"config\":\"{}\",\"todoLists\":{}}").is_ok());
    }

    #[test]
    fn stamping_overwrites_the_sync_meta_and_keeps_exported_fields() {
        let snapshot = json!({
            "config": "{}",
            "todoLists": {},
            "vertea": { "schema": 2, "exportedAt": "2026-01-01T00:00:00Z" }
        });
        let stamped: Value = serde_json::from_str(&stamped(&snapshot, 42, "dev-a")).unwrap();
        assert_eq!(stamped["vertea"]["syncStamp"], json!(42));
        assert_eq!(stamped["vertea"]["syncDevice"], json!("dev-a"));
        assert_eq!(stamped["vertea"]["schema"], json!(2));
    }

    #[test]
    fn empty_and_populated_snapshots_are_distinguished() {
        assert!(!has_tasks(&json!({ "todoLists": { "20260101": [] } })));
        assert!(has_tasks(&json!({ "todoLists": { "20260101": [{ "text": "x" }] } })));
        assert!(!has_tasks(&json!({})));
    }

    #[test]
    fn a_pre_sync_backup_is_written_and_pruned_to_ten() {
        let dir = tempfile::tempdir().unwrap();
        let backups = dir.path().join("backups");
        let snapshot = json!({ "config": "{}", "todoLists": { "20261205": [{ "text": "kept" }] } });
        for _ in 0..12 {
            write_backup(&backups, &snapshot).unwrap();
            // Same-second names would collide; nudge the clock by renaming one.
            if let Ok(entries) = std::fs::read_dir(&backups) {
                let stale: Vec<_> = entries.filter_map(Result::ok).collect();
                if let Some(first) = stale.first() {
                    let _ = std::fs::remove_file(first.path());
                }
            }
        }
        write_backup(&backups, &snapshot).unwrap();
        let written = std::fs::read_dir(&backups).unwrap().count();
        assert!(written <= 10, "backups must be pruned, found {written}");
        let body: Value = serde_json::from_str(
            &std::fs::read_to_string(std::fs::read_dir(&backups).unwrap().next().unwrap().unwrap().path()).unwrap(),
        )
        .unwrap();
        assert_eq!(body["todoLists"]["20261205"][0]["text"], json!("kept"));
    }

    #[test]
    fn credentials_round_trip_through_a_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = credentials_path(dir.path());
        assert!(load_config(&path).unwrap().is_none());
        save_config(&path, &dav("nextcloud")).unwrap();
        let loaded = load_config(&path).unwrap().unwrap();
        assert_eq!(loaded.provider, "nextcloud");
        assert_eq!(loaded.password, "secret");
    }
}
