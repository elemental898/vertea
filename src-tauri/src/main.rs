// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if let Some(index) = args.iter().position(|arg| arg == "--import-backup") {
        let Some(path) = args.get(index + 1) else {
            eprintln!("usage: vertea --import-backup <file.wtdb>");
            std::process::exit(2);
        };
        match vertea_lib::import_backup_to_default_db(path) {
            Ok(()) => {
                println!("Imported {path}");
                return;
            }
            Err(error) => {
                eprintln!("Import failed: {error}");
                std::process::exit(1);
            }
        }
    }
    vertea_lib::run()
}
