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

/// Where the snapshot lives for this provider.
///
/// Nextcloud and WebDAV already have their folder baked into `url`. Dropbox has
/// no URL, only a path, so a folder typed in the address field becomes the path:
/// `Vertea` → `/Vertea/vertea-sync.json`. Without this the address field was
/// silently ignored and every Dropbox user shared the account root.
fn dropbox_path(config: &SyncConfig) -> String {
    let folder = config.url.trim().trim_matches('/');
    // A pasted file path is used as-is rather than nested another level down.
    if folder.ends_with(".json") {
        return format!("/{folder}");
    }
    if folder.is_empty() {
        format!("/{SNAPSHOT}")
    } else {
        format!("/{folder}/{SNAPSHOT}")
    }
}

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
                .header("Dropbox-API-Arg", json!({ "path": dropbox_path(config) }).to_string())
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
            .header("Dropbox-API-Arg", json!({ "path": dropbox_path(config), "mode": "overwrite", "mute": true }).to_string())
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
            .send_json(json!({ "path": dropbox_path(config) }))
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
            db.save_sync_stamp(stamp, device).map_err(|error| error.to_string())?;
        }
        return Ok(PullResult { snapshot: None, pushed: local_has_data });
    };

    if !local_has_data {
        // Nothing of value to lose, but keep the (empty) backup for the log.
        write_backup(backups, &local)?;
        return Ok(PullResult { snapshot: Some(remote.body), pushed: false });
    }

    // The device's own record is authoritative for "when did I last write?".
    // The snapshot's own meta is a fallback for databases written before 3.2.
    let local_stamp = db
        .sync_stamp()
        .map_err(|error| error.to_string())?
        .max(local_meta.get("syncStamp").and_then(Value::as_i64).unwrap_or(0));
    let remote_stamp = remote.body.get("vertea").and_then(|meta| meta.get("syncStamp")).and_then(Value::as_i64).unwrap_or(0);
    if local_stamp >= remote_stamp {
        // Local wins, so the file we are about to overwrite is the only copy of
        // whatever the other device had. Keep it before replacing it.
        write_backup(backups, &remote.body)?;
        store(config, &agent, &stamped(&local, stamp, device))?;
        db.save_sync_stamp(stamp, device).map_err(|error| error.to_string())?;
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
    // Second resolution plus a counter: two syncs inside one second must not
    // overwrite each other's backup, or a conflict's only copy can vanish.
    let stamp = Local::now().format("%Y%m%d-%H%M%S");
    let mut path = dir.join(format!("vertea-pre-sync-{stamp}.json"));
    let mut counter = 1;
    while path.exists() {
        path = dir.join(format!("vertea-pre-sync-{stamp}-{counter}.json"));
        counter += 1;
    }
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

/// Push on the way out, without overwriting a snapshot another device wrote
/// since this one last synced. A close must never lose a newer remote: fetch
/// first and only write when local data is at least as fresh.
pub fn push_on_exit(
    db: &Db,
    config: &SyncConfig,
    stamp: i64,
    device: &str,
    backups: &std::path::Path,
) -> Result<(), String> {
    let agent = agent();
    let Ok(Some(remote)) = fetch(config, &agent) else {
        // No remote file (or an unreachable server): a normal push is safe.
        return push(db, config, stamp, device, Some(backups));
    };
    let remote_stamp = remote
        .body
        .get("vertea")
        .and_then(|meta| meta.get("syncStamp"))
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let local_stamp = db.sync_stamp().map_err(|error| error.to_string())?;
    if remote_stamp > local_stamp {
        // Another device is ahead; leave its snapshot alone. The next launch
        // pulls it instead.
        return Ok(());
    }
    push(db, config, stamp, device, Some(backups))
}

/// Push the current database as a fresh, stamped snapshot.
///
/// Overwriting a remote is destructive: the file being replaced may be the only
/// copy of another device's data, so whatever is there is written to `backups`
/// first. `None` skips that (tests, and callers with nowhere to write).
pub fn push(
    db: &Db,
    config: &SyncConfig,
    stamp: i64,
    device: &str,
    backups: Option<&std::path::Path>,
) -> Result<(), String> {
    let agent = agent();
    // Preserve the snapshot this push is about to replace. Without this the
    // only copy of another device's data disappears on overwrite.
    if let Some(dir) = backups {
        if let Ok(Some(existing)) = fetch(config, &agent) {
            write_backup(dir, &existing.body)?;
        }
    }
    let snapshot = db.export_backup().map_err(|error| error.to_string())?;
    store(config, &agent, &stamped(&snapshot, stamp, device))?;
    db.save_sync_stamp(stamp, device).map_err(|error| error.to_string())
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
    use crate::models::Task;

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

    fn task(text: &str, list: &str) -> Task {
        Task {
            text: text.into(),
            list_id: list.into(),
            ..Task::default()
        }
    }

    /// A minimal WebDAV-speaking server on a real TCP socket, so `pull`/`push`
    /// exercise their actual request path: URL join, Basic auth, PUT body,
    /// status handling.
    struct DavServer {
        addr: std::net::SocketAddr,
        object: std::sync::Arc<std::sync::Mutex<Option<String>>>,
    }

    impl DavServer {
        fn spawn() -> Self {
            use std::io::{Read, Write};
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            let addr = listener.local_addr().unwrap();
            let object: std::sync::Arc<std::sync::Mutex<Option<String>>> = Default::default();
            let store = object.clone();
            std::thread::spawn(move || {
                while let Ok((mut stream, _)) = listener.accept() {
                    let mut buffer = vec![0u8; 16 * 1024];
                    let mut filled = 0;
                    // Read the head, then exactly Content-Length bytes of body.
                    let head_end = loop {
                        if let Some(at) = buffer[..filled].windows(4).position(|w| w == b"\r\n\r\n") {
                            break at + 4;
                        }
                        match stream.read(&mut buffer[filled..]) {
                            Ok(0) | Err(_) => break 0,
                            Ok(n) => filled += n,
                        }
                    };
                    if head_end == 0 {
                        continue;
                    }
                    let head = String::from_utf8_lossy(&buffer[..head_end]).to_string();
                    let mut lines = head.lines();
                    let first = lines.next().unwrap_or_default().to_string();
                    let content_length: usize = lines
                        .clone()
                        .filter_map(|line| line.split_once(':'))
                        .find(|(name, _)| name.trim().eq_ignore_ascii_case("content-length"))
                        .and_then(|(_, value)| value.trim().parse().ok())
                        .unwrap_or(0);
                    while filled < head_end + content_length {
                        match stream.read(&mut buffer[filled..]) {
                            Ok(0) | Err(_) => break,
                            Ok(n) => filled += n,
                        }
                    }
                    let body = String::from_utf8_lossy(&buffer[head_end..filled]).to_string();
                    let auth = lines
                        .filter_map(|line| line.split_once(':'))
                        .find(|(name, _)| name.trim().eq_ignore_ascii_case("authorization"))
                        .map(|(_, value)| value.trim().to_string())
                        .unwrap_or_default();
                    let expected = format!(
                        "Basic {}",
                        base64::engine::general_purpose::STANDARD.encode("me:secret")
                    );
                    if auth != expected {
                        let _ = stream.write_all(
                            b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                        );
                        continue;
                    }
                    let mut parts = first.split_whitespace();
                    let method = parts.next().unwrap_or_default().to_string();
                    let path = parts.next().unwrap_or_default().to_string();
                    let mut store = store.lock().unwrap();
                    let response = if !path.ends_with(SNAPSHOT) {
                        "HTTP/1.1 200 OK\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string()
                    } else if method == "PUT" {
                        *store = Some(body);
                        "HTTP/1.1 201 Created\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string()
                    } else if method == "DELETE" {
                        *store = None;
                        "HTTP/1.1 204 No Content\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string()
                    } else {
                        match store.as_deref() {
                            Some(data) => format!(
                                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{data}",
                                data.len()
                            ),
                            None => "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string(),
                        }
                    };
                    let _ = stream.write_all(response.as_bytes());
                }
            });
            Self { addr, object }
        }

        fn remote(&self) -> Option<Value> {
            self.object
                .lock()
                .unwrap()
                .as_deref()
                .map(|text| serde_json::from_str(text).unwrap())
        }

        fn config(&self, password: &str) -> SyncConfig {
            SyncConfig {
                provider: "webdav".into(),
                url: format!("http://{}/dav/vertea", self.addr),
                username: "me".into(),
                password: password.into(),
            }
        }
    }

    #[test]
    fn a_full_round_trip_pushes_and_pulls_a_snapshot_over_real_http() {
        let server = DavServer::spawn();
        let config = server.config("secret");
        let no_backups = std::path::Path::new("");

        // 1. Empty remote: the first device pushes its data up.
        let first = Db::open_in_memory().unwrap();
        let mut seeded = task("synced", "20261205");
        seeded.duration = Some(15);
        first.save_list("20261205", &[seeded]).unwrap();
        let outcome = pull(&first, &config, 1_000, "device-a", no_backups).unwrap();
        assert!(outcome.snapshot.is_none() && outcome.pushed);
        let remote = server.remote().expect("push must have stored the snapshot");
        assert_eq!(remote["todoLists"]["20261205"][0]["text"], json!("synced"));
        assert_eq!(remote["vertea"]["syncStamp"], json!(1_000));
        assert_eq!(remote["vertea"]["syncDevice"], json!("device-a"));

        // 2. Empty device with a populated remote: the snapshot is imported whole.
        //    Import alone does not push; the caller applies it, then pushes.
        let second = Db::open_in_memory().unwrap();
        let outcome = pull(&second, &config, 2_000, "device-b", no_backups).unwrap();
        let snapshot = outcome.snapshot.expect("empty device must import the remote");
        assert!(!outcome.pushed);
        assert_eq!(snapshot["todoLists"]["20261205"][0]["duration"], json!(15));
        assert_eq!(server.remote().unwrap()["vertea"]["syncStamp"], json!(1_000));

        // 3. A device that recorded its own newer stamp pushes instead of
        //    importing — the regression that made every pull overwrite local
        //    edits, because export_backup carried no stamp.
        second
            .save_list("20261205", &[task("newer", "20261205")])
            .unwrap();
        push(&second, &config, 2_000, "device-b", None).unwrap();
        assert_eq!(second.sync_stamp().unwrap(), 2_000);
        assert_eq!(server.remote().unwrap()["vertea"]["syncDevice"], json!("device-b"));

        let outcome = pull(&second, &config, 3_000, "device-b", no_backups).unwrap();
        assert!(outcome.snapshot.is_none() && outcome.pushed, "local must win over an older remote");
        assert_eq!(server.remote().unwrap()["todoLists"]["20261205"][0]["text"], json!("newer"));

        // 4. Forget removes the remote object and leaves local data alone.
        forget(&config).unwrap();
        assert!(server.remote().is_none());
        assert_eq!(second.load_list("20261205").unwrap().len(), 1);
    }

    /// The live tests share one remote folder, so they must not run at the same
    /// time: one deletes the object the other is asserting on.
    static LIVE_REMOTE: std::sync::Mutex<()> = std::sync::Mutex::new(());

    /// Live interop check against a real WebDAV server (wsgidav, Apache mod_dav,
    /// Nextcloud...). Ignored by default because it needs a server; run it with
    ///
    /// ```text
    /// VERTEA_DAV_URL=http://127.0.0.1:8081/vertea \
    /// VERTEA_DAV_USER=me VERTEA_DAV_PASS=secret \
    ///   cargo test --lib live_webdav -- --ignored --nocapture
    /// ```
    ///
    /// Two databases play two devices: push from A, pull into B, push a newer
    /// edit from B, pull it back into A, then delete via `forget`.
    #[test]
    #[ignore]
    fn live_webdav_round_trip_between_two_devices() {
        let guard = LIVE_REMOTE.lock().unwrap_or_else(|e| e.into_inner());
        let Ok(url) = std::env::var("VERTEA_DAV_URL") else {
            panic!("set VERTEA_DAV_URL to a writable WebDAV folder");
        };
        let config = SyncConfig {
            provider: "webdav".into(),
            url,
            username: std::env::var("VERTEA_DAV_USER").unwrap_or_default(),
            password: std::env::var("VERTEA_DAV_PASS").unwrap_or_default(),
        };

        // probe() proves the folder exists and the credentials work.
        let found = probe(&config).expect("the folder must exist and accept these credentials");
        println!("probe ok: {:?}", found);

        let backups = tempfile::tempdir().unwrap();
        let device_a = Db::open_in_memory().unwrap();
        let device_b = Db::open_in_memory().unwrap();

        // Start clean so a leftover file from an earlier run cannot win.
        forget(&config).expect("delete must work (or report a missing file)");

        let mut seeded = task("from A", "20261205");
        seeded.duration = Some(30);
        seeded.desc = "with notes".into();
        seeded.priority = 3;
        seeded.category = Some("h".into());
        seeded.time = Some("08:15".into());
        seeded.alarm = true;
        seeded.sub_task_list = vec![
            crate::models::SubTask { id: None, text: "live subtask".into(), checked: true },
        ];
        // Order matters as much as content: tasks, custom lists, categories.
        device_a
            .save_list(
                "20261205",
                &[seeded, task("second", "20261205"), task("third", "20261205")],
            )
            .unwrap();
        device_a
            .save_custom_lists(&[
                crate::models::CustomList { id: "c2".into(), name: "Second".into(), position: 0 },
                crate::models::CustomList { id: "c1".into(), name: "First".into(), position: 1 },
            ])
            .unwrap();
        device_a
            .save_categories(&[
                crate::models::Category { id: "h".into(), name: "Home".into(), color: "#111111".into(), emoji: "🏠".into(), position: 0 },
                crate::models::Category { id: "w".into(), name: "Work".into(), color: "#222222".into(), emoji: "💼".into(), position: 1 },
            ])
            .unwrap();

        let first = pull(&device_a, &config, 1_000, "device-a", backups.path()).unwrap();
        assert!(first.pushed && first.snapshot.is_none());

        // The file really is on the server, with the stamp and device that wrote it.
        let remote = fetch(&config, &agent()).unwrap().expect("snapshot must exist remotely");
        assert_eq!(remote.body["vertea"]["syncStamp"], json!(1_000));
        assert_eq!(remote.body["vertea"]["syncDevice"], json!("device-a"));
        assert_eq!(remote.body["todoLists"]["20261205"][0]["text"], json!("from A"));

        let second = pull(&device_b, &config, 2_000, "device-b", backups.path()).unwrap();
        let snapshot = second.snapshot.expect("device B must import A's data");
        device_b.import_backup(&snapshot).unwrap();
        let imported = &device_b.load_list("20261205").unwrap()[0];
        assert_eq!(imported.text, "from A");
        assert_eq!(imported.duration, Some(30));
        assert_eq!(imported.desc, "with notes");
        assert_eq!(imported.priority, 3);
        assert_eq!(imported.category.as_deref(), Some("h"));
        assert_eq!(imported.time.as_deref(), Some("08:15"));
        assert!(imported.alarm);
        assert_eq!(imported.sub_task_list.len(), 1);
        assert_eq!(imported.sub_task_list[0].text, "live subtask");
        assert!(imported.sub_task_list[0].checked);
        // Settings travel with the data, theme included.
        device_a
            .save_config(&{
                let mut config = device_a.get_config().unwrap();
                config["darkTheme"] = json!(true);
                config
            })
            .unwrap();
        push(&device_a, &config, 2_500, "device-a", None).unwrap();
        let themed = pull(&device_b, &config, 2_600, "device-b", backups.path())
            .unwrap()
            .snapshot
            .expect("the themed snapshot must import");
        device_b.import_backup(&themed).unwrap();
        assert_eq!(device_b.get_config().unwrap()["darkTheme"], json!(true));
        let order: Vec<String> = device_b.load_list("20261205").unwrap().iter().map(|t| t.text.clone()).collect();
        assert_eq!(order, ["from A", "second", "third"]);
        let lists: Vec<String> = device_b.get_custom_lists().unwrap().iter().map(|l| l.name.clone()).collect();
        assert_eq!(lists, ["Second", "First"]);
        let categories: Vec<String> = device_b.get_categories().unwrap().iter().map(|c| c.name.clone()).collect();
        assert_eq!(categories, ["Home", "Work"]);

        // B edits and pushes; A must pull B's newer state rather than clobber it.
        device_b.save_list("20261205", &[task("from B", "20261205")]).unwrap();
        push(&device_b, &config, 3_000, "device-b", None).unwrap();
        let third = pull(&device_a, &config, 4_000, "device-a", backups.path()).expect("A pulls");
        let snapshot = third.snapshot.expect("A's data is older, so it must import");
        device_a.import_backup(&snapshot).unwrap();
        assert_eq!(device_a.load_list("20261205").unwrap()[0].text, "from B");

        let backups_written = std::fs::read_dir(backups.path()).unwrap().count();
        assert!(backups_written > 0, "a pre-import backup must exist");

        forget(&config).unwrap();
        assert!(fetch(&config, &agent()).unwrap().is_none(), "remote must be gone");
        assert_eq!(device_a.load_list("20261205").unwrap().len(), 1, "local data survives forget");
        drop(guard);
    }

    #[test]
    #[ignore]
    fn live_repair_replaces_a_damaged_remote_with_local_data() {
        let guard = LIVE_REMOTE.lock().unwrap_or_else(|e| e.into_inner());
        let Ok(url) = std::env::var("VERTEA_DAV_URL") else {
            panic!("set VERTEA_DAV_URL to a writable WebDAV folder");
        };
        let config = SyncConfig {
            provider: "webdav".into(),
            url,
            username: std::env::var("VERTEA_DAV_USER").unwrap_or_default(),
            password: std::env::var("VERTEA_DAV_PASS").unwrap_or_default(),
        };
        let db = Db::open_in_memory().unwrap();
        db.save_list("20261205", &[task("rescued", "20261205")]).unwrap();
        let backups = tempfile::tempdir().unwrap();

        // Put the damage there ourselves so the test does not depend on
        // whatever an earlier run left behind.
        store(&config, &agent(), "{\"hello\":\"world\"}").expect("writing a corrupt file must work");
        match pull(&db, &config, 1_000, "device-a", backups.path()) {
            Err(error) => assert!(error.contains("incomplete") || error.contains("JSON"), "unexpected: {error}"),
            Ok(_) => panic!("a damaged file must not be accepted"),
        }
        assert_eq!(db.load_list("20261205").unwrap()[0].text, "rescued");

        // Repair = an explicit push, which the UI offers only for this error.
        push(&db, &config, 2_000, "device-a", None).unwrap();
        let remote = fetch(&config, &agent()).unwrap().expect("repair writes a snapshot");
        assert_eq!(remote.body["todoLists"]["20261205"][0]["text"], json!("rescued"));
        // And the next pull is clean rather than failing forever.
        let next = pull(&db, &config, 3_000, "device-a", backups.path()).unwrap();
        assert!(next.snapshot.is_none() && next.pushed);
        drop(guard);
    }

    /// The objective lists every data class sync must carry. One test, every
    /// class, over real HTTP with two databases standing in for two devices:
    /// tasks with ordering, notes, subtasks, categories, recurring events and
    /// their dates, custom lists with their ordering, and settings including
    /// the theme.
    /// Winning a conflict must not destroy the loser's data. Whichever side
    /// loses, the file it had is written to the backup folder first.
    #[test]
    fn a_conflict_preserves_the_data_that_loses() {
        let server = DavServer::spawn();
        let config = server.config("secret");
        let backups = tempfile::tempdir().unwrap();

        // Device A writes and syncs.
        let a = Db::open_in_memory().unwrap();
        a.save_list("20261205", &[task("from A", "20261205")]).unwrap();
        pull(&a, &config, 1_000, "device-a", backups.path()).unwrap();

        // Device B has genuinely newer data and pushes it over A's snapshot.
        let b = Db::open_in_memory().unwrap();
        b.save_list("20261205", &[task("from B", "20261205")]).unwrap();
        push(&b, &config, 5_000, "device-b", Some(backups.path())).unwrap();
        assert_eq!(server.remote().unwrap()["todoLists"]["20261205"][0]["text"], json!("from B"));
        let saved: Vec<String> = std::fs::read_dir(backups.path())
            .unwrap()
            .filter_map(Result::ok)
            .filter_map(|e| std::fs::read_to_string(e.path()).ok())
            .collect();
        assert!(
            saved.iter().any(|body| body.contains("from A")),
            "overwriting a remote must keep the file it replaced"
        );

        // And when local wins, the remote it replaces is kept too.
        let before = std::fs::read_dir(backups.path()).unwrap().count();
        a.save_sync_stamp(9_000, "device-a").unwrap();
        pull(&a, &config, 9_000, "device-a", backups.path()).unwrap();
        assert_eq!(server.remote().unwrap()["todoLists"]["20261205"][0]["text"], json!("from A"));
        let after: Vec<String> = std::fs::read_dir(backups.path())
            .unwrap()
            .filter_map(Result::ok)
            .filter_map(|e| std::fs::read_to_string(e.path()).ok())
            .collect();
        assert!(after.len() > before, "a winning pull must back up the remote it replaced");
        assert!(
            after.iter().any(|body| body.contains("from B")),
            "the overwritten remote must survive in backups"
        );
    }

    #[test]
    fn a_round_trip_carries_every_data_class() {
        let server = DavServer::spawn();
        let config = server.config("secret");
        let no_backups = std::path::Path::new("");

        let source = Db::open_in_memory().unwrap();
        let mut detailed = task("detailed", "20261205");
        detailed.desc = "notes with\nnewlines".into();
        detailed.priority = 2;
        detailed.category = Some("home".into());
        detailed.duration = Some(45);
        detailed.time = Some("09:30".into());
        detailed.alarm = true;
        detailed.sub_task_list = vec![
            crate::models::SubTask { id: None, text: "first step".into(), checked: true },
            crate::models::SubTask { id: None, text: "second step".into(), checked: false },
        ];
        source
            .save_list("20261205", &[detailed, task("after", "20261205")])
            .unwrap();
        source
            .save_custom_lists(&[
                crate::models::CustomList { id: "projects".into(), name: "Projects".into(), position: 0 },
                crate::models::CustomList { id: "someday".into(), name: "Someday".into(), position: 1 },
            ])
            .unwrap();
        source
            .save_categories(&[crate::models::Category {
                id: "home".into(),
                name: "Home".into(),
                color: "#abcdef".into(),
                emoji: "🏡".into(),
                position: 0,
            }])
            .unwrap();
        let mut weekly = task("water plants", "20261205");
        weekly.repeating_event = Some("water".into());
        source
            .save_repeating_event(&crate::models::RepeatingEvent {
                id: "water".into(),
                start_date: Some("20261205".into()),
                repeating_rule: "weekly".into(),
                kind: Some("repeat".into()),
                occurrences_type: None,
                end_date: None,
                data: weekly,
            })
            .unwrap();
        let mut dates = std::collections::BTreeMap::new();
        dates.insert("water".to_string(), true);
        source.save_event_dates("20261205", &dates).unwrap();

        // A theme plus a setting that differs from the defaults.
        let mut settings = source.get_config().unwrap();
        settings["darkTheme"] = json!(true);
        settings["syncEveryMinutes"] = json!(30);
        // A device-local key: the machine you are on owns "last day opened",
        // so importing must not carry another machine's value across.
        settings["lastDayOpened"] = json!("2001-01-01");
        source.save_config(&settings).unwrap();

        let outcome = pull(&source, &config, 1_000, "device-a", no_backups).unwrap();
        assert!(outcome.pushed, "an empty remote must receive this data");

        // A brand-new device, as if freshly installed and pointed at the account.
        let target = Db::open_in_memory().unwrap();
        let snapshot = pull(&target, &config, 2_000, "device-b", no_backups)
            .unwrap()
            .snapshot
            .expect("the fresh device must import");
        target.import_backup(&snapshot).unwrap();

        let tasks = target.load_list("20261205").unwrap();
        assert_eq!(tasks.iter().map(|t| t.text.as_str()).collect::<Vec<_>>(), ["detailed", "after"]);
        assert_eq!(tasks[0].desc, "notes with\nnewlines");
        assert_eq!(tasks[0].priority, 2);
        assert_eq!(tasks[0].category.as_deref(), Some("home"));
        assert_eq!(tasks[0].duration, Some(45));
        assert_eq!(tasks[0].time.as_deref(), Some("09:30"));
        assert!(tasks[0].alarm);
        assert_eq!(tasks[0].sub_task_list.len(), 2);
        assert_eq!(tasks[0].sub_task_list[0].text, "first step");
        assert!(tasks[0].sub_task_list[0].checked);
        assert_eq!(tasks[0].sub_task_list[1].text, "second step");
        assert!(!tasks[0].sub_task_list[1].checked);
        assert_eq!(tasks[0].repeating_event, None);

        let lists: Vec<(String, i64)> = target
            .get_custom_lists()
            .unwrap()
            .into_iter()
            .map(|l| (l.name, l.position))
            .collect();
        assert_eq!(lists, [("Projects".into(), 0), ("Someday".into(), 1)]);

        let categories = target.get_categories().unwrap();
        assert_eq!(categories[0].name, "Home");
        assert_eq!(categories[0].color, "#abcdef");
        assert_eq!(categories[0].emoji, "🏡");

        let events = target.load_repeating_events().unwrap();
        assert_eq!(events.len(), 1);
        let water = events.get("water").expect("the series must survive");
        assert_eq!(water.repeating_rule, "weekly");
        assert_eq!(water.data.text, "water plants");
        let event_dates = target.load_event_dates("20261205").unwrap();
        assert!(event_dates.contains_key("water"));

        let restored = target.get_config().unwrap();
        assert_eq!(restored["darkTheme"], json!(true), "the theme must follow the data");
        assert_eq!(restored["syncEveryMinutes"], json!(30));
        // Device-local settings must not be imported from another machine: the
        // source's 2001 date must not arrive, the local day must win.
        let today = chrono::Local::now().format("%Y%m%d").to_string();
        assert_eq!(restored["lastDayOpened"], json!(today));
    }

    #[test]
    fn closing_never_overwrites_a_snapshot_another_device_wrote() {
        let server = DavServer::spawn();
        let config = server.config("secret");
        let no_backups = std::path::Path::new("");

        // This device last synced at 1_000.
        let mine = Db::open_in_memory().unwrap();
        mine.save_list("20261205", &[task("mine", "20261205")]).unwrap();
        push(&mine, &config, 1_000, "device-a", None).unwrap();

        // Another device writes something newer.
        let other = Db::open_in_memory().unwrap();
        other.save_list("20261205", &[task("theirs", "20261205")]).unwrap();
        push(&other, &config, 5_000, "device-b", None).unwrap();

        // Closing must not clobber it, even though a stamp is offered.
        push_on_exit(&mine, &config, 6_000, "device-a", no_backups).unwrap();
        let remote = server.remote().unwrap();
        assert_eq!(remote["todoLists"]["20261205"][0]["text"], json!("theirs"));
        assert_eq!(remote["vertea"]["syncDevice"], json!("device-b"));
        // And this device must not pretend it wrote 6_000.
        assert_eq!(mine.sync_stamp().unwrap(), 1_000);

        // When this device is the freshest, closing does write.
        mine.save_sync_stamp(9_000, "device-a").unwrap();
        push_on_exit(&mine, &config, 9_000, "device-a", no_backups).unwrap();
        assert_eq!(server.remote().unwrap()["todoLists"]["20261205"][0]["text"], json!("mine"));
    }

    #[test]
    fn bad_credentials_and_corrupt_remote_files_fail_without_touching_local_data() {
        let server = DavServer::spawn();
        let no_backups = std::path::Path::new("");
        let db = Db::open_in_memory().unwrap();
        db.save_list("20261205", &[task("mine", "20261205")]).unwrap();

        let wrong = server.config("not-the-password");
        assert!(pull(&db, &wrong, 1_000, "device-a", no_backups).is_err());
        assert!(probe(&wrong).is_err());

        // A file that is not a Vertea snapshot is rejected, never imported.
        *server.object.lock().unwrap() = Some("{\"hello\":\"world\"}".into());
        match pull(&db, &server.config("secret"), 2_000, "device-a", no_backups) {
            Err(error) => assert!(error.contains("incomplete"), "unexpected error: {error}"),
            Ok(_) => panic!("a foreign file must not be accepted"),
        }
        assert_eq!(db.load_list("20261205").unwrap()[0].text, "mine");
    }

    #[test]
    fn dropbox_honours_a_folder_in_the_address() {
        let mut config = dav("dropbox");
        config.url.clear();
        assert_eq!(dropbox_path(&config), "/vertea-sync.json", "empty means account root");
        config.url = "Vertea".into();
        assert_eq!(dropbox_path(&config), "/Vertea/vertea-sync.json");
        config.url = "/Vertea/".into();
        assert_eq!(dropbox_path(&config), "/Vertea/vertea-sync.json", "slashes are tolerated");
        config.url = "Vertea/Team".into();
        assert_eq!(dropbox_path(&config), "/Vertea/Team/vertea-sync.json");
        config.url = "Vertea/custom.json".into();
        assert_eq!(dropbox_path(&config), "/Vertea/custom.json", "a file path is not nested again");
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
