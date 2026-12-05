mod commands;
mod db;
mod models;

use db::Db;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, WindowEvent,
};

/// Directory Tauri uses for app data on Linux (`$XDG_DATA_HOME/<identifier>`).
fn default_data_dir() -> std::path::PathBuf {
    let base = std::env::var_os("XDG_DATA_HOME")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| {
            std::path::PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(".local/share")
        });
    base.join("io.github.elemental898.vertea")
}

/// Headless migration entry point: import a legacy `.wtdb` backup into the app database.
pub fn import_backup_to_default_db(path: &str) -> Result<(), String> {
    let dir = default_data_dir();
    std::fs::create_dir_all(&dir).map_err(|error| error.to_string())?;
    let database = Db::open(&dir.join("vertea.db")).map_err(|error| error.to_string())?;
    let body = std::fs::read_to_string(path).map_err(|error| error.to_string())?;
    let data: serde_json::Value = serde_json::from_str(&body).map_err(|error| error.to_string())?;
    database.import_backup(&data).map_err(|error| error.to_string())?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let database = Db::open(&data_dir.join("vertea.db"))?;
            app.manage(database);

            let open = MenuItem::with_id(app, "open", "Open Vertea", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            TrayIconBuilder::with_id("main-tray")
                .icon(app.default_window_icon().cloned().unwrap())
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let database = window.app_handle().state::<Db>();
                if database.run_in_background() {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    window.app_handle().exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_config,
            commands::save_config,
            commands::load_list,
            commands::save_list,
            commands::search_tasks,
            commands::delete_list,
            commands::rename_list,
            commands::get_categories,
            commands::get_custom_lists,
            commands::save_categories,
            commands::sync_repeating_instances,
            commands::save_custom_lists,
            commands::load_repeating_events,
            commands::save_repeating_event,
            commands::delete_repeating_event,
            commands::load_event_dates,
            commands::save_event_dates,
            commands::export_backup,
            commands::import_backup,
            commands::clear_all_data,
            commands::get_app_version,
            commands::set_tray_icon,
            commands::set_tray_menu,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Vertea");
}

fn show_main_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}
