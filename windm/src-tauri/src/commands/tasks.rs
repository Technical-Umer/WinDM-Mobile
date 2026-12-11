//! Commands for downloads, queues and settings.

use std::path::PathBuf;

use serde::Serialize;
use tauri::State;

use crate::engine::{self, Settings, Shared, Task};
use crate::*;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    tasks: Vec<Task>,
    settings: Settings,
    queues: Vec<engine::Queue>,
    platform: &'static str,
}

#[tauri::command]
pub fn get_state(engine: State<Shared>) -> Snapshot {
    Snapshot {
        tasks: engine.visible_tasks(),
        settings: engine.settings(),
        queues: engine.queues(),
        platform: std::env::consts::OS,
    }
}

#[tauri::command]
pub fn rename_task(engine: State<Shared>, id: String, name: String) -> Result<(), String> {
    engine.rename_task(&id, &name)
}

/// Numbers for the speed panel in the title bar.
#[tauri::command]
pub fn speed_stats(engine: State<Shared>) -> stats::SpeedStats {
    engine.speed_stats()
}

#[tauri::command]
pub fn add_task(
    engine: State<Shared>,
    url: String,
    file_name: Option<String>,
    directory: Option<String>,
    connections: Option<usize>,
    start: bool,
    queue: Option<String>,
    checksum: Option<String>,
    confirm_id: Option<String>,
    overwrite: Option<bool>,
) -> Task {
    let directory = directory.filter(|d| !d.trim().is_empty()).map(PathBuf::from);
    let url = links::unwrap_or_same(&url);
    // File already exists → "Overwrite the old file" (pop-ups plan part 4): replaced when the new one is done.
    let old = (overwrite == Some(true)).then(|| engine.existing_file(file_name.clone(), &url, directory.clone())).flatten().map(|(old, _)| old);
    let _ = confirm_id; // a browser download's id (the add-on): none on Android
    // A GoFile file link carries the account token as its cookie (links.rs), saved with the download, encrypted.
    let task = match links::gofile_session(&url) {
        Some(session) => engine.add_with_session(url, file_name, directory, start, queue, Some(session)),
        None => engine.add(url, file_name, directory, connections, start, queue, checksum),
    };
    engine.replace_when_done(&task.id, old);
    engine.task(&task.id).unwrap_or(task)
}

/// The file a new download would replace (File already exists, pop-ups plan part 4): its name, folder and the
/// "name (1)" a rename would use; None when the name is free.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Existing {
    name: String,
    folder: String,
    renamed: String,
}

fn existing(engine: &Shared, url: &str, file_name: Option<String>, directory: Option<PathBuf>, except: Option<&str>) -> Option<Existing> {
    let (old, free) = engine.existing_file_except(file_name, url, directory, except)?;
    let name = |p: &std::path::Path| p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    Some(Existing { name: name(&old), folder: old.parent().map(|p| p.display().to_string()).unwrap_or_default(), renamed: name(&free) })
}

#[tauri::command]
pub fn file_exists(engine: State<Shared>, url: String, file_name: Option<String>, directory: Option<String>, except: Option<String>) -> Option<Existing> {
    let url = links::unwrap_or_same(&url);
    existing(&engine, &url, file_name, directory.filter(|d| !d.trim().is_empty()).map(PathBuf::from), except.as_deref())
}

/// A video or song's name before it's added (pop-ups plan part 4): the name WinDM will give it and, when that's
/// already in the folder, the File already exists details ("name (1)" for Rename).
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoTarget {
    base: String,
    renamed: String,
    existing: Option<Existing>,
}

