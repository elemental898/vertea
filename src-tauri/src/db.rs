use std::collections::BTreeMap;
use std::sync::Mutex;

use chrono::Local;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Map, Value};

use crate::models::{CustomList, LegacyCustomList, RepeatingEvent, SearchHit, SubTask, Task};

const SCHEMA_VERSION: i64 = 1;
const CONFIG_KEY: &str = "config";

pub struct Db {
    pub conn: Mutex<Connection>,
}

impl Db {
    pub fn open(path: &std::path::Path) -> rusqlite::Result<Self> {
        let conn = Connection::open(path)?;
        Self::init(conn)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> rusqlite::Result<Self> {
        let conn = Connection::open_in_memory()?;
        Self::init(conn)
    }

    fn init(conn: Connection) -> rusqlite::Result<Self> {
        // SQLite's built-in lower() folds ASCII only, while the browser build folds
        // with JS toLowerCase(). Register a Unicode fold so both searches agree.
        conn.create_scalar_function(
            "lower_unicode",
            1,
            rusqlite::functions::FunctionFlags::SQLITE_UTF8
                | rusqlite::functions::FunctionFlags::SQLITE_DETERMINISTIC,
            |ctx| {
                let value: Option<String> = ctx.get(0)?;
                Ok(value.map(|text| text.to_lowercase()))
            },
        )?;
        conn.execute_batch(
            "PRAGMA foreign_keys = ON;
             PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;",
        )?;
        migrate(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|poison| poison.into_inner())
    }

    // ---------------------------------------------------------------- config

    pub fn get_config(&self) -> rusqlite::Result<Value> {
        let conn = self.lock();
        let raw: Option<String> = conn
            .query_row(
                "SELECT value FROM settings WHERE key = ?1",
                [CONFIG_KEY],
                |row| row.get(0),
            )
            .optional()?;
        match raw {
            Some(raw) => Ok(serde_json::from_str(&raw).unwrap_or_else(|_| default_config())),
            None => {
                let config = default_config();
                conn.execute(
                    "INSERT INTO settings(key, value) VALUES(?1, ?2)",
                    params![CONFIG_KEY, config.to_string()],
                )?;
                Ok(config)
            }
        }
    }

    pub fn save_config(&self, config: &Value) -> rusqlite::Result<()> {
        let conn = self.lock();
        conn.execute(
            "INSERT INTO settings(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![CONFIG_KEY, config.to_string()],
        )?;
        Ok(())
    }

    // ----------------------------------------------------------------- lists

    fn ensure_list(conn: &Connection, list_id: &str) -> rusqlite::Result<()> {
        let kind = if is_day_list(list_id) { "day" } else { "custom" };
        conn.execute(
            "INSERT INTO lists(id, name, kind, position) VALUES(?1, '', ?2, 0)
             ON CONFLICT(id) DO NOTHING",
            params![list_id, kind],
        )?;
        Ok(())
    }

    pub fn load_list(&self, list_id: &str) -> rusqlite::Result<Vec<Task>> {
        let conn = self.lock();
        Self::ensure_list(&conn, list_id)?;
        let mut tasks = {
            let mut stmt = conn.prepare(
                "SELECT id, text, checked, description, color, priority, time, alarm, repeating_event, tags
                 FROM tasks WHERE list_id = ?1 ORDER BY position, id",
            )?;
            let rows = stmt.query_map([list_id], |row| {
                let tags: String = row.get(9)?;
                Ok(Task {
                    id: Some(row.get(0)?),
                    text: row.get(1)?,
                    checked: row.get(2)?,
                    list_id: list_id.to_string(),
                    desc: row.get(3)?,
                    sub_task_list: Vec::new(),
                    color: row.get(4)?,
                    priority: row.get(5)?,
                    time: row.get(6)?,
                    alarm: row.get(7)?,
                    repeating_event: row.get(8)?,
                    tags: serde_json::from_str(&tags).unwrap_or_default(),
                })
            })?;
            rows.collect::<rusqlite::Result<Vec<_>>>()?
        };

        let mut by_task: BTreeMap<i64, Vec<SubTask>> = BTreeMap::new();
        {
            let mut stmt = conn.prepare(
                "SELECT s.task_id, s.id, s.text, s.checked
                 FROM subtasks s JOIN tasks t ON t.id = s.task_id
                 WHERE t.list_id = ?1 ORDER BY s.task_id, s.position, s.id",
            )?;
            let rows = stmt.query_map([list_id], |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    SubTask {
                        id: Some(row.get(1)?),
                        text: row.get(2)?,
                        checked: row.get(3)?,
                    },
                ))
            })?;
            for row in rows {
                let (task_id, sub) = row?;
                by_task.entry(task_id).or_default().push(sub);
            }
        }
        for task in &mut tasks {
            if let Some(id) = task.id {
                if let Some(subs) = by_task.remove(&id) {
                    task.sub_task_list = subs;
                }
            }
        }
        Ok(tasks)
    }

    pub fn save_list(&self, list_id: &str, tasks: &[Task]) -> rusqlite::Result<()> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        Self::ensure_list(&tx, list_id)?;
        tx.execute("DELETE FROM tasks WHERE list_id = ?1", [list_id])?;
        for (position, task) in tasks.iter().enumerate() {
            tx.execute(
                "INSERT INTO tasks(list_id, position, text, checked, description, color, priority, time, alarm, repeating_event, tags)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                params![
                    list_id,
                    position as i64,
                    task.text,
                    task.checked,
                    task.desc,
                    task.color,
                    task.priority,
                    task.time,
                    task.alarm,
                    task.repeating_event,
                    serde_json::to_string(&task.tags).unwrap_or_else(|_| "[]".into()),
                ],
            )?;
            let task_id = tx.last_insert_rowid();
            for (sub_position, sub) in task.sub_task_list.iter().enumerate() {
                tx.execute(
                    "INSERT INTO subtasks(task_id, position, text, checked) VALUES(?1, ?2, ?3, ?4)",
                    params![task_id, sub_position as i64, sub.text, sub.checked],
                )?;
            }
        }
        tx.commit()
    }

    pub fn delete_list(&self, list_id: &str) -> rusqlite::Result<()> {
        let conn = self.lock();
        conn.execute(
            "DELETE FROM lists WHERE id = ?1 AND kind = 'custom'",
            [list_id],
        )?;
        Ok(())
    }

    pub fn rename_list(&self, list_id: &str, name: &str) -> rusqlite::Result<()> {
        let conn = self.lock();
        Self::ensure_list(&conn, list_id)?;
        conn.execute("UPDATE lists SET name = ?2 WHERE id = ?1", params![list_id, name])?;
        Ok(())
    }

    pub fn get_custom_lists(&self) -> rusqlite::Result<Vec<CustomList>> {
        let conn = self.lock();
        let mut stmt = conn.prepare(
            "SELECT id, name, position FROM lists WHERE kind = 'custom' ORDER BY position, id",
        )?;
        let rows = stmt.query_map([], |row| {
            Ok(CustomList {
                id: row.get(0)?,
                name: row.get(1)?,
                position: row.get(2)?,
            })
        })?;
        rows.collect()
    }

    pub fn save_custom_lists(&self, lists: &[CustomList]) -> rusqlite::Result<()> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        for (index, list) in lists.iter().enumerate() {
            tx.execute(
                "INSERT INTO lists(id, name, kind, position) VALUES(?1, ?2, 'custom', ?3)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, position = excluded.position, kind = 'custom'",
                params![list.id, list.name, index as i64],
            )?;
        }
        let keep: Vec<String> = lists.iter().map(|l| l.id.clone()).collect();
        let existing: Vec<String> = {
            let mut stmt = tx.prepare("SELECT id FROM lists WHERE kind = 'custom'")?;
            let rows = stmt.query_map([], |row| row.get(0))?;
            rows.collect::<rusqlite::Result<Vec<String>>>()?
        };
        for id in existing {
            if !keep.contains(&id) {
                tx.execute("DELETE FROM lists WHERE id = ?1", [id])?;
            }
        }
        tx.commit()
    }

    // ------------------------------------------------------ repeating events

    pub fn load_repeating_events(&self) -> rusqlite::Result<BTreeMap<String, RepeatingEvent>> {
        let conn = self.lock();
        let mut stmt = conn.prepare(
            "SELECT id, start_date, repeating_rule, type, occurrences_type, end_date, data
             FROM repeating_events ORDER BY id",
        )?;
        let rows = stmt.query_map([], |row| {
            let data: String = row.get(6)?;
            Ok(RepeatingEvent {
                id: row.get(0)?,
                start_date: row.get(1)?,
                repeating_rule: row.get(2)?,
                kind: row.get(3)?,
                occurrences_type: row.get(4)?,
                end_date: row.get(5)?,
                data: serde_json::from_str(&data).unwrap_or_default(),
            })
        })?;
        let mut map = BTreeMap::new();
        for row in rows {
            let event = row?;
            map.insert(event.id.clone(), event);
        }
        Ok(map)
    }

    pub fn save_repeating_event(&self, event: &RepeatingEvent) -> rusqlite::Result<()> {
        let conn = self.lock();
        conn.execute(
            "INSERT INTO repeating_events(id, start_date, repeating_rule, type, occurrences_type, end_date, data)
             VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET start_date = excluded.start_date,
               repeating_rule = excluded.repeating_rule, type = excluded.type,
               occurrences_type = excluded.occurrences_type, end_date = excluded.end_date,
               data = excluded.data",
            params![
                event.id,
                event.start_date,
                event.repeating_rule,
                event.kind,
                event.occurrences_type,
                event.end_date,
                event.data.to_json_string()
            ],
        )?;
        Ok(())
    }

    pub fn delete_repeating_event(&self, id: &str) -> rusqlite::Result<()> {
        let conn = self.lock();
        conn.execute("DELETE FROM repeating_events WHERE id = ?1", [id])?;
        conn.execute("DELETE FROM repeating_event_dates WHERE event_id = ?1", [id])?;
        Ok(())
    }

    pub fn load_event_dates(&self, date: &str) -> rusqlite::Result<BTreeMap<String, bool>> {
        let conn = self.lock();
        let mut stmt =
            conn.prepare("SELECT event_id FROM repeating_event_dates WHERE date = ?1")?;
        let rows = stmt.query_map([date], |row| row.get::<_, String>(0))?;
        let mut map = BTreeMap::new();
        for row in rows {
            map.insert(row?, true);
        }
        Ok(map)
    }

    pub fn save_event_dates(
        &self,
        date: &str,
        ids: &BTreeMap<String, bool>,
    ) -> rusqlite::Result<()> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM repeating_event_dates WHERE date = ?1", [date])?;
        for (id, present) in ids {
            if *present {
                tx.execute(
                    "INSERT OR IGNORE INTO repeating_event_dates(date, event_id) VALUES(?1, ?2)",
                    params![date, id],
                )?;
            }
        }
        tx.commit()
    }

    // ------------------------------------------------------- backup/restore

    pub fn export_backup(&self) -> rusqlite::Result<Value> {
        let config = self.get_config()?;
        let custom = self.get_custom_lists()?;
        let mut todo_lists = Map::new();
        {
            let conn = self.lock();
            let ids: Vec<(String, String)> = {
                let mut stmt = conn.prepare("SELECT id, kind FROM lists ORDER BY position, id")?;
                let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
                rows.collect::<rusqlite::Result<Vec<_>>>()?
            };
            drop(conn);
            for (id, _kind) in ids {
                let tasks = self.load_list(&id)?;
                todo_lists.insert(id, serde_json::to_value(tasks).unwrap_or(Value::Array(vec![])));
            }
        }
        let events = self.load_repeating_events()?;
        let mut dates: BTreeMap<String, BTreeMap<String, bool>> = BTreeMap::new();
        {
            let conn = self.lock();
            let mut stmt =
                conn.prepare("SELECT date, event_id FROM repeating_event_dates ORDER BY date")?;
            let rows = stmt.query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })?;
            for row in rows {
                let (date, id) = row?;
                dates.entry(date).or_default().insert(id, true);
            }
        }
        let legacy_custom: Vec<LegacyCustomList> = custom
            .into_iter()
            .map(|c| LegacyCustomList {
                list_id: c.id,
                list_name: c.name,
            })
            .collect();
        Ok(json!({
            "config": config.to_string(),
            "customTodoListIds": serde_json::to_string(&legacy_custom).unwrap_or_else(|_| "[]".into()),
            "todoLists": todo_lists,
            "repeating_events": events,
            "repeating_events_by_date": dates,
            "vertea": {
                "schema": SCHEMA_VERSION,
                "exportedAt": Local::now().to_rfc3339(),
                "engine": "tauri-rust-sqlite"
            }
        }))
    }

    pub fn import_backup(&self, data: &Value) -> rusqlite::Result<()> {
        let config = match data.get("config") {
            Some(Value::String(raw)) => serde_json::from_str::<Value>(raw).ok(),
            Some(value @ Value::Object(_)) => Some(value.clone()),
            _ => None,
        };
        if config.is_none() {
            return Err(rusqlite::Error::InvalidParameterName(
                "backup has no config".into(),
            ));
        }

        self.clear_all_data()?;
        let mut config = config.unwrap();
        migrate_config(&mut config);
        self.save_config(&config)?;

        if let Some(raw) = data.get("customTodoListIds") {
            let parsed: Value = match raw {
                Value::String(text) => serde_json::from_str(text).unwrap_or(Value::Array(vec![])),
                value => value.clone(),
            };
            let legacy: Vec<LegacyCustomList> = serde_json::from_value(parsed).unwrap_or_default();
            let lists: Vec<CustomList> = legacy
                .into_iter()
                .enumerate()
                .map(|(index, item)| CustomList {
                    id: item.list_id,
                    name: item.list_name,
                    position: index as i64,
                })
                .collect();
            self.save_custom_lists(&lists)?;
        }

        if let Some(Value::Object(todo_lists)) = data.get("todoLists") {
            for (list_id, value) in todo_lists {
                let tasks: Vec<Task> = serde_json::from_value(value.clone()).unwrap_or_default();
                self.save_list(list_id, &tasks)?;
            }
        }

        if let Some(Value::Object(events)) = data.get("repeating_events") {
            for (id, value) in events {
                let mut event: RepeatingEvent = match serde_json::from_value(value.clone()) {
                    Ok(event) => event,
                    Err(_) => continue,
                };
                if event.id.is_empty() {
                    event.id = id.clone();
                }
                self.save_repeating_event(&event)?;
            }
        }

        if let Some(Value::Object(dates)) = data.get("repeating_events_by_date") {
            for (date, value) in dates {
                let ids: BTreeMap<String, bool> =
                    serde_json::from_value(value.clone()).unwrap_or_default();
                self.save_event_dates(date, &ids)?;
            }
        }
        Ok(())
    }

    pub fn search_tasks(&self, query: &str, limit: usize) -> rusqlite::Result<Vec<SearchHit>> {
        let trimmed = query.trim();
        // The palette enforces the 2-character floor; the data layer stays general
        // because a lone `%` or `_` is a legitimate literal search.
        if limit == 0 || trimmed.is_empty() {
            return Ok(Vec::new());
        }
        let pattern = format!("%{}%", escape_like(&trimmed.to_lowercase()));
        let conn = self.lock();
        let mut stmt = conn.prepare(
            "SELECT t.list_id, t.position, t.text, t.checked
             FROM tasks t
             WHERE lower_unicode(t.text) LIKE ?1 ESCAPE '\\'
                OR lower_unicode(t.description) LIKE ?1 ESCAPE '\\'
                -- Match parsed tag values, not the stored JSON: `LIKE` over the raw
                -- array would hit `[]` for every untagged row and miss tags containing
                -- a quote or backslash (which JSON escapes).
                OR EXISTS (SELECT 1 FROM json_each(t.tags) WHERE lower_unicode(json_each.value) LIKE ?1 ESCAPE '\\')
                OR EXISTS (SELECT 1 FROM subtasks s WHERE s.task_id = t.id AND lower_unicode(s.text) LIKE ?1 ESCAPE '\\')
             ORDER BY t.checked ASC, t.list_id ASC, t.position ASC
             LIMIT ?2",
        )?;
        let rows = stmt.query_map(params![pattern, limit as i64], |row| {
            Ok(SearchHit {
                list_id: row.get(0)?,
                index: row.get(1)?,
                text: row.get(2)?,
                checked: row.get(3)?,
            })
        })?;
        rows.collect()
    }

    pub fn clear_all_data(&self) -> rusqlite::Result<()> {
        let conn = self.lock();
        conn.execute_batch(
            "DELETE FROM subtasks;
             DELETE FROM tasks;
             DELETE FROM lists;
             DELETE FROM repeating_event_dates;
             DELETE FROM repeating_events;
             DELETE FROM settings;",
        )?;
        Ok(())
    }

    pub fn run_in_background(&self) -> bool {
        self.get_config()
            .ok()
            .and_then(|c| c.get("runInBackground").and_then(Value::as_bool))
            .unwrap_or(true)
    }
}

