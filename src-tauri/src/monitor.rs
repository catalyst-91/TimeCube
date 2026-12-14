use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

fn output_label(output: u32) -> Result<String, String> {
    if !(1..=99999).contains(&output) {
        return Err("Invalid confidence output".into());
    }
    Ok(format!("confidence-output-{output}"))
}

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
pub async fn open_local_confidence(
    app: AppHandle,
    window: WebviewWindow,
    output: u32,
    monitor: usize,
    fullscreen: bool,
) -> Result<(), String> {
    if window.label() != "main" { return Err("Open displays from the operator window".into()); }
    let label = output_label(output)?;
    let monitors = window.available_monitors().map_err(|error| error.to_string())?;
    let target = monitors.get(monitor).ok_or("Monitor is no longer available")?;
    let display = match app.get_webview_window(&label) {
        Some(display) => display,
        None => WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("display.html".into()))
            .title(format!("Time Cube Output {output}"))
            .initialization_script(format!("window.timeCubeOutputId = {output};"))
            .visible(false)
            .inner_size(800.0, 500.0)
            .build()
            .map_err(|error| error.to_string())?,
    };
    let already_fullscreen = display.is_fullscreen().map_err(|error| error.to_string())?;
    let selected_monitor = display.current_monitor().map_err(|error| error.to_string())?
        .is_some_and(|monitor| monitor.position() == target.position());
    if already_fullscreen && fullscreen && selected_monitor {
        return display.show().map_err(|error| error.to_string());
    }
    if already_fullscreen {
        display.set_fullscreen(false).map_err(|error| error.to_string())?;
    }
    display.set_position(*target.position()).map_err(|error| error.to_string())?;
    display.show().map_err(|error| error.to_string())?;
    if fullscreen {
        display.set_fullscreen(true).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn close_local_confidence(app: AppHandle, window: WebviewWindow, output: u32) -> Result<(), String> {
    if window.label() != "main" { return Err("Close displays from the operator window".into()); }
    if let Some(display) = app.get_webview_window(&output_label(output)?) {
        display.close().map_err(|error| error.to_string())?;
    }
    Ok(())
}