#[tauri::command]
pub async fn video_target(engine: State<'_, Shared>, url: String, quality: String, directory: Option<String>, extras: Option<crate::media::VideoExtras>, except: Option<String>) -> Result<Option<VideoTarget>, String> {
    let extras = engine.music_default(&quality, extras.unwrap_or_default());
    let directory = directory.filter(|d| !d.trim().is_empty()).map(PathBuf::from);
    let Some((dir, base, ext)) = engine.video_target(&url, &quality, &extras, directory).await else { return Ok(None) };
    // Rename's name: the one the early start already uses ("name (1)"), not the next free one after it.
    let own = except.as_deref().and_then(|id| engine.task(id)).and_then(|t| {
        if t.path == dir { t.video_name.clone() } else if t.path.parent() == Some(dir.as_path()) { t.path.file_stem().map(|s| s.to_string_lossy().to_string()) } else { None }
    });
    let renamed = own.filter(|s| s.starts_with(base.as_str())).unwrap_or_else(|| crate::media::free_stem(&dir, &base, &ext));
    let file = dir.join(format!("{base}.{ext}"));
    // An unfinished download writing this name, or the one this window already started in the background
    // (`except`, finished or not), is not "already there" (Edge add-on test 2026-11-29).
    let busy = engine.tasks().iter().any(|t| {
        let same = (t.path == dir && t.video_name.as_deref() == Some(base.as_str())) || t.path == file;
        same && (t.status != crate::engine::Status::Completed || except.as_deref() == Some(t.id.as_str()))
    });
    let existing = (file.is_file() && !busy).then(|| Existing { name: format!("{base}.{ext}"), folder: dir.display().to_string(), renamed: format!("{renamed}.{ext}") });
    Ok(Some(VideoTarget { base, renamed, existing }))
}

#[tauri::command]
pub fn set_task_url(engine: State<Shared>, id: String, url: String) -> Result<(), String> {
    engine.set_url(&id, &url)
}

#[tauri::command]
pub fn put_queue(engine: State<Shared>, queue: engine::Queue) -> engine::Queue {
    engine.put_queue(queue)
}

#[tauri::command]
pub fn delete_queue(engine: State<Shared>, id: String) {
    engine.delete_queue(&id)
}

#[tauri::command]
pub fn start_queue(engine: State<Shared>, id: String) -> bool {
    engine.start_queue(&id)
}

#[tauri::command]
pub fn stop_queue(engine: State<Shared>, id: String) {
    engine.stop_queue(&id)
}

#[tauri::command]
pub fn set_task_queue(engine: State<Shared>, ids: Vec<String>, queue: Option<String>) {
    engine.set_task_queue(&ids, queue)
}

#[tauri::command]
pub fn move_task(engine: State<Shared>, id: String, delta: i32) {
    engine.move_task(&id, delta)
}

#[tauri::command]
pub fn cancel_queue_action(engine: State<Shared>) {
    engine.cancel_queue_action()
}

#[tauri::command]
pub fn pause_task(engine: State<Shared>, id: String) {
    engine.pause(&id)
}

#[tauri::command]
pub fn resume_task(engine: State<Shared>, id: String) {
    engine.resume(&id)
}

#[tauri::command]
pub fn remove_task(engine: State<Shared>, id: String, delete_file: bool) {
    engine.remove(&id, delete_file)
}

#[tauri::command]
pub fn pause_all(engine: State<Shared>) {
    engine.pause_all()
}

#[tauri::command]
pub fn resume_all(engine: State<Shared>) {
    engine.resume_all()
}

/// Whether WinDM can save into `path` (Choose folder checks before taking it; on Android only Download and the
/// folders inside it can be written without "All files access").
#[tauri::command]
pub fn check_folder(path: String) -> Result<(), String> {
    crate::android::folder_writable(std::path::Path::new(&path))
}

#[tauri::command]
pub fn set_settings(engine: State<Shared>, mut settings: Settings) {
    // Browser › Only these file types: plain extensions, the same rule as the add-on's (control.rs).
    settings.clipboard_ignore = clean_sites(settings.clipboard_ignore);
    // aria2: a secret code the first time it's switched on (other apps must send it).
    if settings.rpc_enabled && settings.rpc_secret.trim().is_empty() {
        settings.rpc_secret = uuid::Uuid::new_v4().simple().to_string();
    }
    engine.set_settings(settings)
}

/// Settings › Advanced › Let other apps send downloads (aria2): "Ready on port 6800" or why it isn't.
#[tauri::command]
pub fn rpc_state() -> String {
    crate::aria2::state()
}

