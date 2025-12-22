mod commands;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            commands::greet,
            commands::nostr::verify_nsec,
            commands::nostr::generate_new_nsec,
            commands::nostr::fetch_calendar_events,
            commands::nostr::publish_calendar_event,
            commands::nostr::delete_calendar_event,
            commands::nostr::fetch_contact_list,
            commands::nostr::send_direct_message
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
