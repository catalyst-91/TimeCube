fn main() {
    let commands = &[
        "load_workspace",
        "save_workspace",
        "start_confidence",
        "stop_confidence",
        "publish_confidence",
        "read_local_confidence",
        "list_monitors",
        "open_local_confidence",
        "toggle_confidence_fullscreen",
        "enable_replication",
        "disable_replication",
        "publish_checkpoint",
        "pull_checkpoint",
        "start_osc",
        "stop_osc",
        "poll_osc",
        "send_osc_cue",
        "import_document",
        "export_xlsx",
        "connect_hardware_clock",
        "sync_hardware_clock",
        "disconnect_hardware_clock",
        "smoke_enabled",
        "finish_smoke",
    ];
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(commands)),
    )
    .expect("failed to build Time Cube");
}