/// Settings › Advanced › Proxy: the saved user name (never the password) and whether a password is saved.
#[tauri::command]
pub fn proxy_login() -> Option<(String, bool)> {
    crate::credentials::proxy_login().map(|(u, p)| (u, !p.is_empty()))
}

/// Saves the proxy's login in Windows' password store (empty user name = remove) and applies it.
#[tauri::command]
pub fn set_proxy_login(engine: State<Shared>, user: String, password: String) -> Result<(), String> {
    // An empty password box keeps the saved password (the box never shows it).
    let password = match (password.is_empty(), crate::credentials::proxy_login()) {
        (true, Some((_, old))) => old,
        _ => password,
    };
    crate::credentials::save_proxy_login(&user, &password)?;
    engine.reapply_settings();
    Ok(())
}

/// Whether a GoFile account token is saved (never the token itself).
#[tauri::command]
pub fn gofile_token() -> bool {
    crate::credentials::gofile_token().is_some()
}

/// Saves the GoFile account token, encrypted (empty = remove).
#[tauri::command]
pub fn set_gofile_token(token: String) -> Result<(), String> {
    crate::credentials::save_gofile_token(&token)
}

/// The Sign in window's answer (Round G): see `engine::login`.
#[tauri::command]
pub fn sign_in(engine: State<Shared>, id: String, user: String, password: String) -> Result<(), String> {
    engine.sign_in(&id, user, password)
}

/// Play while downloading (row menu, info panel, download window): see `engine::play`.
#[tauri::command]
pub fn play_task(engine: State<Shared>, id: String) -> Result<(), String> {
    engine.play(&id)
}

/// Opens the file with its default app, or selects it in File Explorer.
#[tauri::command]
pub fn open_task(engine: State<Shared>, id: String, reveal: bool) -> Result<(), String> {
    let task = engine.task(&id).ok_or("Download not found")?;
    // A finished file that was moved or deleted: say so instead of opening the folder (FEEDBACK #15).
    let Some(path) = on_disk(&task) else {
        if task.status == engine::Status::Completed {
            return Err(MISSING_FILE.into());
        }
        return opened(engine::open_path(&task.path, reveal), reveal);
    };
    opened(engine::open_path(&path, reveal), reveal)
}

/// Open / Show in folder that no app took (Android): say so rather than nothing happening.
fn opened(ok: bool, reveal: bool) -> Result<(), String> {
    match (ok, reveal) {
        (true, _) => Ok(()),
        (false, false) => Err("No app on this device can open this file.".into()),
        (false, true) => Err("Couldn't open the folder. Find the file in your Files app, under Download › WinDM.".into()),
    }
}

/// Where a download is on disk, if it is. A torrent's path is `<its folder>\<torrent name>`; a torrent whose files
/// have no common folder (they sit straight in its folder) is there when that folder still has files in it (owner,
/// 2026-11-28: such torrents showed as missing).
fn on_disk(task: &engine::Task) -> Option<std::path::PathBuf> {
    if task.path.exists() {
        return Some(task.path.clone());
    }
    if task.kind != engine::Kind::Torrent {
        return None;
    }
    let folder = task.path.parent()?;
    std::fs::read_dir(folder).ok()?.flatten().next().map(|_| folder.to_path_buf())
}

pub const MISSING_FILE: &str = "This file isn't on your device any more. It was moved or deleted.";

/// Finished downloads whose file is gone (moved or deleted outside WinDM).
#[tauri::command]
pub fn missing_files(engine: State<Shared>) -> Vec<String> {
    engine.tasks().into_iter().filter(|t| t.status == engine::Status::Completed && on_disk(t).is_none()).map(|t| t.id).collect()
}

#[tauri::command]
pub fn task_segments(engine: State<Shared>, id: String) -> Option<engine::Segments> {
    engine.segments(&id)
}

#[tauri::command]
pub fn set_task_options(engine: State<Shared>, id: String, options: engine::TaskOptions) {
    engine.set_task_options(&id, options)
}

/// Settings › Advanced › Log file › Open folder.
#[tauri::command]
pub fn open_log_folder() {
    let dir = crate::logfile::folder();
    let _ = std::fs::create_dir_all(&dir);
    engine::open_path(&dir, false);
}

