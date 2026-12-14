use std::path::PathBuf;
use tauri::{AppHandle, State};

pub struct SmokeTest {
    pub directory: Option<tempfile::TempDir>,
}

impl SmokeTest {
    pub fn new(enabled: bool) -> std::io::Result<Self> {
        Ok(Self {
            directory: if enabled { Some(tempfile::tempdir()?) } else { None },
        })
    }

    pub fn directory_path(&self) -> Option<PathBuf> {
        self.directory.as_ref().map(|directory| directory.path().to_path_buf())
    }
}

#[tauri::command]
pub fn smoke_enabled(state: State<'_, SmokeTest>) -> bool {
    state.directory.is_some()
}

#[tauri::command]
pub fn finish_smoke(app: AppHandle, state: State<'_, SmokeTest>, error: Option<String>) -> Result<(), String> {
    if state.directory.is_none() { return Err("Desktop smoke test is not active".into()); }
    if let Some(error) = error {
        eprintln!("Desktop smoke test failed: {error}");
        app.exit(1);
    } else {
        println!("Desktop smoke test passed");
        app.exit(0);
    }
    Ok(())
}
