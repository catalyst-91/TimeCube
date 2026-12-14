use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LABEL: &str = "confidence-local";

#[tauri::command]
pub fn list_monitors(window: WebviewWindow) -> Result<Vec<String>, String> {
    window.available_monitors()
        .map(|monitors| monitors.iter().enumerate().map(|(index, monitor)| {
            format!("{} · {} × {}", monitor.name().cloned().unwrap_or_else(|| format!("Display {}", index + 1)),
                monitor.size().width, monitor.size().height)
        }).collect())
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub async fn open_local_confidence(app: AppHandle, window: WebviewWindow, monitor: usize) -> Result<(), String> {
    if window.label() != "main" { return Err("Open displays from the operator window".into()); }
    let monitors = window.available_monitors().map_err(|error| error.to_string())?;
    let target = monitors.get(monitor).ok_or("Monitor is no longer available")?;
    let display = match app.get_webview_window(LABEL) {
        Some(display) => {
            display.set_fullscreen(false).map_err(|error| error.to_string())?;
            display
        }
        None => WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("display.html".into()))
            .title("Time Cube Confidence Display")
            .visible(false)
            .inner_size(800.0, 500.0)
            .build()
            .map_err(|error| error.to_string())?,
    };
    display.set_position(*target.position()).map_err(|error| error.to_string())?;
    display.show().map_err(|error| error.to_string())?;
    display.set_fullscreen(true).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn toggle_confidence_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    if window.label() != LABEL { return Err("Fullscreen toggle is for the confidence window".into()); }
    let fullscreen = !window.is_fullscreen().map_err(|error| error.to_string())?;
    window.set_fullscreen(fullscreen).map_err(|error| error.to_string())?;
    Ok(fullscreen)
}
