use std::collections::BTreeMap;
use std::sync::Mutex;

use chrono::Local;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Map, Value};

use crate::models::{Category, CustomList, LegacyCustomList, RepeatingEvent, SearchHit, SubTask, Task};

const SCHEMA_VERSION: i64 = 3;
const CONFIG_KEY: &str = "config";
/// The stamp of the last snapshot this device wrote, and who wrote it. Kept in
/// the settings table (not the config JSON) so a snapshot can carry it and a
/// pull can tell whether local data is newer than the remote file.
const SYNC_STAMP_KEY: &str = "syncStamp";
const SYNC_DEVICE_KEY: &str = "syncDevice";

pub struct Db {
    pub conn: Mutex<Connection>,
}

/// Older exports stored `null` for flags that are plain booleans ("checked",
/// "alarm") or plain numbers ("priority"). serde refuses `null` for those even
/// with `default`, so drop the keys and let the defaults apply instead of
/// failing the whole import.
fn normalize_legacy_nulls(tasks: &mut Value) {
    let Some(items) = tasks.as_array_mut() else {
        return;
    };
    for item in items {
        let Some(object) = item.as_object_mut() else {
            continue;
        };
        for key in ["checked", "alarm", "desc", "priority"] {
            if object.get(key).is_some_and(Value::is_null) {
                object.remove(key);
            }
        }
        if let Some(Value::Array(sub_tasks)) = object.get_mut("subTaskList") {
            for sub_task in sub_tasks.iter_mut() {
                if let Some(sub_object) = sub_task.as_object_mut() {
                    if sub_object.get("checked").is_some_and(Value::is_null) {
                        sub_object.remove("checked");
                    }
                }
            }
        }
    }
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
            Some(raw) => {
                // An older install's stored JSON lacks keys added since; fill them
                // and persist so the read that follows is already complete.
                let mut config: Value = serde_json::from_str(&raw).unwrap_or_else(|_| default_config());
                migrate_config(&mut config);
                drop(conn);
                self.save_config(&config)?;
                Ok(config)
            }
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

    /// Last stamp this device wrote to the remote, or 0 when it never synced.
    pub fn sync_stamp(&self) -> rusqlite::Result<i64> {
        let conn = self.lock();
        let raw: Option<String> = conn
            .query_row("SELECT value FROM settings WHERE key = ?1", [SYNC_STAMP_KEY], |row| row.get(0))
            .optional()?;
        Ok(raw.and_then(|text| text.parse().ok()).unwrap_or(0))
    }

    /// Remember the stamp after a push. Without this the local side would always
    /// look older than the remote and every pull would overwrite local edits.
    pub fn save_sync_stamp(&self, stamp: i64, device: &str) -> rusqlite::Result<()> {
        let conn = self.lock();
        conn.execute(
            "INSERT INTO settings(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![SYNC_STAMP_KEY, stamp.to_string()],
        )?;
        conn.execute(
            "INSERT INTO settings(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![SYNC_DEVICE_KEY, device],
        )?;
        Ok(())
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
                "SELECT id, text, checked, description, priority, category, time, alarm, repeating_event, duration, timer
                 FROM tasks WHERE list_id = ?1 ORDER BY position, id",
            )?;
            let rows = stmt.query_map([list_id], |row| {
                Ok(Task {
                    id: Some(row.get(0)?),
                    text: row.get(1)?,
                    checked: row.get(2)?,
                    list_id: list_id.to_string(),
                    desc: row.get(3)?,
                    sub_task_list: Vec::new(),
                    priority: row.get(4)?,
                    category: row.get(5)?,
                    time: row.get(6)?,
                    alarm: row.get(7)?,
                    repeating_event: row.get(8)?,
                    duration: row.get(9)?,
                    timer: row.get::<_, Option<String>>(10)?.and_then(|raw| serde_json::from_str(&raw).ok()),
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
                "INSERT INTO tasks(list_id, position, text, checked, description, priority, category, time, alarm, repeating_event, duration, timer)
                 VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    list_id,
                    position as i64,
                    task.text,
                    task.checked,
                    task.desc,
                    task.priority,
                    task.category,
                    task.time,
                    task.alarm,
                    task.repeating_event,
                    task.duration,
                    task.timer.as_ref().map(|value| value.to_string()),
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

    /// Rewrite every stored instance of a series in place.
    ///
    /// Covers days that are not loaded into the UI, and keeps per-instance
    /// progress: a subtask already ticked on an instance stays ticked as long as
    /// its position survives the edit.
    pub fn sync_repeating_instances(&self, id: &str, template: &Task) -> rusqlite::Result<()> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        let task_ids: Vec<i64> = {
            let mut stmt = tx.prepare("SELECT id FROM tasks WHERE repeating_event = ?1")?;
            let rows = stmt.query_map([id], |row| row.get(0))?;
            rows.collect::<rusqlite::Result<Vec<i64>>>()?
        };
        for task_id in task_ids {
            tx.execute(
                "UPDATE tasks SET text = ?2, description = ?3, priority = ?4, category = ?5,
                   time = ?6, alarm = ?7, duration = ?8 WHERE id = ?1",
                params![
                    task_id,
                    template.text,
                    template.desc,
                    template.priority,
                    template.category,
                    template.time,
                    template.alarm,
                    template.duration,
                ],
            )?;
            let previous: Vec<(bool,)> = {
                let mut stmt =
                    tx.prepare("SELECT checked FROM subtasks WHERE task_id = ?1 ORDER BY position, id")?;
                let rows = stmt.query_map([task_id], |row| Ok((row.get(0)?,)))?;
                rows.collect::<rusqlite::Result<Vec<_>>>()?
            };
            tx.execute("DELETE FROM subtasks WHERE task_id = ?1", [task_id])?;
            for (position, sub) in template.sub_task_list.iter().enumerate() {
                let checked = previous.get(position).map(|row| row.0).unwrap_or(false);
                tx.execute(
                    "INSERT INTO subtasks(task_id, position, text, checked) VALUES(?1, ?2, ?3, ?4)",
                    params![task_id, position as i64, sub.text, checked],
                )?;
            }
        }
        tx.commit()
    }

    // ---------------------------------------------------------- categories

    pub fn get_categories(&self) -> rusqlite::Result<Vec<Category>> {
        let conn = self.lock();
        let mut stmt =
            conn.prepare("SELECT id, name, color, emoji, position FROM categories ORDER BY position, id")?;
        let rows = stmt.query_map([], |row| {
            Ok(Category {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
                emoji: row.get(3)?,
                position: row.get(4)?,
            })
        })?;
        rows.collect()
    }

    pub fn save_categories(&self, categories: &[Category]) -> rusqlite::Result<()> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        for (index, category) in categories.iter().enumerate() {
            tx.execute(
                "INSERT INTO categories(id, name, color, emoji, position) VALUES(?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color,
                   emoji = excluded.emoji, position = excluded.position",
                params![category.id, category.name, category.color, category.emoji, index as i64],
            )?;
        }
        let keep: Vec<String> = categories.iter().map(|c| c.id.clone()).collect();
        let existing: Vec<String> = {
            let mut stmt = tx.prepare("SELECT id FROM categories")?;
            let rows = stmt.query_map([], |row| row.get(0))?;
            rows.collect::<rusqlite::Result<Vec<String>>>()?
        };
        for id in existing {
            if !keep.contains(&id) {
                // Detach the tasks wearing it instead of leaving dangling ids.
                tx.execute("UPDATE tasks SET category = NULL WHERE category = ?1", [&id])?;
                // Series templates carry a category too; left alone, the next
                // series edit would hand the deleted id back to its instances.
                tx.execute(
                    "UPDATE repeating_events
                     SET data = json_set(data, '$.category', NULL)
                     WHERE json_extract(data, '$.category') = ?1",
                    [&id],
                )?;
                tx.execute("DELETE FROM categories WHERE id = ?1", [&id])?;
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
            "categories": serde_json::to_value(self.get_categories()?).unwrap_or(Value::Array(vec![])),
            "todoLists": todo_lists,
            "repeating_events": events,
            "repeating_events_by_date": dates,
            "vertea": {
                "schema": SCHEMA_VERSION,
                "exportedAt": Local::now().to_rfc3339(),
                "engine": "tauri-rust-sqlite",
                "syncStamp": self.sync_stamp()?,
            }
        }))
    }

    pub fn import_backup(&self, data: &Value) -> rusqlite::Result<()> {
        let config = match data.get("config") {
            Some(Value::String(raw)) => serde_json::from_str::<Value>(raw).ok(),
            Some(value @ Value::Object(_)) => Some(value.clone()),
            _ => None,
        };
        let config = match config {
            Some(value) if value.is_object() => value,
            _ => {
                return Err(rusqlite::Error::InvalidParameterName(
                    "backup has no config".into(),
                ))
            }
        };

        // A backup from a newer build carries fields this binary cannot store.
        // Importing used to clear the database first and then drop them.
        if let Some(schema) = data.pointer("/vertea/schema").and_then(Value::as_i64) {
            if schema > SCHEMA_VERSION {
                return Err(rusqlite::Error::InvalidParameterName(format!(
                    "backup schema {schema} is newer than {SCHEMA_VERSION}"
                )));
            }
        }

        // Everything is parsed before anything is written. A backup that failed
        // halfway used to leave the database cleared and partly refilled, and
        // `unwrap_or_default` turned an unreadable list into an empty one.
        // Absent sections stay legal: a manual backup with no custom lists is
        // not corrupt, it is simply empty. Only sync snapshots go through the
        // stricter every-section check in `validateSnapshot` before this runs.
        let invalid = |what: &str, id: &str| {
            rusqlite::Error::InvalidParameterName(format!("backup {what} `{id}` is not valid"))
        };

        let mut custom_lists: Vec<CustomList> = Vec::new();
        if let Some(raw) = data.get("customTodoListIds") {
            let parsed: Value = match raw {
                Value::String(text) => serde_json::from_str(text)
                    .map_err(|_| invalid("custom lists", "customTodoListIds"))?,
                value => value.clone(),
            };
            if !parsed.is_null() {
                let legacy: Vec<LegacyCustomList> = serde_json::from_value(parsed)
                    .map_err(|_| invalid("custom lists", "customTodoListIds"))?;
                custom_lists = legacy
                    .into_iter()
                    .enumerate()
                    .map(|(index, item)| CustomList {
                        id: item.list_id,
                        name: item.list_name,
                        position: index as i64,
                    })
                    .collect();
            }
        }

        let mut categories: Vec<Category> = Vec::new();
        if let Some(raw) = data.get("categories") {
            let parsed: Value = match raw {
                Value::String(text) => {
                    serde_json::from_str(text).map_err(|_| invalid("categories", "categories"))?
                }
                value => value.clone(),
            };
            if !parsed.is_null() {
                categories =
                    serde_json::from_value(parsed).map_err(|_| invalid("categories", "categories"))?;
            }
        }

        let mut lists: Vec<(String, Vec<Task>)> = Vec::new();
        if let Some(Value::Object(todo_lists)) = data.get("todoLists") {
            for (list_id, value) in todo_lists {
                let mut value = value.clone();
                normalize_legacy_nulls(&mut value);
                let tasks: Vec<Task> =
                    serde_json::from_value(value).map_err(|_| invalid("list", list_id))?;
                lists.push((list_id.clone(), tasks));
            }
        }

        let mut events: Vec<RepeatingEvent> = Vec::new();
        if let Some(Value::Object(by_id)) = data.get("repeating_events") {
            for (id, value) in by_id {
                let mut event: RepeatingEvent =
                    serde_json::from_value(value.clone()).map_err(|_| invalid("event", id))?;
                if event.id.is_empty() {
                    event.id = id.clone();
                }
                events.push(event);
            }
        }

        let mut event_dates: Vec<(String, BTreeMap<String, bool>)> = Vec::new();
        if let Some(Value::Object(dates)) = data.get("repeating_events_by_date") {
            for (date, value) in dates {
                let ids: BTreeMap<String, bool> = serde_json::from_value(value.clone())
                    .map_err(|_| invalid("event dates", date))?;
                event_dates.push((date.clone(), ids));
            }
        }

        // Settings that describe *this machine's* session, not the data being
        // imported: carrying another device's values across would, for example,
        // make this install think it already ran today and skip the day rollover.
        let local = self.get_config().unwrap_or(Value::Null);
        let device_local: Vec<&str> = vec!["lastDayOpened", "firstTimeOpen", "version"];

        let mut config = config;
        migrate_config(&mut config);
        if let (Some(imported), Some(existing)) = (config.as_object_mut(), local.as_object()) {
            for key in &device_local {
                if let Some(value) = existing.get(*key) {
                    imported.insert((*key).to_string(), value.clone());
                }
            }
        }

        // The wipe and the refill are one transaction: a database error halfway
        // used to commit a cleared database and surface a half-imported state.
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        tx.execute_batch(
            "DELETE FROM subtasks;
             DELETE FROM tasks;
             DELETE FROM lists;
             DELETE FROM repeating_event_dates;
             DELETE FROM repeating_events;
             DELETE FROM categories;
             -- The sync stamp describes this device, not the data being replaced:
             -- keeping it is what lets the next pull compare correctly.
             DELETE FROM settings WHERE key NOT IN ('syncStamp', 'syncDevice');",
        )?;
        tx.execute(
            "INSERT INTO settings(key, value) VALUES(?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![CONFIG_KEY, config.to_string()],
        )?;
        for (index, list) in custom_lists.iter().enumerate() {
            tx.execute(
                "INSERT INTO lists(id, name, kind, position) VALUES(?1, ?2, 'custom', ?3)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, position = excluded.position, kind = 'custom'",
                params![list.id, list.name, index as i64],
            )?;
        }
        let keep: Vec<&str> = custom_lists.iter().map(|l| l.id.as_str()).collect();
        let stale_lists: Vec<String> = {
            let mut stmt = tx.prepare("SELECT id FROM lists WHERE kind = 'custom'")?;
            let rows = stmt.query_map([], |row| row.get(0))?;
            rows.collect::<rusqlite::Result<Vec<String>>>()?
        };
        for id in stale_lists {
            if !keep.contains(&id.as_str()) {
                tx.execute("DELETE FROM lists WHERE id = ?1", [&id])?;
            }
        }
        for (index, category) in categories.iter().enumerate() {
            tx.execute(
                "INSERT INTO categories(id, name, color, emoji, position) VALUES(?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = excluded.color,
                   emoji = excluded.emoji, position = excluded.position",
                params![category.id, category.name, category.color, category.emoji, index as i64],
            )?;
        }
        let keep_categories: Vec<&str> = categories.iter().map(|c| c.id.as_str()).collect();
        let stale_categories: Vec<String> = {
            let mut stmt = tx.prepare("SELECT id FROM categories")?;
            let rows = stmt.query_map([], |row| row.get(0))?;
            rows.collect::<rusqlite::Result<Vec<String>>>()?
        };
        for id in stale_categories {
            if !keep_categories.contains(&id.as_str()) {
                tx.execute("UPDATE tasks SET category = NULL WHERE category = ?1", [&id])?;
                tx.execute(
                    "UPDATE repeating_events
                     SET data = json_set(data, '$.category', NULL)
                     WHERE json_extract(data, '$.category') = ?1",
                    [&id],
                )?;
                tx.execute("DELETE FROM categories WHERE id = ?1", [&id])?;
            }
        }
        for (list_id, tasks) in &lists {
            Self::ensure_list(&tx, list_id)?;
            tx.execute("DELETE FROM tasks WHERE list_id = ?1", [list_id])?;
            for (position, task) in tasks.iter().enumerate() {
                tx.execute(
                    "INSERT INTO tasks(list_id, position, text, checked, description, priority, category, time, alarm, repeating_event, duration, timer)
                     VALUES(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                    params![
                        list_id,
                        position as i64,
                        task.text,
                        task.checked,
                        task.desc,
                        task.priority,
                        task.category,
                        task.time,
                        task.alarm,
                        task.repeating_event,
                        task.duration,
                        task.timer.as_ref().map(|value| value.to_string()),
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
        }
        for event in &events {
            tx.execute(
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
        }
        for (date, ids) in &event_dates {
            tx.execute("DELETE FROM repeating_event_dates WHERE date = ?1", [date])?;
            for id in ids.keys() {
                tx.execute(
                    "INSERT OR IGNORE INTO repeating_event_dates(date, event_id) VALUES(?1, ?2)",
                    params![date, id],
                )?;
            }
        }
        tx.commit()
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
                OR EXISTS (SELECT 1 FROM categories c
                           WHERE c.id = t.category AND lower_unicode(c.name) LIKE ?1 ESCAPE '\\')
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
             DELETE FROM categories;
             -- The sync stamp describes this device, not the data being replaced:
             -- keeping it is what lets the next pull compare correctly.
             DELETE FROM settings WHERE key NOT IN ('syncStamp', 'syncDevice');",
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
            CREATE TABLE IF NOT EXISTS categories (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL DEFAULT '',
                color TEXT NOT NULL DEFAULT '',
                emoji TEXT NOT NULL DEFAULT '',
                position INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
                position INTEGER NOT NULL,
                text TEXT NOT NULL,
                checked INTEGER NOT NULL DEFAULT 0,
                description TEXT NOT NULL DEFAULT '',
                priority INTEGER NOT NULL DEFAULT 0,
                category TEXT,
                time TEXT,
                alarm INTEGER NOT NULL DEFAULT 0,
                repeating_event TEXT,
                duration INTEGER,
                timer TEXT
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
        // A v1 database was created with `color`/`tags` columns. They never shipped,
        // so they are dropped rather than migrated.
        if version == 1 {
            conn.execute_batch(
                "ALTER TABLE tasks ADD COLUMN category TEXT;
                 ALTER TABLE tasks DROP COLUMN color;
                 ALTER TABLE tasks DROP COLUMN tags;",
            )?;
        }
        if version < 3 {
            // v3 adds the timer columns; the CREATE TABLE above only covers a
            // fresh database, so an existing file grows them here.
            let has_duration: i64 = conn.query_row(
                "SELECT COUNT(*) FROM pragma_table_info('tasks') WHERE name = 'duration'",
                [],
                |row| row.get(0),
            )?;
            if has_duration == 0 {
                conn.execute_batch(
                    "ALTER TABLE tasks ADD COLUMN duration INTEGER;
                     ALTER TABLE tasks ADD COLUMN timer TEXT;",
                )?;
            }
        }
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
        "version": env!("CARGO_PKG_VERSION"),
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
        "reportErrors": false,
        "experimentalSearch": false,
        "interfaceSounds": true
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
    fill(object, "experimentalSearch", json!(false));
    fill(object, "interfaceSounds", json!(true));
    // 3.2.0: smart parsing and priority sorting are new behaviours, sync is
    // opt-in so no network starts without a wizard.
    fill(object, "smartParsing", json!(true));
    fill(object, "sortByPriority", json!(false));
    fill(object, "syncEnabled", json!(false));
    fill(object, "syncEveryMinutes", json!(15));
    fill(object, "syncOnChange", json!(true));
    fill(object, "syncOnClose", json!(true));
    // The stored version describes the build that wrote it, not a preference:
    // overwrite it so an upgraded install never reports its old version.
    object.insert("version".into(), json!(env!("CARGO_PKG_VERSION")));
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
            time: Some("16:20".into()),
            ..Task::default()
        }
    }

    #[test]
    fn syncing_a_series_rewrites_every_instance_and_keeps_subtask_progress() {
        let db = Db::open_in_memory().unwrap();
        // A past day and a day far outside what the UI ever loads.
        db.save_list("20260101", &[sample_task("old", "20260101")]).unwrap();
        db.save_list("20991231", &[sample_task("future", "20991231")]).unwrap();
        for list in ["20260101", "20991231"] {
            let conn = db.lock();
            conn.execute(
                "UPDATE tasks SET repeating_event = 'ev1' WHERE list_id = ?1",
                [list],
            )
            .unwrap();
        }

        let mut template = sample_task("renamed", "");
        template.priority = 3;
        template.sub_task_list[1].text = "renamed sub".into();
        db.sync_repeating_instances("ev1", &template).unwrap();

        for list in ["20260101", "20991231"] {
            let loaded = db.load_list(list).unwrap();
            assert_eq!(loaded.len(), 1, "list {list}");
            assert_eq!(loaded[0].text, "renamed", "list {list}");
            assert_eq!(loaded[0].priority, 3, "list {list}");
            // Position 0 keeps its pre-existing tick; position 1 was never ticked.
            assert!(loaded[0].sub_task_list[0].checked, "list {list}");
            assert!(!loaded[0].sub_task_list[1].checked, "list {list}");
            assert_eq!(loaded[0].sub_task_list[1].text, "renamed sub", "list {list}");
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
        // Ordering is data too: the round trip must preserve the exact order of
        // tasks within a list, of custom lists, and of categories.
        let ordered: Vec<Task> = ["first", "second", "third", "fourth"]
            .into_iter()
            .map(|text| sample_task(text, list))
            .collect();
        db.save_list(list, &ordered).unwrap();
        db.save_custom_lists(&[
            CustomList { id: "c1".into(), name: "Later".into(), position: 0 },
            CustomList { id: "c2".into(), name: "Home".into(), position: 1 },
            CustomList { id: "c3".into(), name: "Errands".into(), position: 2 },
        ])
        .unwrap();
        db.save_categories(&[
            Category { id: "w1".into(), name: "Work".into(), color: "#06b6d4".into(), emoji: "💼".into(), position: 0 },
            Category { id: "h1".into(), name: "Home".into(), color: "#77e785".into(), emoji: "".into(), position: 1 },
        ])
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
        let texts: Vec<String> = restored.load_list(list).unwrap().iter().map(|task| task.text.clone()).collect();
        assert_eq!(texts, ["first", "second", "third", "fourth"]);
        let list_names: Vec<String> = restored.get_custom_lists().unwrap().iter().map(|list| list.name.clone()).collect();
        assert_eq!(list_names, ["Later", "Home", "Errands"]);
        assert_eq!(restored.load_repeating_events().unwrap()["42"].id, "42");
        assert!(restored.load_event_dates(list).unwrap().contains_key("42"));
        assert_eq!(restored.get_config().unwrap()["darkTheme"], json!(true));
        let categories = restored.get_categories().unwrap();
        assert_eq!(categories.len(), 2);
        assert_eq!(categories[0].name, "Work");
        assert_eq!(categories[1].emoji, "");
    }

    #[test]
    fn import_refuses_a_newer_schema_without_touching_local_data() {
        let db = Db::open_in_memory().unwrap();
        let list = "20261205";
        db.save_list(list, &[sample_task("keep me", list)]).unwrap();

        let backup = json!({
            "config": json!({}).to_string(),
            "todoLists": { list: [] },
            "vertea": { "schema": SCHEMA_VERSION + 1 },
        });
        assert!(db.import_backup(&backup).is_err());
        // The database must be exactly as it was: a rejected import is a no-op.
        assert_eq!(db.load_list(list).unwrap()[0].text, "keep me");
    }

    #[test]
    fn import_rejects_an_unreadable_list_instead_of_emptying_it() {
        let db = Db::open_in_memory().unwrap();
        let list = "20261205";
        db.save_list(list, &[sample_task("keep me", list)]).unwrap();

        let backup = json!({
            "config": json!({}).to_string(),
            // `text` is a number: the whole list is unreadable.
            "todoLists": { list: [{ "text": 5 }] },
        });
        assert!(db.import_backup(&backup).is_err());
        assert_eq!(db.load_list(list).unwrap()[0].text, "keep me");
    }

    #[test]
    fn import_rolls_back_completely_when_a_write_fails() {
        let db = Db::open_in_memory().unwrap();
        let list = "20261205";
        db.save_list(list, &[sample_task("keep me", list)]).unwrap();
        db.save_custom_lists(&[CustomList { id: "c1".into(), name: "Kept".into(), position: 0 }])
            .unwrap();

        // Make the second list's insert fail partway through the refill, after
        // the wipe and the first list are already in the transaction. The whole
        // import must roll back, not commit what it managed to write.
        {
            let conn = db.lock();
            conn.execute_batch(
                "CREATE TRIGGER probe_fail BEFORE INSERT ON tasks
                 WHEN NEW.text = 'explode' BEGIN SELECT RAISE(ABORT, 'probe'); END;",
            )
            .unwrap();
        }
        let backup = json!({
            "config": json!({}).to_string(),
            "customTodoListIds": json!([{ "list_id": "c9", "list_name": "New" }]).to_string(),
            "todoLists": {
                "20261206": [{ "text": "fine" }],
                "20261207": [{ "text": "explode" }],
            },
        });
        assert!(db.import_backup(&backup).is_err());

        assert_eq!(db.load_list(list).unwrap()[0].text, "keep me");
        let names: Vec<String> = db
            .get_custom_lists()
            .unwrap()
            .into_iter()
            .map(|list| list.name)
            .collect();
        assert_eq!(names, ["Kept"]);
        // The wiped-then-rolled-back config must still be the local default,
        // not the empty object a committed import would have installed.
        assert_eq!(db.get_config().unwrap()["language"], json!("en"));
    }

    #[test]
    fn import_accepts_legacy_null_flags() {
        let db = Db::open_in_memory().unwrap();
        let list = "20261205";
        let backup = json!({
            "config": json!({}).to_string(),
            "todoLists": { list: [{ "text": "old", "checked": null, "alarm": null, "priority": null }] },
        });
        db.import_backup(&backup).unwrap();
        let loaded = &db.load_list(list).unwrap()[0];
        assert_eq!(loaded.text, "old");
        assert!(!loaded.checked);
    }

    #[test]
    fn duration_and_timer_survive_save_reload_and_sync() {
        let db = Db::open_in_memory().unwrap();
        let list = "20261205";
        let mut task = sample_task("focused", list);
        task.duration = Some(25);
        task.timer = Some(json!({ "startedAt": 1_765_000_000_000_i64, "accumulated": 90_000, "running": true }));
        db.save_list(list, &[task.clone()]).unwrap();

        let loaded = &db.load_list(list).unwrap()[0];
        assert_eq!(loaded.duration, Some(25));
        assert_eq!(loaded.timer.as_ref().unwrap()["running"], json!(true));
        assert_eq!(loaded.timer.as_ref().unwrap()["accumulated"], json!(90_000));

        // A whole-snapshot sync must carry the timer state to another device.
        let snapshot = db.export_backup().unwrap();
        let restored = Db::open_in_memory().unwrap();
        restored.import_backup(&snapshot).unwrap();
        let synced = &restored.load_list(list).unwrap()[0];
        assert_eq!(synced.duration, Some(25));
        assert_eq!(synced.timer.as_ref().unwrap()["startedAt"], json!(1_765_000_000_000_i64));

        // A task without a timer keeps the columns empty rather than inventing one.
        let plain = sample_task("plain", list);
        db.save_list(list, &[plain]).unwrap();
        let plain = &db.load_list(list).unwrap()[0];
        assert_eq!(plain.duration, None);
        assert!(plain.timer.is_none());
    }

    #[test]
    fn a_v2_database_gains_the_timer_columns_on_open() {
        let path = tempfile::tempdir().unwrap().keep().join("v2.db");
        {
            // A v2 file: the tasks table predates duration/timer.
            let conn = rusqlite::Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                 INSERT INTO meta VALUES ('schema', '2');
                 CREATE TABLE tasks (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    list_id TEXT NOT NULL,
                    position INTEGER NOT NULL,
                    text TEXT NOT NULL,
                    checked INTEGER NOT NULL DEFAULT 0,
                    description TEXT NOT NULL DEFAULT '',
                    priority INTEGER NOT NULL DEFAULT 0,
                    category TEXT,
                    time TEXT,
                    alarm INTEGER NOT NULL DEFAULT 0,
                    repeating_event TEXT
                 );
                 INSERT INTO tasks(list_id, position, id, text, checked) VALUES ('20261205', 0, 1, 'old', 0);",
            )
            .unwrap();
        }
        let db = Db::open(&path).unwrap();
        let loaded = &db.load_list("20261205").unwrap()[0];
        assert_eq!(loaded.text, "old");
        assert_eq!(loaded.duration, None);
        assert!(loaded.timer.is_none());
    }

    #[test]
    fn the_sync_stamp_outlives_a_data_import_but_not_a_sync_identity() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.sync_stamp().unwrap(), 0);
        db.save_sync_stamp(1_765_000_000_000, "device-a").unwrap();
        assert_eq!(db.sync_stamp().unwrap(), 1_765_000_000_000);

        // An import replaces every list, yet this device's own clock must stay:
        // otherwise the next pull would think local data is older than the file
        // it just wrote and overwrite itself.
        let snapshot = json!({ "config": "{}", "todoLists": { "20261205": [] } });
        db.import_backup(&snapshot).unwrap();
        assert_eq!(db.sync_stamp().unwrap(), 1_765_000_000_000);

        // The exported snapshot carries it, so another device can compare.
        let exported = db.export_backup().unwrap();
        assert_eq!(exported["vertea"]["syncStamp"], json!(1_765_000_000_000_i64));
    }

    #[test]
    fn categories_save_reorders_and_detaches_removed_ones() {
        let db = Db::open_in_memory().unwrap();
        let list = "20261205";
        db.save_categories(&[
            Category { id: "a".into(), name: "A".into(), color: "#111111".into(), emoji: "🅰".into(), position: 0 },
            Category { id: "b".into(), name: "B".into(), color: "#222222".into(), emoji: "🅱".into(), position: 1 },
        ])
        .unwrap();
        let mut task = sample_task("wears A", list);
        task.category = Some("a".into());
        db.save_list(list, &[task]).unwrap();

        // Reordering writes position by index, not by the value the caller sent.
        db.save_categories(&[
            Category { id: "b".into(), name: "B renamed".into(), color: "#222222".into(), emoji: "🅱".into(), position: 9 },
            Category { id: "a".into(), name: "A".into(), color: "#111111".into(), emoji: "🅰".into(), position: 9 },
        ])
        .unwrap();
        let loaded = db.get_categories().unwrap();
        assert_eq!(loaded[0].id, "b");
        assert_eq!(loaded[0].name, "B renamed");
        assert_eq!(loaded[1].position, 1);

        // Deleting the category a task wears must detach it, not leave a phantom id.
        db.save_categories(&[Category { id: "b".into(), name: "B renamed".into(), color: "#222222".into(), emoji: "🅱".into(), position: 0 }])
            .unwrap();
        assert_eq!(db.get_categories().unwrap().len(), 1);
        assert_eq!(db.get_categories().unwrap()[0].id, "b");
        assert_eq!(db.load_list(list).unwrap()[0].category, None);
    }

    #[test]
    fn a_v1_database_migrates_to_categories() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE lists (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '',
               kind TEXT NOT NULL CHECK(kind IN ('day','custom')), position INTEGER NOT NULL DEFAULT 0);
             CREATE TABLE tasks (
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               list_id TEXT NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
               position INTEGER NOT NULL, text TEXT NOT NULL,
               checked INTEGER NOT NULL DEFAULT 0, description TEXT NOT NULL DEFAULT '',
               color TEXT NOT NULL DEFAULT 'none', priority INTEGER NOT NULL DEFAULT 0,
               time TEXT, alarm INTEGER NOT NULL DEFAULT 0, repeating_event TEXT,
               tags TEXT NOT NULL DEFAULT '[]');
             PRAGMA user_version = 1;",
        )
        .unwrap();
        conn.execute("INSERT INTO lists(id, kind) VALUES('20261205','day')", [])
            .unwrap();
        conn.execute(
            "INSERT INTO tasks(list_id, position, text, color, tags) VALUES('20261205', 0, 'kept', '#fff', '[\"Old\"]')",
            [],
        )
        .unwrap();

        let db = Db::init(conn).unwrap();
        let tasks = db.load_list("20261205").unwrap();
        assert_eq!(tasks[0].text, "kept");
        assert_eq!(tasks[0].category, None);
        assert!(db.get_categories().unwrap().is_empty());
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
        // New opt-ins must arrive off/on without touching an existing key.
        assert_eq!(config["experimentalSearch"], json!(false));
        assert_eq!(config["interfaceSounds"], json!(true));
    }

    #[test]
    fn day_lists_are_recognised() {
        assert!(is_day_list("20261205"));
        assert!(!is_day_list("20261205T1010101"));
        assert!(!is_day_list("custom"));
    }

    #[test]
    fn search_matches_text_description_category_and_subtasks() {
        let db = Db::open_in_memory().unwrap();
        db.save_categories(&[Category {
            id: "c1".into(),
            name: "Work".into(),
            color: "#06b6d4".into(),
            emoji: "💼".into(),
            position: 0,
        }])
        .unwrap();
        let mut tagged = sample_task("ship it", "20261205");
        tagged.category = Some("c1".into());
        db.save_list("20261205", &[tagged, sample_task("call mum", "20261205")])
            .unwrap();

        assert_eq!(db.search_tasks("ship", 50).unwrap().len(), 1);
        // Case folding is Unicode-wide and must match the browser build.
        assert_eq!(db.search_tasks("work", 50).unwrap()[0].text, "ship it");
        assert_eq!(db.search_tasks("WORK", 50).unwrap()[0].text, "ship it");
        assert_eq!(db.search_tasks("notes", 50).unwrap().len(), 2); // sample desc, both tasks
        assert_eq!(db.search_tasks("two", 50).unwrap().len(), 2); // sample subtask, both tasks

        // A category name with an accent must fold like the browser build.
        db.save_categories(&[Category {
            id: "c2".into(),
            name: "Épico".into(),
            color: "#f97316".into(),
            emoji: "🔥".into(),
            position: 1,
        }])
        .unwrap();
        let mut accented = sample_task("accented", "20261205");
        accented.category = Some("c2".into());
        db.save_list("20261205", &[accented]).unwrap();
        assert_eq!(db.search_tasks("épico", 50).unwrap().len(), 1);

        // A task pointing at a category that no longer exists must not match.
        let mut orphan = sample_task("orphan", "20261205");
        orphan.category = Some("gone".into());
        db.save_list("20261205", &[orphan]).unwrap();
        assert!(db.search_tasks("gone", 50).unwrap().is_empty());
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