/// Settings › Advanced › Backup. One JSON file: WinDM's settings plus the window's own choices kept in localStorage
/// (`local`: sounds, animated icons, shortcuts…), so an import brings everything back.
#[tauri::command]
pub fn export_settings(engine: State<Shared>, path: String, local: serde_json::Value) -> Result<(), String> {
    let doc = serde_json::json!({ "windm": "settings", "version": crate::errors::VERSION, "settings": engine.settings(), "local": local });
    std::fs::write(&path, serde_json::to_vec_pretty(&doc).map_err(|e| e.to_string())?).map_err(|e| format!("Couldn't save the file: {e}"))
}

/// Reads an exported file; returns the window's own choices (`local`) for the window to put back.
#[tauri::command]
pub fn import_settings(engine: State<Shared>, app: tauri::AppHandle, path: String) -> Result<serde_json::Value, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("Couldn't read the file: {e}"))?;
    let doc: serde_json::Value = serde_json::from_slice(&bytes).map_err(|_| "This isn't a WinDM settings file".to_string())?;
    if doc["windm"] != "settings" {
        return Err("This isn't a WinDM settings file".into());
    }
    let settings: Settings = serde_json::from_value(doc["settings"].clone()).map_err(|e| format!("The settings in this file can't be read: {e}"))?;
    engine.set_settings(settings.clone());
    use tauri::Emitter;
    let _ = app.emit("settings-changed", &settings);
    Ok(doc["local"].clone())
}

/// Settings › Advanced › Reset all settings: every setting back to how WinDM comes, except the download folder (the
/// list and the files stay where they are).
#[tauri::command]
pub fn reset_settings(engine: State<Shared>, app: tauri::AppHandle) -> Settings {
    let old = engine.settings();
    let fresh = Settings { download_dir: old.download_dir, connections_version: old.connections_version, ..Settings::default() };
    engine.set_settings(fresh.clone());
    use tauri::Emitter;
    let _ = app.emit("settings-changed", &fresh);
    fresh
}

/// Lists sorted non-hidden subdirectory names inside `path` (defaulting to `/storage/emulated/0` on Android).
#[tauri::command]
pub fn list_dirs(path: Option<String>) -> Result<Vec<String>, String> {
    let base = match path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(p) => PathBuf::from(p),
        None => {
            #[cfg(target_os = "android")]
            { PathBuf::from("/storage/emulated/0") }
            #[cfg(not(target_os = "android"))]
            { dirs::home_dir().unwrap_or_else(|| PathBuf::from("/")) }
        }
    };
    let entries = std::fs::read_dir(&base).map_err(|e| format!("Couldn't open {}: {e}", base.display()))?;
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !name.starts_with('.') && entry.file_type().is_ok_and(|t| t.is_dir()) {
            out.push(name);
        }
    }
    out.sort_by_key(|a| a.to_lowercase());
    Ok(out)
}

/// Creates `path` (and any missing parents) for user-selected folders.
#[tauri::command]
pub fn create_dir(path: String) -> Result<(), String> {
    let p = path.trim();
    if p.is_empty() {
        return Err("Folder path is empty".into());
    }
    std::fs::create_dir_all(p).map_err(|e| format!("Couldn't create {p}: {e}"))
}

/// General › Copied links to ignore: plain host names ("https://www.x.com/a" → "www.x.com", "*.x.com" → "x.com").
pub fn clean_sites(list: Vec<String>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for raw in list {
        let mut h = raw.trim().to_lowercase();
        if let Some(i) = h.find("://") {
            h = h[i + 3..].to_string();
        }
        let h = h.split(['/', '?', '#']).next().unwrap_or("").trim_start_matches("*.").trim_start_matches('.').to_string();
        if !h.is_empty() && !h.contains(char::is_whitespace) && !out.contains(&h) {
            out.push(h);
        }
    }
    out
}

#[cfg(test)]
mod clean_tests {
    #[test]
    fn copied_link_sites_are_plain_host_names() {
        assert_eq!(super::clean_sites(vec!["https://www.X.com/a?b".into(), "*.y.org".into(), " ".into(), "www.x.com".into()]), vec!["www.x.com", "y.org"]);
    }
}
