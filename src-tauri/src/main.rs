#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod confidence;
mod documents;
mod hardware_clock;
mod monitor;
mod osc;
mod smoke;

use std::path::PathBuf;
use tauri::{Manager, State};
use timecube_core::storage::Library;

struct DatabasePath(PathBuf);

#[tauri::command]
fn load_workspace(path: State<'_, DatabasePath>) -> Result<Option<String>, String> {
    Library::open(&path.0)
        .and_then(|library| library.load_workspace())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn save_workspace(path: State<'_, DatabasePath>, payload: String) -> Result<(), String> {
    if payload.len() > 8 * 1024 * 1024 {
        return Err("Workspace exceeds the 8 MiB storage limit.".into());
    }
    Library::open(&path.0)
        .and_then(|library| library.save_workspace(&payload))
        .map_err(|error| error.to_string())
}

fn portable_directory() -> std::io::Result<PathBuf> {
    let executable = std::env::current_exe()?;
    let directory = executable.parent().ok_or_else(|| {
        std::io::Error::other("Could not locate the Time Cube executable")
    })?;
    #[cfg(target_os = "macos")]
    let directory = directory
        .ancestors()
        .find(|path| path.extension().is_some_and(|extension| extension == "app"))
        .and_then(|bundle| bundle.parent())
        .unwrap_or(directory);
    Ok(directory.join("TimeCubeData"))
}

fn main() {
    tauri::Builder::default()
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                for (label, output) in window.app_handle().webview_windows() {
                    if label.starts_with("confidence-output-") {
                        let _ = output.close();
                    }
                }
            }
        })
        .setup(|app| {
            let smoke = smoke::SmokeTest::new(std::env::args_os().any(|arg| arg == "--smoke-test"))?;
            let directory = if let Some(path) = smoke.directory_path() {
                path
            } else if std::env::args_os().any(|arg| arg == "--portable") {
                portable_directory()?
            } else {
                app.path().app_data_dir()?
            };
            app.manage(smoke);
            std::fs::create_dir_all(&directory)?;
            let path = directory.join("timecube.sqlite3");
            Library::open(&path)?;
            app.manage(DatabasePath(path));
            Ok(())
        })
        .manage(confidence::DisplayState::default())
        .manage(osc::OscState::default())
        .manage(hardware_clock::ClockState::default())
        .invoke_handler(tauri::generate_handler![
            load_workspace,
            save_workspace,
            confidence::start_confidence,
            confidence::stop_confidence,
            confidence::publish_confidence,
            confidence::read_local_confidence,
            monitor::list_monitors,
            monitor::open_local_confidence,
            monitor::close_local_confidence,
            confidence::enable_replication,
            confidence::disable_replication,
            confidence::publish_checkpoint,
            confidence::pull_checkpoint,
            osc::start_osc,
            osc::stop_osc,
            osc::poll_osc,
            osc::send_osc_cue,
            documents::import_document,
            documents::export_xlsx,
            hardware_clock::connect_hardware_clock,
            hardware_clock::sync_hardware_clock,
            hardware_clock::disconnect_hardware_clock,
            smoke::smoke_enabled,
            smoke::finish_smoke,
        ])
        .run(tauri::generate_context!())
        .expect("Time Cube could not start");
}
