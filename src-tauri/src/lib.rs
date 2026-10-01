mod email;
mod mdk;
pub mod nostr;
mod reminders;
mod subscription_service;
mod zap;

use crate::nostr::calendar::calendar_sync::{SyncManager, SyncSettings};
use mdk::{MdkManager, MdkSettings};
use reminders::{ReminderManager, ReminderSettings};
use std::sync::Arc;
use subscription_service::{SubscriptionService, SubscriptionSettings};
#[cfg(desktop)]
use tauri::Manager;
use tokio::sync::RwLock;

#[derive(Clone)]
struct SyncSettingsState {
    settings: Arc<RwLock<SyncSettings>>,
}

#[tauri::command]
async fn init_mdk(
    nsec: String,
    manager: tauri::State<'_, MdkManager>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    if crate::nostr::bunker::is_remote_signer(&nsec) {
        // Remote signers cannot provide the raw key MDK needs; MLS features stay off.
        return Ok(());
    }
    let keys = ::nostr::Keys::parse(nsec.trim()).map_err(|e| e.to_string())?;
    manager.init(&app, keys).await
}

#[tauri::command]
async fn get_mdk_settings(manager: tauri::State<'_, MdkManager>) -> Result<MdkSettings, String> {
    Ok(manager.get_settings().await)
}

#[tauri::command]
async fn update_mdk_settings(
    settings: MdkSettings,
    manager: tauri::State<'_, MdkManager>,
) -> Result<(), String> {
    manager.update_settings(settings).await;
    Ok(())
}

#[tauri::command]
async fn send_invisible_event(
    month: String,
    event: mdk::CalendarEventRequest,
    manager: tauri::State<'_, MdkManager>,
) -> Result<::nostr::Event, String> {
    manager.send_invisible_event(&month, event).await
}

#[tauri::command]
async fn update_invisible_event(
    month: String,
    old_identifier: String,
    event: mdk::CalendarEventRequest,
    manager: tauri::State<'_, MdkManager>,
) -> Result<::nostr::Event, String> {
    manager
        .update_invisible_event(&month, &old_identifier, event)
        .await
}

#[tauri::command]
async fn fetch_invisible_events(
    month: String,
    manager: tauri::State<'_, MdkManager>,
) -> Result<Vec<::nostr::Event>, String> {
    manager.fetch_invisible_events(&month).await
}

#[tauri::command]
async fn process_mdk_event(
    event: ::nostr::Event,
    manager: tauri::State<'_, MdkManager>,
) -> Result<(), String> {
    manager.process_received_event(&event).await
}

#[tauri::command]
async fn update_reminder_settings(
    settings: ReminderSettings,
    manager: tauri::State<'_, ReminderManager>,
) -> Result<(), String> {
    manager.update_settings(settings).await;
    Ok(())
}

#[tauri::command]
async fn update_sync_settings(
    settings: SyncSettings,
    manager: tauri::State<'_, SyncManager>,
    state: tauri::State<'_, SyncSettingsState>,
) -> Result<(), String> {
    manager.update_settings(settings.clone()).await;
    let mut current = state.settings.write().await;
    *current = settings;
    Ok(())
}

#[tauri::command]
async fn trigger_sync(
    manager: tauri::State<'_, SyncManager>,
    app: tauri::AppHandle,
    force_all: Option<bool>,
) -> Result<(), String> {
    manager.manual_sync(app, force_all.unwrap_or(false)).await
}

#[tauri::command]
async fn update_subscription_settings(
    settings: SubscriptionSettings,
    service: tauri::State<'_, SubscriptionService>,
    app: tauri::AppHandle,
) -> Result<(), String> {
    service.update_settings(settings, app).await;
    Ok(())
}

