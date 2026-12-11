//! Commands for videos (YouTube) and links (what a link is, where it opens).

use std::path::PathBuf;

use serde::Serialize;
use tauri::State;

use crate::engine::{self, Kind, Shared, Task};
use crate::*;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkInfo {
    /// The link as WinDM downloads it (v1.6: wrapped links unwrapped, arXiv → the PDF).
    url: String,
    file_name: String,
    size: Option<u64>,
    resumable: bool,
    category: String,
}

#[tauri::command]
pub async fn analyze_video(engine: State<'_, Shared>, url: String) -> Result<media::VideoInfo, String> {
    media::analyze_video_cached(&url, None).await.map_err(|e| if e.starts_with(media::BOT_CHECK) { engine.bot_check_text(false, true) } else { e })
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn add_media(
    engine: State<Shared>,
    kind: Kind,
    url: String,
    quality: String,
    title: Option<String>,
    thumbnail: Option<String>,
    source: Option<String>,
    directory: Option<String>,
    start: bool,
    extras: Option<media::VideoExtras>,
) -> Task {
    let directory = directory.filter(|d| !d.trim().is_empty()).map(PathBuf::from);
    let extras = engine.music_default(&quality, extras.unwrap_or_default());
    engine.add_media(kind, url, quality, title, thumbnail, source, directory, start, extras)
}

#[tauri::command]
pub async fn analyze_url(url: String, confirm_id: Option<String>, file_name: Option<String>) -> Result<LinkInfo, String> {
    // FTP / FTPS / SFTP (Round G): the name from the link; the size shows once it starts (the server may want a
    // sign-in first).
    if crate::remote::is_remote(&url) {
        let file_name = file_name.filter(|n| !n.trim().is_empty()).map(|n| windm_core::ipc::clean_file_name(&n)).unwrap_or_else(|| windm_core::guess_filename(&url));
        return Ok(LinkInfo { category: engine::category_of(&file_name).to_string(), url, file_name, size: None, resumable: true });
    }
    let _ = confirm_id; // a browser download's id (the add-on): none on Android
    // A file host's folder (GoFile) or list (Pixeldrain): one file is that file; more are picked in the Site grabber.
    if let Some(files) = links::hosted_folder(&url).await {
        // A free GoFile link: WinDM's browser opens it and catches the download its page starts.
        let files = files.map_err(|e| if e == links::GOFILE_NEEDS_PREMIUM { format!("{}{url}", links::NEEDS_BROWSER) } else { e })?;
        if files.len() > 1 {
            return Err(format!("This link holds {} files. Paste it in the Grabber to pick which to download.", files.len()));
        }
        let f = files.into_iter().next().ok_or("This GoFile folder has no files")?;
        let file_name = windm_core::ipc::clean_file_name(&f.name);
        return Ok(LinkInfo { category: engine::category_of(&file_name).to_string(), url: f.url, file_name, size: f.size, resumable: true });
    }
    let resolved = links::resolve(&url).await?;
    let url = links::drive_direct(&resolved.url).unwrap_or(resolved.url);
    if links::needs_browser_sign_in(&url).await {
        return Err(format!("{}{}", links::NEEDS_BROWSER, url));
    }
    // In plain words, like the download list (owner, 2026-11-29: Add download showed "http request failed: …").
    let info = match windm_core::probe(&engine::client_with(None), &url).await {
        // The site asks for a sign-in (HTTP 401): the download asks for it when it starts (Round G).
        Err(windm_core::WindmError::BadStatus(s, _)) if s.as_u16() == 401 => windm_core::TargetInfo { total_size: None, supports_range: false, etag: None, last_modified: None, file_name: None, is_html: false },
        r => r.map_err(|e| engine::runners::plain_error(&e, std::time::Duration::ZERO).lines().next().unwrap_or_default().to_string())?,
    };
    // The browser's own file name wins over what the link alone says (owner §20).
    // A browser name without an extension ("download") is a placeholder: the server's own name is better (FEEDBACK #34).
    let file_name = file_name
        .filter(|n| !n.trim().is_empty() && (n.contains('.') || info.file_name.is_none()))
        .or(resolved.file_name)
        .or(info.file_name.clone())
        .map(|n| windm_core::ipc::clean_file_name(&n))
        .unwrap_or_else(|| windm_core::guess_filename(&url));
    Ok(LinkInfo {
        url,
        category: engine::category_of(&file_name).to_string(),
        file_name,
        size: info.total_size,
        resumable: info.supports_range,
    })
}

/// Opens a web link in the browser (a Drive file that needs the browser's sign-in, FEEDBACK #33). Only http(s).
#[tauri::command]
pub fn open_in_browser(url: String) -> Result<(), String> {
    let ok = reqwest::Url::parse(&url).is_ok_and(|u| matches!(u.scheme(), "https" | "http"));
    if !ok {
        return Err("Not a web link".into());
    }
    #[cfg(target_os = "android")]
    return if crate::android::open_url(&url) { Ok(()) } else { Err("Couldn't open the browser".into()) };
    #[cfg(not(target_os = "android"))]
    Err("Opening links works in the Android app".into())
}

/// v1.6: a wrapped link (thunder://, flashget://, qqdl://) or an arXiv paper as the link WinDM downloads.
#[tauri::command]
pub async fn resolve_link(url: String) -> Result<serde_json::Value, String> {
    let r = links::resolve(&url).await?;
    Ok(serde_json::json!({ "url": r.url, "fileName": r.file_name }))
}

/// What a copied link points to (owner §4: a website opens in Site grabber, a file in Download file).
/// Returns the server's content type ("text/html", "application/zip"…), or "" when it can't tell.
#[tauri::command]
pub async fn link_type(url: String) -> Result<String, String> {
    let client = engine::client();
    let ct = |r: &reqwest::Response| {
        r.headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.split(';').next().unwrap_or("").trim().to_ascii_lowercase())
            .unwrap_or_default()
    };
    if let Ok(r) = client.head(&url).send().await {
        if r.status().is_success() {
            return Ok(ct(&r));
        }
    }
    // Some servers refuse HEAD: ask for the first byte only; the body is never read.
    let r = client.get(&url).header(reqwest::header::RANGE, "bytes=0-0").send().await.map_err(|e| e.to_string())?;
    // An error page isn't the link's real type: let the Download file window show the error.
    Ok(if r.status().is_success() { ct(&r) } else { String::new() })
}