impl Task {
    fn to_json_string(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| "{}".into())
    }
}

fn escape_like(query: &str) -> String {
    let mut out = String::with_capacity(query.len());
    for ch in query.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

pub fn is_day_list(id: &str) -> bool {
    id.len() == 8 && id.chars().all(|c| c.is_ascii_digit())
}

fn migrate(conn: &Connection) -> rusqlite::Result<()> {
    let version: i64 = conn.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if version < SCHEMA_VERSION {
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS lists (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL DEFAULT '',
                kind TEXT NOT NULL CHECK(kind IN ('day','custom')),
                position INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
                position INTEGER NOT NULL,
                text TEXT NOT NULL,
                checked INTEGER NOT NULL DEFAULT 0,
                description TEXT NOT NULL DEFAULT '',
                color TEXT NOT NULL DEFAULT 'none',
                priority INTEGER NOT NULL DEFAULT 0,
                time TEXT,
                alarm INTEGER NOT NULL DEFAULT 0,
                repeating_event TEXT,
                tags TEXT NOT NULL DEFAULT '[]'
            );
            CREATE INDEX IF NOT EXISTS tasks_list ON tasks(list_id, position);
            CREATE TABLE IF NOT EXISTS subtasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
                position INTEGER NOT NULL,
                text TEXT NOT NULL,
                checked INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS repeating_events (
                id TEXT PRIMARY KEY,
                start_date TEXT,
                repeating_rule TEXT NOT NULL,
                type TEXT,
                occurrences_type TEXT,
                end_date TEXT,
                data TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS repeating_event_dates (
                date TEXT NOT NULL,
                event_id TEXT NOT NULL,
                PRIMARY KEY(date, event_id)
            );",
        )?;
        conn.execute_batch(&format!("PRAGMA user_version = {SCHEMA_VERSION};"))?;
    }
    Ok(())
}

pub fn default_config() -> Value {
    let today = Local::now().format("%Y%m%d").to_string();
    let donate_date = (Local::now() + chrono::Duration::days(15))
        .format("%Y-%m-%d")
        .to_string();
    json!({
        "darkTheme": false,
        "customList": true,
        "calendar": true,
        "firstTimeOpen": true,
        "language": "en",
        "version": "3.1.0",
        "checkUpdates": true,
        "columns": 5,
        "customColumns": 5,
        "zoom": 100,
        "calendarHeight": "calc(50% - 50px)",
        "notificationOnStartup": true,
        "notificationSound": "pop",
        "openOnStartup": true,
        "runInBackground": true,
        "moveOldTasks": true,
        "dateToShowInitialDonateModal": donate_date,
        "InitialDonateModalShown": false,
        "mainDividerPosition": 1,
        "darkTrayIcon": false,
        "importing": false,
        "compactView": true,
        "startCalendarYesterday": false,
        "notificationIndicator": true,
        "autoReorderTasks": false,
        "moveCompletedTaskToBottom": true,
        "moveCompletedSubTaskToBottom": true,
        "fullscreenToDoModal": false,
        "weekStartOnMonday": true,
        "lastDayOpened": today,
        "reportErrors": false
    })
}

fn fill(object: &mut Map<String, Value>, key: &str, value: Value) {
    if !object.contains_key(key) {
        object.insert(key.to_string(), value);
    }
}

/// Port of the legacy `migrations.js`: fill in settings added by later versions.
pub fn migrate_config(config: &mut Value) {
    let object = match config.as_object_mut() {
        Some(object) => object,
        None => return,
    };
    let today_dash = Local::now().format("%Y-%m-%d").to_string();
    fill(object, "checkUpdates", json!(true));
    fill(object, "calendar", json!(true));
    if !object.contains_key("zoom") {
        fill(object, "zoom", json!(100));
        fill(object, "columns", json!(5));
        fill(object, "calendarHeight", json!("calc(50% - 50px)"));
    }
    if !object.contains_key("startupNotification") {
        fill(object, "notificationOnStartup", json!(true));
        fill(object, "notificationSound", json!("pop"));
        fill(object, "openOnStartup", json!(true));
    }
    if !object.contains_key("runInBackground") {
        fill(object, "runInBackground", json!(true));
        fill(object, "moveOldTasks", json!(true));
        fill(object, "dateToShowInitialDonateModal", json!(today_dash));
        fill(object, "InitialDonateModalShown", json!(false));
    }
    fill(object, "mainDividerPosition", json!(1));
    if !object.contains_key("darkTrayIcon") {
        fill(object, "darkTrayIcon", json!(false));
        fill(object, "importing", json!(false));
    }
    let columns = object.get("columns").cloned().unwrap_or(json!(5));
    if !object.contains_key("reportErrors") {
        fill(object, "reportErrors", json!(false));
        fill(object, "customColumns", columns);
        fill(object, "compactView", json!(true));
        fill(object, "startCalendarYesterday", json!(true));
        fill(object, "notificationIndicator", json!(true));
        fill(object, "autoReorderTasks", json!(false));
        fill(object, "moveCompletedTaskToBottom", json!(true));
    }
    if !object.contains_key("fullscreenToDoModal") {
        fill(object, "fullscreenToDoModal", json!(false));
        fill(object, "moveCompletedSubTaskToBottom", json!(true));
        fill(object, "weekStartOnMonday", json!(true));
    }
    fill(object, "lastDayOpened", json!(today_dash));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_task(text: &str, list: &str) -> Task {
        Task {
            text: text.into(),
            list_id: list.into(),
            desc: "notes".into(),
            sub_task_list: vec![
                SubTask {
                    id: None,
                    text: "one".into(),
                    checked: true,
                },
                SubTask {
                    id: None,
                    text: "two".into(),
                    checked: false,
                },
            ],
            color: "#77e785".into(),
            time: Some("16:20".into()),
            ..Task::default()
        }
    }

    #[test]
    fn list_roundtrip_preserves_tasks_and_subtasks() {
        let db = Db::open_in_memory().unwrap();
        let list = "20261205";
        db.save_list(list, &[sample_task("a", list), sample_task("b", list)])
            .unwrap();
        let loaded = db.load_list(list).unwrap();
        assert_eq!(loaded.len(), 2);
        assert_eq!(loaded[0].text, "a");
        assert_eq!(loaded[0].sub_task_list.len(), 2);
        assert!(loaded[0].sub_task_list[0].checked);
        assert_eq!(loaded[1].time.as_deref(), Some("16:20"));
    }

    #[test]
    fn saving_a_list_replaces_previous_contents() {
        let db = Db::open_in_memory().unwrap();
        let list = "20261205";
        db.save_list(list, &[sample_task("a", list)]).unwrap();
        db.save_list(list, &[sample_task("b", list)]).unwrap();
        let loaded = db.load_list(list).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].text, "b");
    }

    #[test]
    fn custom_lists_keep_order_and_removal_cascades() {
        let db = Db::open_in_memory().unwrap();
        db.save_custom_lists(&[
            CustomList { id: "x".into(), name: "X".into(), position: 0 },
            CustomList { id: "y".into(), name: "Y".into(), position: 1 },
        ])
        .unwrap();
        db.save_list("x", &[sample_task("in x", "x")]).unwrap();
        let lists = db.get_custom_lists().unwrap();
        assert_eq!(lists.iter().map(|l| l.id.as_str()).collect::<Vec<_>>(), vec!["x", "y"]);

        db.save_custom_lists(&[CustomList { id: "y".into(), name: "Y".into(), position: 0 }])
            .unwrap();
        let lists = db.get_custom_lists().unwrap();
        assert_eq!(lists.len(), 1);
        assert!(db.load_list("x").unwrap().is_empty());
    }

    #[test]
    fn backup_roundtrip_restores_everything() {
        let db = Db::open_in_memory().unwrap();
        let list = "20261205";
        db.save_list(list, &[sample_task("task", list)]).unwrap();
        db.save_custom_lists(&[CustomList { id: "c1".into(), name: "Custom".into(), position: 0 }])
            .unwrap();
        db.save_list("c1", &[sample_task("custom task", "c1")]).unwrap();
        let event = RepeatingEvent {
            id: "42".into(),
            start_date: Some("2026-12-05T00:00:00Z".into()),
            repeating_rule: "FREQ=WEEKLY;INTERVAL=1".into(),
            kind: Some("2".into()),
            occurrences_type: None,
            end_date: None,
            data: sample_task("repeating", list),
        };
        db.save_repeating_event(&event).unwrap();
        let mut dates = BTreeMap::new();
        dates.insert("42".to_string(), true);
        db.save_event_dates(list, &dates).unwrap();
        let mut config = db.get_config().unwrap();
        config["darkTheme"] = json!(true);
        db.save_config(&config).unwrap();

        let backup = db.export_backup().unwrap();
        assert!(backup["config"].is_string());

        let restored = Db::open_in_memory().unwrap();
        restored.import_backup(&backup).unwrap();
        assert_eq!(restored.load_list(list).unwrap()[0].text, "task");
        assert_eq!(restored.get_custom_lists().unwrap()[0].name, "Custom");
        assert_eq!(restored.load_repeating_events().unwrap()["42"].id, "42");
        assert!(restored.load_event_dates(list).unwrap().contains_key("42"));
        assert_eq!(restored.get_config().unwrap()["darkTheme"], json!(true));
    }

    #[test]
    fn legacy_backup_with_stringified_settings_imports() {
        let db = Db::open_in_memory().unwrap();
        let backup = json!({
            "config": "{\"darkTheme\":true,\"language\":\"pl\"}",
            "customTodoListIds": "[{\"listId\":\"l1\",\"listName\":\"Mine\"}]",
            "todoLists": { "20261205": [ { "text": "old task", "listId": "20261205" } ] },
            "repeating_events": {},
            "repeating_events_by_date": {}
        });
        db.import_backup(&backup).unwrap();
        assert_eq!(db.get_config().unwrap()["language"], json!("pl"));
        assert!(db.get_config().unwrap().get("lastDayOpened").is_some());
        assert_eq!(db.get_custom_lists().unwrap()[0].name, "Mine");
        assert_eq!(db.load_list("20261205").unwrap()[0].text, "old task");
    }

    #[test]
    fn legacy_repeating_event_with_snake_case_fields_imports() {
        let db = Db::open_in_memory().unwrap();
        let backup = json!({
            "config": "{\"language\":\"en\"}",
            "customTodoListIds": "[]",
            "todoLists": {},
            "repeating_events": {
                "1794776739291": {
                    "start_date": "2026-11-17T00:00:00.000Z",
                    "repeating_rule": "DTSTART:20261117T000000Z\nRRULE:FREQ=WEEKLY;BYDAY=TU,TH,SA",
                    "type": "5",
                    "ocurrencesType": "",
                    "data": { "text": "repeating", "listId": "20261117" },
                    "id": "1794776739291",
                    "end_date": "2041-11-15T21:05:39.293Z"
                }
            },
            "repeating_events_by_date": {}
        });
        db.import_backup(&backup).unwrap();
        let events = db.load_repeating_events().unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events["1794776739291"].start_date.as_deref(), Some("2026-11-17T00:00:00.000Z"));
        assert!(events["1794776739291"].repeating_rule.contains("FREQ=WEEKLY"));

        // The frontend receives camelCase keys; snake_case is only accepted on import.
        let serialized = serde_json::to_value(&events["1794776739291"]).unwrap();
        assert_eq!(serialized["repeatingRule"], "DTSTART:20261117T000000Z\nRRULE:FREQ=WEEKLY;BYDAY=TU,TH,SA");
        assert_eq!(serialized["startDate"], "2026-11-17T00:00:00.000Z");
        assert_eq!(serialized["endDate"], "2041-11-15T21:05:39.293Z");
        assert!(serialized.get("repeating_rule").is_none());
        assert!(serialized.get("start_date").is_none());
    }

    #[test]
    fn config_migration_fills_new_keys() {
        let mut config = json!({ "calendar": true, "columns": 7 });
        migrate_config(&mut config);
        assert_eq!(config["columns"], json!(7));
        assert!(config.get("lastDayOpened").is_some());
        assert!(config.get("moveCompletedSubTaskToBottom").is_some());
    }

    #[test]
    fn day_lists_are_recognised() {
        assert!(is_day_list("20261205"));
        assert!(!is_day_list("20261205T1010101"));
        assert!(!is_day_list("custom"));
    }

    #[test]
    fn search_matches_text_description_tags_and_subtasks() {
        let db = Db::open_in_memory().unwrap();
        let mut tagged = sample_task("ship it", "20261205");
        tagged.tags = vec!["Work".into()];
        db.save_list("20261205", &[tagged, sample_task("call mum", "20261205")])
            .unwrap();

        assert_eq!(db.search_tasks("ship", 50).unwrap().len(), 1);
        // Case folding is Unicode-wide and must match the browser build.
        assert_eq!(db.search_tasks("work", 50).unwrap()[0].text, "ship it");
        assert_eq!(db.search_tasks("WORK", 50).unwrap()[0].text, "ship it");
        assert_eq!(db.search_tasks("notes", 50).unwrap().len(), 2); // sample desc, both tasks
        assert_eq!(db.search_tasks("two", 50).unwrap().len(), 2); // sample subtask, both tasks

        // A JSON-escaped tag must match its real text, and no query may match the
        // stored `[]` blob of an untagged task.
        let mut quoted = sample_task("quoted", "20261205");
        quoted.tags = vec!["a\"b".into()];
        let mut accented = sample_task("accented", "20261205");
        accented.tags = vec!["Épico".into()];
        db.save_list("20261205", &[quoted, accented]).unwrap();
        assert_eq!(db.search_tasks("a\"b", 50).unwrap().len(), 1);
        assert_eq!(db.search_tasks("épico", 50).unwrap().len(), 1);
        assert!(db.search_tasks("[]", 50).unwrap().is_empty());
    }

    #[test]
    fn subtask_matches_are_scoped_to_their_task() {
        let db = Db::open_in_memory().unwrap();
        let mut with_sub = sample_task("task with subtask", "20261205");
        with_sub.sub_task_list = vec![SubTask {
            id: None,
            text: "distinctive".into(),
            checked: false,
        }];
        let mut bare = sample_task("task without subtasks", "20261205");
        bare.sub_task_list = Vec::new();
        db.save_list("20261205", &[with_sub, bare]).unwrap();

        let hits = db.search_tasks("distinctive", 50).unwrap();
        assert_eq!(hits.len(), 1, "a subtask must not match unrelated tasks");
        assert_eq!(hits[0].text, "task with subtask");
    }

    #[test]
    fn search_escapes_wildcards_and_orders_unchecked_first() {
        let db = Db::open_in_memory().unwrap();
        let mut done = sample_task("100% task", "20261205");
        done.checked = true;
        db.save_list(
            "20261205",
            &[done, sample_task("100% open", "20261205")],
        )
        .unwrap();

        assert_eq!(db.search_tasks("100%", 50).unwrap().len(), 2);
        assert_eq!(db.search_tasks("%", 50).unwrap().len(), 2); // literal, not wildcard: only the "100%" rows
        assert_eq!(db.search_tasks("_", 50).unwrap().len(), 0); // no task text contains an underscore
        assert!(db.search_tasks("   ", 50).unwrap().is_empty()); // blank queries never scan
        assert!(db.search_tasks("100%", 0).unwrap().is_empty()); // limit 0 means no results
        let hits = db.search_tasks("100%", 1).unwrap();
        assert_eq!(hits.len(), 1);
        assert!(!hits[0].checked, "unchecked ranks first");
    }
}
