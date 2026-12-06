use std::collections::BTreeMap;

use serde_json::Value;
use tauri::{
    menu::{Menu, MenuItem},
    AppHandle, Manager, State,
};

use crate::db::Db;
use crate::models::{Category, CustomList, RepeatingEvent, SearchHit, Task};

type CmdResult<T> = Result<T, String>;

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

#[tauri::command]
pub fn get_config(db: State<'_, Db>) -> CmdResult<Value> {
    db.get_config().map_err(err)
}

#[tauri::command]
pub fn save_config(db: State<'_, Db>, config: Value) -> CmdResult<()> {
    db.save_config(&config).map_err(err)
}

#[tauri::command]
pub fn load_list(db: State<'_, Db>, list_id: String) -> CmdResult<Vec<Task>> {
    db.load_list(&list_id).map_err(err)
}

#[tauri::command]
pub fn save_list(db: State<'_, Db>, list_id: String, tasks: Vec<Task>) -> CmdResult<()> {
    db.save_list(&list_id, &tasks).map_err(err)
}

#[tauri::command]
pub fn delete_list(db: State<'_, Db>, list_id: String) -> CmdResult<()> {
    db.delete_list(&list_id).map_err(err)
}

#[tauri::command]
pub fn search_tasks(db: State<'_, Db>, query: String, limit: Option<u32>) -> CmdResult<Vec<SearchHit>> {
    db.search_tasks(&query, limit.unwrap_or(50) as usize).map_err(err)
}

#[tauri::command]
pub fn rename_list(db: State<'_, Db>, list_id: String, name: String) -> CmdResult<()> {
    db.rename_list(&list_id, &name).map_err(err)
}

#[tauri::command]
pub fn get_custom_lists(db: State<'_, Db>) -> CmdResult<Vec<CustomList>> {
    db.get_custom_lists().map_err(err)
}

#[tauri::command]
pub fn save_custom_lists(db: State<'_, Db>, lists: Vec<CustomList>) -> CmdResult<()> {
    db.save_custom_lists(&lists).map_err(err)
}

#[tauri::command]
pub fn sync_repeating_instances(db: State<'_, Db>, id: String, template: Task) -> CmdResult<()> {
    db.sync_repeating_instances(&id, &template).map_err(err)
}

#[tauri::command]
pub fn get_categories(db: State<'_, Db>) -> CmdResult<Vec<Category>> {
    db.get_categories().map_err(err)
}

#[tauri::command]
pub fn save_categories(db: State<'_, Db>, categories: Vec<Category>) -> CmdResult<()> {
    db.save_categories(&categories).map_err(err)
}

#[tauri::command]
pub fn load_repeating_events(db: State<'_, Db>) -> CmdResult<BTreeMap<String, RepeatingEvent>> {
    db.load_repeating_events().map_err(err)
}

#[tauri::command]
pub fn save_repeating_event(db: State<'_, Db>, event: RepeatingEvent) -> CmdResult<()> {
    db.save_repeating_event(&event).map_err(err)
}

#[tauri::command]
pub fn delete_repeating_event(db: State<'_, Db>, id: String) -> CmdResult<()> {
    db.delete_repeating_event(&id).map_err(err)
}

#[tauri::command]
pub fn load_event_dates(db: State<'_, Db>, date: String) -> CmdResult<BTreeMap<String, bool>> {
    db.load_event_dates(&date).map_err(err)
}

#[tauri::command]
pub fn save_event_dates(
    db: State<'_, Db>,
    date: String,
    ids: BTreeMap<String, bool>,
) -> CmdResult<()> {
    db.save_event_dates(&date, &ids).map_err(err)
}

#[tauri::command]
pub fn export_backup(db: State<'_, Db>, path: String) -> CmdResult<()> {
    let backup = db.export_backup().map_err(err)?;
    let body = serde_json::to_string(&backup).map_err(err)?;
    std::fs::write(path, body).map_err(err)
}

#[tauri::command]
pub fn import_backup(db: State<'_, Db>, path: String) -> CmdResult<()> {
    let body = std::fs::read_to_string(path).map_err(err)?;
    let data: Value = serde_json::from_str(&body).map_err(err)?;
    db.import_backup(&data).map_err(err)
}

#[tauri::command]
pub fn clear_all_data(db: State<'_, Db>) -> CmdResult<()> {
    db.clear_all_data().map_err(err)
}

#[tauri::command]
pub fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

// ------------------------------------------------------------------- sync

use crate::sync::{self, SyncConfig};

fn credentials(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(err)?;
    Ok(sync::credentials_path(&dir))
}

#[tauri::command]
pub async fn sync_save_config(app: AppHandle, config: SyncConfig) -> CmdResult<()> {
    sync::save_config(&credentials(&app)?, &config)
}

#[tauri::command]
pub fn sync_load_config(app: AppHandle) -> CmdResult<Option<SyncConfig>> {
    sync::load_config(&credentials(&app)?)
}

/// Probe the configured store: real requests, so the wizard can confirm the
/// credentials work before committing to them.
#[tauri::command]
pub async fn sync_test(config: SyncConfig) -> CmdResult<Vec<String>> {
    sync::probe(&config)
}

#[tauri::command]
pub async fn sync_pull(app: AppHandle, db: State<'_, Db>, config: SyncConfig, stamp: i64, device: String) -> CmdResult<sync::PullResult> {
    let backups = app.path().app_data_dir().map_err(err)?.join("backups");
    sync::pull(&db, &config, stamp, &device, &backups)
}

/// Import a snapshot returned by `sync_pull` (a pull that found a newer remote).
/// Rust owns the write so the browser and desktop paths share one implementation.
#[tauri::command]
pub fn sync_apply(db: State<'_, Db>, snapshot: Value) -> CmdResult<()> {
    db.import_backup(&snapshot).map_err(err)
}

#[tauri::command]
pub async fn sync_push(app: AppHandle, db: State<'_, Db>, config: SyncConfig, stamp: i64, device: String) -> CmdResult<()> {
    let backups = app.path().app_data_dir().map_err(err)?.join("backups");
    sync::push(&db, &config, stamp, &device, Some(&backups))
}

#[tauri::command]
pub async fn sync_forget(config: SyncConfig) -> CmdResult<()> {
    sync::forget(&config)
}

#[tauri::command]
pub fn set_tray_icon(app: AppHandle, dark: bool) {
    let bytes: &[u8] = if dark {
        include_bytes!("../../public/trayIconDark.png")
    } else {
        include_bytes!("../../public/trayIcon.png")
    };
    if let Ok(image) = tauri::image::Image::from_bytes(bytes) {
        if let Some(tray) = app.tray_by_id("main-tray") {
            let _ = tray.set_icon(Some(image));
        }
    }
}

#[tauri::command]
pub fn set_tray_menu(app: AppHandle, open: String, quit: String) -> Result<(), String> {
    let open_item = MenuItem::with_id(&app, "open", open, true, None::<&str>).map_err(err)?;
    let quit_item = MenuItem::with_id(&app, "quit", quit, true, None::<&str>).map_err(err)?;
    let menu = Menu::with_items(&app, &[&open_item, &quit_item]).map_err(err)?;
    if let Some(tray) = app.tray_by_id("main-tray") {
        tray.set_menu(Some(menu)).map_err(err)?;
    }
    Ok(())
}
