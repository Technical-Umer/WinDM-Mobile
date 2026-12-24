//! WinDM for Android. One window (the page); prompts the engine raises (sign in, download limit) are
//! shown inside it (`show_window`), Android's own parts (service, sharing, files) are in `android.rs`.

use crate::lock::Lock;
mod adblock;
mod android;
mod aria2;
mod commands;
mod credentials;
mod engine;
mod notify;
mod logfile;
mod errors;
mod grabber;
mod links;
mod lock;
mod stats;
mod media;
mod post;
mod secure;
mod site;
mod sites;
mod remote;
mod torrent;

use engine::Shared;
use tauri::{AppHandle, Manager, State};

/// Shows a prompt the engine raises (`login`: a site asks to sign in; `limit`: the download limit is reached) inside
/// the page: it asks `window_payload(id)` for what to show. On the desktop these were windows of their own.
pub fn show_window(app: &AppHandle, kind: &str, id: &str) {
    use tauri::Emitter;
    let _ = app.emit("open-window", serde_json::json!({ "kind": kind, "id": id }));
}

/// The page with Settings open at `page` (the download limit prompt's "Change download limit": "speed").
#[tauri::command]
fn open_settings_page(app: AppHandle, page: String) {
    let _ = tauri::Emitter::emit(&app, "open-settings", page);
}

/// What a small window shows (kept until the window is done).
#[tauri::command]
fn window_payload(engine: State<Shared>, id: String) -> Option<serde_json::Value> {
    engine.window_payloads.locked().get(&id).cloned()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "windm=info".into()))
        .init();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            #[cfg(target_os = "android")]
            {
                // Before the engine: torrents fetch over HTTPS (trackers, .torrent links, web seeds).
                if let Err(e) = android::init_tls_verifier() {
                    tracing::error!("HTTPS certificate checker not set up: {e}");
                }
                let data = app.path().app_data_dir().unwrap_or_else(|_| std::path::PathBuf::from("/data/data/app.windm/files"));
                let cache = app.path().app_cache_dir().unwrap_or_else(|_| data.join("cache"));
                engine::init_dirs(data, cache);
                // The browser's ad blocker: its saved engine, then the lists when a week old (adblock.rs). After the
                // folders are known: it keeps its lists there.
                tauri::async_runtime::spawn(adblock::start());
            }
            errors::init();
            let engine = engine::Engine::new(app.handle().clone());
            #[cfg(target_os = "android")]
            engine.check_download_dir();
            // Activity (owner, #144): the WinDM and Android versions, once at start.
            tauri::async_runtime::spawn(errors::note_start(app.handle().clone()));
            let sweeper = engine.clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    sweeper.sweep_finished();
                    tokio::time::sleep(std::time::Duration::from_secs(60)).await;
                }
            });
            // Downloads the in-app browser caught (BrowserActivity): added with the page's session, about once a
            // second, also while the browser covers WinDM's own page.
            #[cfg(target_os = "android")]
            {
                let catcher = engine.clone();
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    loop {
                        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
                        for c in android::take_captured() {
                            if !c.media.is_empty() {
                                tauri::async_runtime::spawn(android::add_caught_video(catcher.clone(), handle.clone(), c));
                                continue;
                            }
                            let name = c.name.clone().filter(|n| !n.trim().is_empty()).map(|n| windm_core::ipc::clean_file_name(&n));
                            let t = catcher.add_with_session(c.url.clone(), name, None, true, Some(c.session()));
                            crate::errors::note(&handle, "Downloader", &c.url, "Caught in the browser");
                            let _ = tauri::Emitter::emit(&handle, "windm-added", t.file_name.clone());
                        }
                    }
                });
            }
            app.manage(engine);
            aria2::apply(app.handle()); // aria2 RPC, when switched on (Round H); needs the engine managed

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            errors::error_log,
            android::take_incoming,
            commands::site::share_files,
            commands::tasks::check_folder,
            commands::tasks::missing_files,
            errors::log_error,
            errors::clear_errors,
            errors::delete_log_entries,
            errors::activity_log,
            errors::clear_activity,
            errors::export_log,
            commands::tasks::set_task_url,
            commands::site::grab_page,
            commands::media::open_in_browser,
            commands::tasks::speed_stats,
            commands::site::list_svg_grabs,
            commands::tasks::rename_task,
            window_payload,
            open_settings_page,
            commands::site::list_folder_grabs,
            commands::site::list_grab_files,
            commands::site::get_svg_grab,
            commands::site::delete_svg_grab,
            commands::site::save_page,
            commands::site::copy_files_to,
            commands::site::save_files,
            commands::site::existing_names,
            commands::site::grab_folder,
            commands::site::open_folder,
            commands::site::list_gifs,
            commands::site::read_media,
            commands::site::describe_links,
            commands::tasks::open_log_folder,
            commands::tasks::export_settings,
            commands::tasks::import_settings,
            commands::tasks::reset_settings,
            commands::tasks::list_dirs,
            commands::tasks::create_dir,
            commands::tasks::task_segments,
            commands::tasks::set_task_options,
            commands::tasks::cancel_queue_action,
            commands::tasks::get_state,
            commands::media::analyze_url,
            commands::media::resolve_link,
            commands::media::link_type,
            commands::site::grab_svgs,
            commands::site::saved_sites,
            commands::site::site_files,
            commands::site::hide_site,
            commands::tasks::add_task,
            commands::tasks::video_target,
            commands::tasks::file_exists,
            commands::tasks::pause_task,
            commands::tasks::resume_task,
            commands::tasks::remove_task,
            commands::tasks::pause_all,
            commands::tasks::resume_all,
            commands::tasks::set_settings,
            commands::tasks::open_task,
            commands::tasks::play_task,
            commands::tasks::sign_in,
            commands::tasks::proxy_login,
            commands::tasks::set_proxy_login,
            android::open_browser_cmd,
            android::clear_browser_data,
            commands::tasks::gofile_token,
            commands::tasks::set_gofile_token,
            commands::tasks::rpc_state,
            commands::media::analyze_video,
            commands::media::add_media,
            commands::torrents::torrent_inspect,
            commands::torrents::add_torrent,
            commands::torrents::torrent_files,
            commands::torrents::torrent_set_files,
            commands::torrents::torrent_details,
        ])
        .run(tauri::generate_context!())
        .expect("error while running WinDM");
}