#[tauri::command]
async fn is_subscription_running(
    service: tauri::State<'_, SubscriptionService>,
) -> Result<bool, String> {
    Ok(service.is_running().await)
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
async fn delete_invisible_event(
    month: String,
    identifier: String,
    manager: tauri::State<'_, MdkManager>,
) -> Result<(), String> {
    manager.delete_invisible_event(&month, &identifier).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let reminder_manager = ReminderManager::new();
    let reminder_manager_clone = reminder_manager.clone();

    let sync_manager = SyncManager::new();
    let sync_manager_clone = sync_manager.clone();

    let subscription_service = SubscriptionService::new();
    let subscription_service_clone = subscription_service.clone();

    let mdk_manager = MdkManager::new();

    let sync_settings_state = SyncSettingsState {
        settings: Arc::new(RwLock::new(SyncSettings::default())),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .manage(reminder_manager)
        .manage(sync_manager)
        .manage(sync_settings_state)
        .manage(subscription_service)
        .manage(mdk_manager)
        .setup(|app| {
            let handle = app.handle().clone();
            let handle_clone = handle.clone();
            let handle_clone2 = handle.clone();

            tauri::async_runtime::spawn(async move {
                reminder_manager_clone.run_loop(handle).await;
            });

            tauri::async_runtime::spawn(async move {
                sync_manager_clone.run_loop(handle_clone).await;
            });

            tauri::async_runtime::spawn(async move {
                subscription_service_clone.run_loop(handle_clone2).await;
            });

            #[cfg(desktop)]
            {
                use tauri::image::Image;
                use tauri::menu::{MenuBuilder, MenuItemBuilder};
                use tauri::tray::TrayIconBuilder;

                let show = MenuItemBuilder::with_id("show", "Open Yawmiya").build(app)?;
                let quit = MenuItemBuilder::with_id("quit", "Quit Yawmiya").build(app)?;
                let menu = MenuBuilder::new(app).items(&[&show, &quit]).build()?;

                let icon = Image::from_path("icons/yawmiya-transparent.png").unwrap_or_else(|_| {
                    Image::from_bytes(include_bytes!("../icons/yawmiya-transparent.png"))
                        .expect("failed to load tray icon")
                });

                TrayIconBuilder::new()
                    .icon(icon)
                    .menu(&menu)
                    .tooltip("Yawmiya")
                    .on_menu_event(|app, event| match event.id().as_ref() {
                        "show" => {
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                        "quit" => {
                            app.exit(0);
                        }
                        _ => {}
                    })
                    .build(app)?;
            }

            Ok(())
        })
        .on_window_event(|_window, _event| {
            #[cfg(desktop)]
            if let tauri::WindowEvent::CloseRequested { api, .. } = _event {
                let _ = _window.hide();
                api.prevent_close();
            }
        })
        .invoke_handler(tauri::generate_handler![
            update_reminder_settings,
            update_sync_settings,
            trigger_sync,
            update_subscription_settings,
            is_subscription_running,
            get_app_version,
            email::send_email,
            email::send_email_via_llm,
            email::send_email_via_service,
            zap::sign_zap_request,
            zap::fetch_zap_receipt,
            init_mdk,
            get_mdk_settings,
            update_mdk_settings,
            send_invisible_event,
            update_invisible_event,
            fetch_invisible_events,
            delete_invisible_event,
            process_mdk_event,
            // nostr: keys
            crate::nostr::hex_to_npub,
            crate::nostr::npub_to_hex,
            crate::nostr::nsec_to_hex,
            crate::nostr::generate_new_nsec,
            crate::nostr::parse_pubkey,
            crate::nostr::verify_nsec,
            // nostr: NIP-46 remote signer
            crate::nostr::bunker_connect,
            crate::nostr::bunker_disconnect,
            crate::nostr::bunker_take_auth_urls,
            crate::nostr::nostrconnect_start,
            crate::nostr::nostrconnect_poll,
            crate::nostr::nostrconnect_cancel,
            // nostr: calendar
            crate::nostr::derive_calendar_keys,
            crate::nostr::fetch_calendar_events,
            crate::nostr::publish_batch_calendar_events,
            crate::nostr::publish_calendar_event,
            crate::nostr::delete_calendar_event,
            crate::nostr::fetch_calendars,
            crate::nostr::publish_calendar,
            crate::nostr::delete_calendar,
            crate::nostr::fetch_calendar_contact_lists,
            crate::nostr::publish_calendar_contact_list,
            crate::nostr::decrypt_private_events,
            crate::nostr::fetch_rsvps,
            crate::nostr::fetch_user_rsvps,
            crate::nostr::fetch_received_rsvps,
            crate::nostr::publish_rsvp,
            // nostr: profile
            crate::nostr::fetch_profiles,
            crate::nostr::fetch_contact_list,
            crate::nostr::update_contact_list,
            // nostr: messages
            crate::nostr::send_direct_message,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
