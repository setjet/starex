#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod artwork;
mod commands;
mod discord;
mod firewall;
mod github;
mod policy;
mod releases;
mod savedb;
mod sessions;
mod shortcuts;
mod state;
mod steam;
mod storage;
mod system;
mod trash;

use tauri::{Emitter, Manager, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

use crate::state::AppState;

fn main() {
    std::panic::set_hook(Box::new(|info| {
        log::error!("Starex crashed: {info}");
        eprintln!("Starex crashed: {info}");
    }));

    let builder = tauri::Builder::default();

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(id) = shortcuts::requested_game(args) {
                let _ = app.emit(commands::PLAY_EVENT, id);
            } else if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![system::START_HIDDEN_ARG]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build());

    let result = builder
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log::LevelFilter::Info)
                .max_file_size(2_000_000)
                .build(),
        )
        .plugin(tauri_plugin_window_state::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let state = match AppState::load() {
                Ok(state) => state,
                Err(e) => {
                    log::error!("could not open the data folder: {e}");
                    app.dialog()
                        .message(format!(
                            "Starex could not open its data folder.\n\n{e}\n\nCheck that the drive is \
                             available and that you have permission to write to it."
                        ))
                        .title("Starex could not start")
                        .kind(MessageDialogKind::Error)
                        .blocking_show();
                    return Err(e);
                }
            };
            app.asset_protocol_scope().allow_directory(&state.paths.artwork, true)?;
            *state.launch_request() = shortcuts::requested_game(std::env::args());
            let notes = state.paths.moving();
            std::thread::spawn(move || {
                let cleaned = starex_core::relocate::clean_partials(&notes);
                if cleaned > 0 {
                    log::info!("removed {cleaned} unfinished game moves");
                }
            });
            app.manage(state);
            policy::start(app.handle());
            artwork::trim_stored_logos_once(app.handle().clone());

            #[cfg(desktop)]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                #[cfg(any(windows, target_os = "linux"))]
                if let Err(e) = app.deep_link().register_all() {
                    log::warn!("could not register starex:// links: {e}");
                }
                let handle = app.handle().clone();
                app.deep_link().on_open_url(move |event| {
                    for url in event.urls() {
                        if let Some(id) = shortcuts::game_from_link(url.as_str()) {
                            let _ = handle.emit(commands::PLAY_EVENT, id);
                        }
                    }
                });
            }

            #[cfg(desktop)]
            {
                if let Err(e) = system::create_tray(app.handle()) {
                    log::warn!("could not create the tray icon: {e}");
                }
                let shortcut = app.state::<AppState>().settings().global_shortcut.clone();
                if let Err(e) = system::apply_shortcut(app.handle(), &shortcut) {
                    log::warn!("global shortcut not set: {e}");
                }
            }

            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let _ = savedb::get(&handle).await;
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && window.app_handle().state::<AppState>().settings().close_to_tray
            {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::bootstrap,
            commands::inspect_folder,
            commands::add_game,
            commands::github_lookup,
            commands::github_install,
            commands::github_discard,
            commands::update_game,
            commands::remove_game,
            commands::set_artwork,
            commands::fetch_artwork,
            commands::launch_game,
            commands::stop_game,
            commands::verify_game,
            commands::create_baseline,
            commands::delete_baseline,
            commands::baseline_info,
            commands::cancel_task,
            commands::save_settings,
            commands::reveal,
            commands::open_data_dir,
            commands::storage_overview,
            commands::move_plan,
            commands::move_game,
            commands::sync_saves,
            commands::save_sync_status,
            commands::open_link,
            commands::scan_game,
            commands::scan_folder,
            commands::suggest_save_locations,
            commands::list_save_backups,
            commands::backup_saves,
            commands::restore_saves,
            commands::check_runtimes,
            commands::install_runtime,
            commands::create_shortcut,
            commands::launch_link,
            commands::take_launch_request,
            commands::set_backdrop_image,
            commands::set_offline,
            commands::fetch_changelog,
            commands::scan_stores,
            commands::import_games,
            commands::store_status,
            commands::auto_import_stores,
            commands::steam_account,
            commands::sync_steam_playtime,
            commands::steam_news,
            commands::steam_achievements,
            commands::open_steam_news,
            commands::list_mods,
            commands::add_mod,
            commands::set_mod_enabled,
            commands::move_mod,
            commands::remove_mod,
            commands::reveal_mod,
            commands::mod_anti_cheat,
            commands::confirm_mod,
            commands::test_mods,
            commands::set_mods_enabled,
            commands::version_policy,
            commands::check_version_policy,
            commands::install_required_update,
        ])
        .run(tauri::generate_context!());

    if let Err(e) = result {
        log::error!("Starex stopped: {e}");
        eprintln!("Starex stopped: {e}");
        std::process::exit(1);
    }
}
