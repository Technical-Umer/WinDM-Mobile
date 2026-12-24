//! Video downloads with yt-dlp (https://github.com/yt-dlp/yt-dlp), for
//! YouTube, X, Instagram and the other sites yt-dlp supports. WinDM is
//! standalone (owner's rule): no accounts and no logins.
//! yt-dlp runs as a child process; pausing kills it and resuming runs it
//! again (it continues its .part files).

use crate::lock::Lock;
use std::path::{Path, PathBuf};

use serde::Serialize;

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Quality {
    pub id: String,
    pub label: String,
    pub size: Option<u64>,
    /// What the quality picker shows next to the label, e.g. "MP4 · 60 fps" (Figma §3).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// The files that get downloaded and joined (FEEDBACK #16), e.g. video "1080p MP4 (H.264)" + audio "M4A 128 kbps".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parts: Option<Parts>,
    /// The size is the site's estimate (shown as "about").
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub approx: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Parts {
    pub video: String,
    pub video_size: Option<u64>,
    pub audio: Option<String>,
    pub audio_size: Option<u64>,
}

/// A format with a picture. X's plain MP4 files have no codec info at all (vcodec / acodec empty) but a height.
fn has_video(f: &serde_json::Value) -> bool {
    (f["vcodec"].is_string() && f["vcodec"] != "none") || (f["vcodec"].is_null() && f["height"].as_u64().is_some())
}

/// A format with picture and sound in one file (or X's codec-less MP4 files, which are complete files).
fn has_both(f: &serde_json::Value) -> bool {
    (f["acodec"].is_string() && f["acodec"] != "none") || (f["acodec"].is_null() && f["vcodec"].is_null() && f["height"].as_u64().is_some())
}

/// FEEDBACK #26: plain files whose size the site only estimates (X guesses from the bitrate in the link, often 10-20x
/// too big) get their real size from the server (HEAD, in parallel, a few seconds at most).
async fn exact_sizes(formats: &mut [serde_json::Value]) {
    let jobs: Vec<(usize, String, serde_json::Value)> = formats
        .iter()
        .enumerate()
        .filter(|(_, f)| f["filesize"].is_null() && matches!(f["protocol"].as_str(), Some("https" | "http")) && f["url"].is_string())
        .take(16)
        .map(|(i, f)| (i, f["url"].as_str().unwrap_or_default().to_string(), f["http_headers"].clone()))
        .collect();
    let mut heads = tokio::task::JoinSet::new();
    for (i, url, headers) in jobs {
        heads.spawn(async move {
            let client = crate::engine::client_with_headers(&headers);
            let r = tokio::time::timeout(std::time::Duration::from_secs(4), client.head(&url).send()).await;
            let mut len = r.ok().and_then(|r| r.ok()).filter(|r| r.status().is_success()).and_then(|r| r.content_length()).filter(|n| *n > 0);
            // Some video servers refuse HEAD or leave out the size; then ask for the first byte and read the total from
            // Content-Range ("bytes 0-0/<total>"), instead of keeping the site's estimate (launch review #127).
            if len.is_none() {
                let r = tokio::time::timeout(std::time::Duration::from_secs(4), client.get(&url).header(reqwest::header::RANGE, "bytes=0-0").send()).await;
                len = r.ok().and_then(|r| r.ok()).and_then(|r| total_from_content_range(r.headers().get(reqwest::header::CONTENT_RANGE)?.to_str().ok()?));
            }
            (i, len)
        });
    }
    while let Some(Ok((i, len))) = heads.join_next().await {
        if let Some(n) = len {
            formats[i]["filesize"] = n.into();
        }
    }
}

/// The total size in a `Content-Range: bytes 0-0/12345` answer (not `*`).
fn total_from_content_range(v: &str) -> Option<u64> {
    v.rsplit('/').next()?.trim().parse().ok().filter(|n| *n > 0)
}

fn q(id: impl Into<String>, label: impl Into<String>, size: Option<u64>) -> Quality {
    Quality { id: id.into(), label: label.into(), size, note: None, parts: None, approx: false }
}

/// The video and audio stream yt-dlp picks for `height` (WinDM asks for MP4 first: `-S ext`), as the picker shows them.
fn parts_for(formats: &[serde_json::Value], height: u64) -> Option<(String, Parts, bool)> {
    let size = |f: &serde_json::Value| f["filesize"].as_u64().or_else(|| f["filesize_approx"].as_u64());
    let exact = |f: &serde_json::Value| f["filesize"].as_u64().is_some();
    let v = formats
        .iter()
        .filter(|f| has_video(f) && f["height"].as_u64() == Some(height))
        .max_by_key(|f| (f["protocol"] == "https", f["ext"] == "mp4", f["fps"].as_f64().unwrap_or(0.0) as u64, size(f).unwrap_or(0)))?;
    let ext = v["ext"].as_str().unwrap_or("mp4").to_uppercase();
    let codec = v["vcodec"].as_str().unwrap_or("");
    let codec = if codec.starts_with("avc") { "H.264" } else if codec.starts_with("vp9") || codec.starts_with("vp09") { "VP9" } else if codec.starts_with("av01") { "AV1" } else { "" };
    let fps = v["fps"].as_f64().filter(|f| *f >= 1.0).map(|f| format!(" · {} fps", f.round())).unwrap_or_default();
    let joined = has_both(v);
    let audio = if joined {
        None
    } else {
        formats
            .iter()
            .filter(|f| f["vcodec"] == "none" && f["acodec"] != "none" && f["acodec"].is_string())
            .max_by_key(|f| (f["ext"] == "m4a", f["abr"].as_f64().unwrap_or(0.0) as u64))
    };
    let parts = Parts {
        video: if codec.is_empty() { format!("{height}p {ext}") } else { format!("{height}p {ext} ({codec})") },
        video_size: size(v),
        audio: audio.map(|a| {
            let kind = if a["ext"] == "m4a" { "M4A".to_string() } else if a["acodec"].as_str().is_some_and(|c| c.starts_with("opus")) { "Opus".to_string() } else { a["ext"].as_str().unwrap_or("audio").to_uppercase() };
            a["abr"].as_f64().map(|k| format!("{kind} {} kbps", k.round())).unwrap_or(kind)
        }),
        audio_size: audio.and_then(size),
    };
    let approx = !exact(v) || audio.is_some_and(|a| !exact(a));
    Some((format!("{ext}{fps}"), parts, approx))
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VideoInfo {
    pub title: String,
    pub thumbnail: Option<String>,
    pub duration: Option<f64>,
    pub uploader: Option<String>,
    pub site: Option<String>,
    pub qualities: Vec<Quality>,
    /// Audio choices: "audio" (best) and each audio stream the site offers
    /// ("audio:<format id>", e.g. "M4A · 129 kbps").
    pub audios: Vec<Quality>,
    /// Subtitle languages the video has (not automatic captions).
    pub subtitles: Vec<String>,
}

/// Extra video choices from the Download video window.
#[derive(Debug, Clone, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoExtras {
    /// Part of the video, "1:00-2:30" (yt-dlp --download-sections).
    pub clip: Option<String>,
    /// Subtitle language to embed ("en", "ur"…).
    pub subs: Option<String>,
    /// mp4 / mkv / webm for video, mp3 / m4a / opus for audio.
    pub format: Option<String>,
    /// Stream files the browser was already playing (Instagram: video track,
    /// sound track). Downloaded and joined with FFmpeg instead of yt-dlp.
    #[serde(default)]
    pub streams: Option<Vec<String>>,
    /// Their total size in bytes, when the browser saw it.
    #[serde(default)]
    pub size: Option<u64>,
    /// Place in a playlist: the file name starts with "01 - " (MUSIC_PLAN: numbered in playlist order).
    #[serde(default)]
    pub number: Option<u32>,
    /// A Spotify song: named "Artist - Title" and tagged with Spotify's details when done.
    #[serde(default)]
    pub song: Option<SongTags>,
    /// The file's name without extension, as WinDM chose it (see `video_base`); set when File already exists was
    /// answered ("name (1)" for Rename) or on the first run.
    #[serde(default)]
    pub name: Option<String>,
    /// File already exists → Overwrite the old file: with `name`, the download takes "name (1)" and replaces the old
    /// file when it's done (`Task::replaces`).
    #[serde(default)]
    pub overwrite: bool,
}

/// Windows-safe file name part: characters Windows can't use become spaces, at most 150 characters (the way WinDM's
/// own direct video download always named files).
pub fn clean_stem(s: &str) -> String {
    let clean: String = s.chars().map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { ' ' } else { c }).collect::<String>().trim().chars().take(150).collect();
    clean.trim().to_string()
}

/// "Title [id]", yt-dlp's video name; only the title for a video caught in WinDM's browser, whose id is just a code
/// made from the page's address (owner, 2026-12-25: "[a1de37588d3b8da7]" in a Facebook video's name).
pub fn titled(info: &serde_json::Value) -> String {
    let title = info["title"].as_str().unwrap_or("video");
    match info["id"].as_str().filter(|id| !id.is_empty() && info["extractor_key"] != "Browser") {
        Some(id) => format!("{title} [{id}]"),
        None => title.to_string(),
    }
}

/// The name (no extension) of a video or song (owner, 2026-11-28: one name, so File already exists can be asked first): "07 - Title [id]" or "Artist - Title" for a Spotify song.
pub fn video_base(info: Option<&serde_json::Value>, number: Option<u32>, song: Option<&SongTags>) -> Option<String> {
    let raw = match song {
        Some(s) => format!("{} - {}", s.artists, s.title),
        None => {
            let info = info?;
            titled(info)
        }
    };
    let base = clean_stem(&format!("{}{raw}", number_prefix(number)));
    Some(if base.is_empty() { "video".into() } else { base })
}

/// The extension the finished file gets: the container for a video, the audio format for "audio only".
/// None for "Keep as is" (the site's own audio type, not known beforehand).
pub fn video_ext(quality: &str, format: Option<&str>) -> Option<&'static str> {
    if quality.starts_with("audio") {
        match format.unwrap_or("") {
            "original" => None,
            "m4a" => Some("m4a"),
            "opus" => Some("opus"),
            _ => Some("mp3"),
        }
    } else {
        Some(match format.unwrap_or("") {
            "mkv" => "mkv",
            "webm" => "webm",
            _ => "mp4",
        })
    }
}

/// `base`, or "base (1)", "base (2)"… when that name is already in `dir`.
pub fn free_stem(dir: &Path, base: &str, ext: &str) -> String {
    let mut name = base.to_string();
    let mut n = 1;
    while dir.join(format!("{name}.{ext}")).exists() {
        name = format!("{base} ({n})");
        n += 1;
    }
    name
}

/// The video's details for naming it: the lookup the window already made, else yt-dlp `-J` (kept in `cache`).
pub async fn lookup(url: &str, cache: &Path) -> Option<serde_json::Value> {
    info_json(url, cache, None).await.ok()
}

/// Spotify's details for a song downloaded from YouTube Music (phase 4).
#[derive(Debug, Clone, Default, serde::Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SongTags {
    /// Spotify's song id (album and track number are read from its page when missing).
    pub id: String,
    pub title: String,
    pub artists: String,
    #[serde(default)]
    pub album: Option<String>,
    #[serde(default)]
    pub track: Option<u32>,
    #[serde(default)]
    pub cover: Option<String>,
}

/// "07 - " for the 7th video of a playlist, "" otherwise.
pub fn number_prefix(n: Option<u32>) -> String {
    n.map(|n| format!("{n:02} - ")).unwrap_or_default()
}

/// Start of the error for YouTube's "Sign in to confirm you're not a bot".
pub const BOT_CHECK: &str = "[bot-check] ";

/// Only `http(s)` links reach yt-dlp, FFmpeg and Edge (launch review M1): a value starting with `-` would
/// otherwise be read as an option, and `file:` / `concat:` links would make FFmpeg read local files.
pub fn web_url(s: &str) -> Result<&str, String> {
    match url::Url::parse(s.trim()) {
        Ok(u) if matches!(u.scheme(), "http" | "https") && u.host_str().is_some() => Ok(s.trim()),
        _ => Err("This isn't a web link (only http:// and https:// links work here)".into()),
    }
}

/// YouTube's refusal (its `playabilityStatus` reason) in WinDM's words. The bot check gets `BOT_CHECK` in front.
fn explain(err: &str) -> String {
    let lower = err.to_lowercase();
    if lower.contains("drm") {
        // Never DRM (owner): say it plainly.
        "This video is protected (DRM), so it can't be saved.".into()
    } else if lower.contains("not a bot") || lower.contains("sign in to confirm you") && lower.contains("bot") {
        format!("{BOT_CHECK}YouTube wants to check this network before it allows downloads.")
    } else if lower.contains("sign in to confirm your age") || lower.contains("age-restricted") || lower.contains("login required") || lower.contains("private video") || lower.contains("video is private") {
        // WinDM never signs in (owner's rule).
        "YouTube only shows this video to people who are signed in (age-restricted or private), so WinDM can't download it.".into()
    } else if lower.contains("available in your country") || lower.contains("ip address is blocked") || lower.contains("geo restrict") {
        "YouTube doesn't allow this video from your internet connection right now. Try again later or on another network.".into()
    } else {
        err.replace("ERROR: ", "").trim().to_string()
    }
}

/// The browser's cookies for one link (Netscape text from the extension) in a private file that's deleted when this
/// value is dropped. Owner's rule (2026-11-23): a download the browser hands over may take that site's cookies along.
pub struct CookieFile(PathBuf);

impl CookieFile {
    pub fn new(text: &str, url: &str) -> Option<Self> {
        let host = crate::engine::host_of(url)?.to_ascii_lowercase();
        let dir = crate::engine::cache_dir().join("WinDM-yt");
        std::fs::create_dir_all(&dir).ok()?;
        let path = dir.join(format!("{}.txt", uuid::Uuid::new_v4()));
        // Only the lines the browser would send to this link's site are kept, whatever was sent (a youtube.com video
        // keeps youtube.com's, as before; a caught stream its own server's; any other page its own site's).
        let mut out = String::from("# Netscape HTTP Cookie File\n");
        for line in text.lines().filter(|l| !l.starts_with('#') && !l.trim().is_empty()) {
            let domain = line.split('\t').next().unwrap_or("").trim_start_matches('.').to_ascii_lowercase();
            if !domain.is_empty() && (host == domain || host.ends_with(&format!(".{domain}"))) {
                out.push_str(line);
                out.push('\n');
            }
        }
        std::fs::write(&path, out).ok()?;
        Some(Self(path))
    }
    pub fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for CookieFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// Answers kept for 30 minutes per link (owner, 2026-11-24, FEEDBACK #1). Only the list of
/// qualities is kept, never a stream address, so an old entry can't point at an expired link.
pub struct TtlCache<V> {
    map: std::collections::HashMap<String, (std::time::Instant, V)>,
}

impl<V> Default for TtlCache<V> {
    fn default() -> Self {
        Self { map: Default::default() }
    }
}

impl<V: Clone> TtlCache<V> {
    const KEEP: std::time::Duration = std::time::Duration::from_secs(30 * 60);

    pub fn get(&mut self, key: &str, now: std::time::Instant) -> Option<V> {
        self.map.retain(|_, (at, _)| now.duration_since(*at) < Self::KEEP);
        self.map.get(key).map(|(_, v)| v.clone())
    }

    pub fn put(&mut self, key: String, value: V, now: std::time::Instant) {
        self.map.insert(key, (now, value));
    }

    pub fn forget(&mut self, key: &str) {
        self.map.remove(key);
    }
}

static FORMATS: std::sync::LazyLock<std::sync::Mutex<TtlCache<VideoInfo>>> = std::sync::LazyLock::new(Default::default);
/// yt-dlp's whole answer per link, kept as long as `FORMATS`: Start / Resume reuse it instead of looking the video
/// up again (FEEDBACK #17).
static RAW: std::sync::LazyLock<std::sync::Mutex<TtlCache<std::sync::Arc<Vec<u8>>>>> = std::sync::LazyLock::new(Default::default);

/// Keeps a lookup made elsewhere (a video caught in WinDM's browser, `sites::caught_doc`) as `url`'s, so its download
/// uses it instead of asking the site.
#[cfg_attr(not(target_os = "android"), allow(dead_code))] // the browser catcher (android.rs)
pub fn remember_lookup(url: &str, raw: Vec<u8>) {
    RAW.locked().put(url.to_string(), std::sync::Arc::new(raw), std::time::Instant::now());
}

/// Forgets the lookup the window made for `url`, so the next `info_json` asks YouTube again (after a refused stream:
/// the retry reused the window's refused links, device test 2026-12-10).
pub fn forget_lookup(url: &str) {
    RAW.locked().forget(url);
    FORMATS.locked().forget(url);
}

/// Writes the remembered lookup of `url` to `info_cache` when that file is missing, so the download needn't read the
/// page again (yt-dlp `--load-info-json`, or WinDM's own stream download).
pub fn prime_info_cache(url: &str, info_cache: &Path) {
    if info_cache.exists() {
        return;
    }
    if let Some(raw) = RAW.locked().get(url, std::time::Instant::now()) {
        if let Some(dir) = info_cache.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(info_cache, &*raw);
    }
}

/// The lookup for a download: the cache file when it is fresh (stream links last ~6 h), else yt-dlp `-J` (saved).
pub async fn info_json(url: &str, info_cache: &Path, cookies: Option<&Path>) -> Result<serde_json::Value, String> {
    prime_info_cache(url, info_cache);
    let fresh = info_cache.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|a| a.as_secs() < 4 * 3600);
    if fresh {
        if let Some(v) = std::fs::read(info_cache).ok().and_then(|b| serde_json::from_slice(&b).ok()) {
            return Ok(v);
        }
    }
    let stdout = ytdlp_json(url, cookies).await?;
    if let Some(dir) = info_cache.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(info_cache, &stdout);
    serde_json::from_slice(&stdout).map_err(|e| e.to_string())
}

/// yt-dlp's lookup (`-J`) of a page. A page yt-dlp reads only as a web page (its generic reader, one "html" format)
/// under a language folder (`/en/`, `/de-de/`) is read once more without that folder: sites send visitors to their
/// own language's address, which yt-dlp's reader for the site doesn't know (add-on test 2026-12-02: Bilibili's
/// `/en/video/…` gave the web page itself as "Best quality", and the download failed with "extension html").
async fn ytdlp_json(url: &str, cookies: Option<&Path>) -> Result<Vec<u8>, String> {
    let _ = cookies;
    // Dailymotion, Vimeo, Streamable, Pinterest, Reddit, X (sites.rs); YouTube below.
    if let Some(doc) = crate::sites::video_doc(url).await {
        return serde_json::to_vec(&doc?).map_err(|e| e.to_string());
    }
    youtube_innertube_json(url).await
}

/// YouTube's player answer (InnerTube `/player`) as the yt-dlp-style JSON the rest of WinDM reads: its plain
/// (progressive) files and its separate video and sound streams, with their codecs and sizes. Pure, so it is tested
/// on every platform.
fn innertube_doc(v: &serde_json::Value, video_id: &str, ua: &str) -> Result<serde_json::Value, String> {
    if v["playabilityStatus"]["status"].as_str() != Some("OK") {
        let reason = v["playabilityStatus"]["reason"].as_str().unwrap_or("Video unavailable");
        return Err(explain(reason));
    }

    let mut formats = Vec::new();
    let push_fmt = |f: &serde_json::Value, progressive: bool, out: &mut Vec<serde_json::Value>| {
        let Some(stream_url) = f["url"].as_str() else { return };
        let mime = f["mimeType"].as_str().unwrap_or("");
        let is_audio = mime.starts_with("audio/");
        let is_video = mime.starts_with("video/");
        if !is_audio && !is_video {
            return;
        }
        let ext = if is_audio {
            if mime.contains("mp4") { "m4a" } else { "webm" }
        } else if mime.contains("webm") {
            "webm"
        } else {
            "mp4"
        };
        let codecs = mime.split("codecs=\"").nth(1).and_then(|s| s.split('"').next()).unwrap_or("");
        let (vcodec, acodec) = if is_audio {
            ("none".to_string(), if codecs.is_empty() { ext.to_string() } else { codecs.to_string() })
        } else if progressive {
            let mut parts = codecs.split(',').map(str::trim);
            let vc = parts.next().filter(|s| !s.is_empty()).unwrap_or("avc1").to_string();
            let ac = parts.next().filter(|s| !s.is_empty()).unwrap_or("mp4a").to_string();
            (vc, ac)
        } else {
            let vc = codecs.split(',').next().map(str::trim).filter(|s| !s.is_empty()).unwrap_or("avc1").to_string();
            (vc, "none".to_string())
        };
        let size = f["contentLength"].as_str().and_then(|s| s.parse::<u64>().ok());
        let mut obj = serde_json::json!({
            "format_id": f["itag"].as_u64().map(|n| n.to_string()).unwrap_or_else(|| "0".into()),
            "url": stream_url,
            "protocol": "https",
            "ext": ext,
            "vcodec": vcodec,
            "acodec": acodec,
            "width": f["width"],
            "height": f["height"],
            "fps": f["fps"],
            "http_headers": { "User-Agent": ua },
        });
        if let Some(sz) = size {
            obj["filesize"] = sz.into();
        }
        if let Some(br) = f["bitrate"].as_f64() {
            obj["abr"] = (br / 1000.0).into();
        }
        out.push(obj);
    };

    if let Some(arr) = v["streamingData"]["formats"].as_array() {
        for f in arr {
            push_fmt(f, true, &mut formats);
        }
    }
    if let Some(arr) = v["streamingData"]["adaptiveFormats"].as_array() {
        for f in arr {
            push_fmt(f, false, &mut formats);
        }
    }
    if formats.is_empty() {
        return Err("No downloadable streams found for this video".into());
    }

    let vd = &v["videoDetails"];
    let thumb = vd["thumbnail"]["thumbnails"].as_array().and_then(|a| a.last()).and_then(|t| t["url"].as_str());
    Ok(serde_json::json!({
        "id": vd["videoId"].as_str().unwrap_or(video_id),
        "title": vd["title"].as_str().unwrap_or("YouTube Video"),
        "uploader": vd["author"].as_str(),
        "duration": vd["lengthSeconds"].as_str().and_then(|s| s.parse::<f64>().ok()),
        "thumbnail": thumb,
        "extractor_key": "Youtube",
        "formats": formats,
    }))
}

/// Extracts the YouTube video ID from `youtube.com/watch?v=`, `youtu.be/`, `youtube.com/shorts/`, or `m.youtube.com/watch?v=`.
pub fn youtube_video_id(url: &str) -> Option<String> {
    let u = url::Url::parse(url).ok()?;
    let host = u.host_str()?.to_ascii_lowercase();
    let segs: Vec<&str> = u.path_segments().map(|s| s.filter(|p| !p.is_empty()).collect()).unwrap_or_default();
    let id = if host == "youtu.be" || host.ends_with(".youtu.be") {
        segs.first().copied()
    } else if host == "youtube.com" || host.ends_with(".youtube.com") {
        if segs.first().is_some_and(|s| *s == "shorts" || *s == "embed" || *s == "live") {
            segs.get(1).copied()
        } else {
            return u.query_pairs().find(|(k, _)| k == "v").map(|(_, v)| v.into_owned()).filter(|v| !v.is_empty());
        }
    } else {
        None
    }?;
    (!id.is_empty()).then(|| id.to_string())
}

/// The YouTube apps WinDM asks for a video's streams, in order, with the versions yt-dlp uses (2026-12-10).
/// VISIONOS (YouTube on Apple Vision Pro) first: it is yt-dlp's only client without JavaScript, and its stream links
/// need no "PO token". The Android, iOS and Quest apps' links need one now: without it YouTube refuses them at once
/// for normal videos (device tests 2026-12-10: ANDROID and ANDROID_VR streams 403'd, Shorts through ANDROID still
/// downloaded). VISIONOS can't read "made for kids" videos, so the others stay as fallbacks.
/// (name, X-YouTube-Client-Name, version, User-Agent; the rest of the context is in `yt_context`)
const YT_CLIENTS: [(&str, &str, &str, &str); 4] = [
    ("VISIONOS", "101", "1.02", "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15"),
    ("ANDROID_VR", "28", "1.65.10", "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip"),
    ("ANDROID", "3", "21.26.364", "com.google.android.youtube/21.26.364 (Linux; U; Android 11) gzip"),
    ("IOS", "5", "21.26.4", "com.google.ios.youtube/21.26.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)"),
];

/// The first YouTube app to ask (an index into YT_CLIENTS): moves on when YouTube refuses an app's stream
/// (`youtube_stream_refused`), so the next lookup asks another app. For as long as WinDM runs.
static YT_FIRST: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// YouTube refused (403) a stream from the app named in the format's `innertube_client`: the next lookup starts with
/// the app after it, even when an app before it was passed over (device test 2026-12-10: the Quest app was
/// bot-checked, the Android app's stream refused, and the retry asked the Android app again). True when the format
/// came from YouTube (worth one more try with a fresh lookup).
pub fn youtube_stream_refused(format: &serde_json::Value) -> bool {
    let Some(name) = format["innertube_client"].as_str() else { return false };
    if let Some(i) = YT_CLIENTS.iter().position(|c| c.0 == name) {
        YT_FIRST.store((i + 1) % YT_CLIENTS.len(), std::sync::atomic::Ordering::Relaxed);
    }
    true
}

/// YouTube's visitor ID (`VISITOR_DATA`), sent with every lookup like YouTube's own apps and yt-dlp do: without one
/// the Quest app got "Sign in to confirm you're not a bot" (device test 2026-12-10). Kept for as long as WinDM runs.
static YT_VISITOR: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

/// The visitor ID in a YouTube page (`"VISITOR_DATA":"…"` in its ytcfg).
fn visitor_in_page(html: &str) -> Option<String> {
    let rest = html.split("\"VISITOR_DATA\":\"").nth(1)?;
    let id = rest.split('"').next()?;
    (!id.is_empty() && id.len() < 200 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b"%-_=".contains(&b))).then(|| id.to_string())
}

/// The visitor ID: the one already known, else read from the video's page (what a browser gets on its first visit).
async fn yt_visitor(client: &reqwest::Client, video_id: &str) -> Option<String> {
    if let Some(v) = YT_VISITOR.lock().ok()?.clone() {
        return Some(v);
    }
    let page = client
        .get(format!("https://www.youtube.com/watch?v={video_id}&bpctr=9999999999&has_verified=1"))
        .header(reqwest::header::USER_AGENT, "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")
        .header(reqwest::header::ACCEPT_LANGUAGE, "en-US,en;q=0.9")
        .send()
        .await
        .ok()?
        .text()
        .await
        .ok()?;
    let v = visitor_in_page(&page)?;
    *YT_VISITOR.lock().ok()? = Some(v.clone());
    Some(v)
}

/// The context YouTube's `/player` wants from each app (with its User-Agent, as yt-dlp sends it).
fn yt_context(name: &str, version: &str, ua: &str, visitor: Option<&str>) -> serde_json::Value {
    let mut c = serde_json::json!({ "clientName": name, "clientVersion": version, "userAgent": ua, "hl": "en", "gl": "US" });
    if let Some(v) = visitor {
        c["visitorData"] = v.into();
    }
    match name {
        "VISIONOS" => {
            c["deviceMake"] = "Apple".into();
            c["deviceModel"] = "RealityDevice17,1".into();
            c["osName"] = "visionOS".into();
            c["osVersion"] = "26.5.23O471".into();
        }
        "ANDROID_VR" => {
            c["deviceMake"] = "Oculus".into();
            c["deviceModel"] = "Quest 3".into();
            c["androidSdkVersion"] = 32.into();
            c["osName"] = "Android".into();
            c["osVersion"] = "12L".into();
        }
        "ANDROID" => {
            c["androidSdkVersion"] = 30.into();
            c["osName"] = "Android".into();
            c["osVersion"] = "11".into();
        }
        "IOS" => {
            c["deviceMake"] = "Apple".into();
            c["deviceModel"] = "iPhone16,2".into();
            c["osName"] = "iPhone".into();
            c["osVersion"] = "18.3.2.22D82".into();
        }
        _ => {}
    }
    c
}

/// Pure-Rust YouTube InnerTube `/youtubei/v1/player` extractor for Android: plain MP4 files and separate video and
/// sound streams, no `yt-dlp`/`ffmpeg`. Each format says which app's link it is (`innertube_client`).
async fn youtube_innertube_json(url: &str) -> Result<Vec<u8>, String> {
    let video_id = youtube_video_id(url).ok_or_else(|| "Only direct links and YouTube videos are supported on Android".to_string())?;
    let client = crate::engine::client();
    let first = YT_FIRST.load(std::sync::atomic::Ordering::Relaxed) % YT_CLIENTS.len();
    let clients = (0..YT_CLIENTS.len()).map(|k| YT_CLIENTS[(first + k) % YT_CLIENTS.len()]);

    // Why each app was passed over, for the log (device test 2026-12-10: which app gave the streams that 403'd).
    let mut skipped: Vec<String> = Vec::new();
    let mut last_err = "Couldn't read this YouTube video".to_string();
    let mut visitor = yt_visitor(&client, &video_id).await;
    for (name, client_id, ver, ua) in clients {
        let ask = |visitor: Option<String>| {
            let client = client.clone();
            let body = serde_json::json!({
                "videoId": video_id,
                "context": { "client": yt_context(name, ver, ua, visitor.as_deref()) },
                "contentCheckOk": true,
                "racyCheckOk": true
            });
            async move {
                let mut req = client
                    .post("https://www.youtube.com/youtubei/v1/player?prettyPrint=false")
                    .header(reqwest::header::USER_AGENT, ua)
                    .header(reqwest::header::CONTENT_TYPE, "application/json")
                    .header("X-YouTube-Client-Name", client_id)
                    .header("X-YouTube-Client-Version", ver);
                if let Some(v) = &visitor {
                    req = req.header("X-Goog-Visitor-Id", v.as_str());
                }
                let resp = req.body(body.to_string()).send().await.map_err(|e| e.to_string())?;
                if !resp.status().is_success() {
                    return Err(format!("YouTube returned HTTP {}", resp.status()));
                }
                let bytes = resp.bytes().await.map_err(|_| "Failed reading response from YouTube".to_string())?;
                serde_json::from_slice::<serde_json::Value>(&bytes).map_err(|_| "Invalid response from YouTube".to_string())
            }
        };
        let mut answer = ask(visitor.clone()).await;
        // A bot check: YouTube's answer carries a visitor ID; ask this app once more with it (when it's new).
        if let Ok(v) = &answer {
            let given = v["responseContext"]["visitorData"].as_str().filter(|g| !g.is_empty()).map(str::to_string);
            let bot_checked = innertube_doc(v, &video_id, ua).err().is_some_and(|e| e.starts_with(BOT_CHECK));
            if let Some(g) = given.filter(|g| visitor.as_deref() != Some(g.as_str())) {
                if let Ok(mut known) = YT_VISITOR.lock() {
                    known.get_or_insert_with(|| g.clone());
                }
                if bot_checked {
                    visitor = Some(g);
                    answer = ask(visitor.clone()).await;
                } else if visitor.is_none() {
                    visitor = Some(g);
                }
            }
        }
        match answer.and_then(|v| innertube_doc(&v, &video_id, ua)) {
            Ok(mut doc) => {
                if let Some(formats) = doc["formats"].as_array_mut() {
                    for f in formats {
                        f["innertube_client"] = name.into();
                    }
                }
                // Said in Activity when the download starts (runners.rs run_video_direct).
                doc["innertube_skipped"] = skipped.join("; ").into();
                return serde_json::to_vec(&doc).map_err(|e| e.to_string());
            }
            Err(e) => {
                skipped.push(format!("{name}: {}", e.lines().next().unwrap_or(&e)));
                last_err = e;
            }
        }
    }
    crate::logfile::line("Video", "youtube.com", &format!("{video_id}: no YouTube app gave streams ({})", skipped.join("; ")));
    Err(last_err)
}

/// The video and audio stream WinDM downloads itself for `quality` ("best" or a height): the ones yt-dlp would pick
/// (`bv*[height<=h]+ba`, MP4 / M4A first). Plain https files first; when a video has none, its HLS streams (Round M1,
/// `is_hls`), then its DASH streams (Round M2, `is_dash`). None otherwise (live, DRM).
pub fn pick_streams(formats: &[serde_json::Value], quality: &str) -> Option<(serde_json::Value, Option<serde_json::Value>)> {
    if quality.starts_with("audio") {
        let want_id = quality.strip_prefix("audio:");
        let audio = formats
            .iter()
            .filter(|f| matches!(f["protocol"].as_str(), Some("https" | "http")) && f["url"].is_string() && f["vcodec"] == "none" && f["acodec"] != "none")
            .filter(|f| want_id.is_none_or(|id| f["format_id"].as_str() == Some(id)))
            .max_by_key(|f| (f["ext"] == "m4a", f["abr"].as_f64().unwrap_or(0.0) as u64))?;
        return Some((audio.clone(), None));
    }
    let plain = |f: &serde_json::Value| matches!(f["protocol"].as_str(), Some("https" | "http")) && f["url"].is_string();
    pick_with(formats, quality, &plain)
        .or_else(|| pick_with(formats, quality, &|f| plain(f) || (is_hls(f) && f["url"].is_string())))
        .or_else(|| pick_with(formats, quality, &|f| plain(f) || is_dash(f)))
        .or_else(|| single_stream(formats))
}

/// A stream the add-on caught that has only one quality (an HLS piece list without a list of qualities): yt-dlp
/// knows nothing about its picture or sound, so `pick_with` can't tell it's a video. It's the whole video, picture and
/// sound together (Round M3).
fn single_stream(formats: &[serde_json::Value]) -> Option<(serde_json::Value, Option<serde_json::Value>)> {
    let [f] = formats else { return None };
    let unknown = |k: &str| f[k].is_null();
    (is_hls(f) && f["url"].is_string() && unknown("vcodec") && unknown("acodec") && unknown("height")).then(|| (f.clone(), None))
}

/// The site's cookies the browser handed over for this download (cookie rule, 2026-11-23), as yt-dlp keeps
/// them in a format's `cookies` ("name=value; Domain=…; Path=/;name2=value2; …"): one Set-Cookie line per cookie,
/// with its own attributes, for a cookie jar (`engine::client_for_format`). Round M3.
pub fn split_cookies(text: &str) -> Vec<String> {
    const ATTRS: [&str; 9] = ["domain", "path", "expires", "max-age", "secure", "httponly", "samesite", "comment", "version"];
    let mut out: Vec<String> = Vec::new();
    for part in text.split(';').map(str::trim).filter(|p| !p.is_empty() && !p.chars().any(char::is_control)) {
        let key = part.split_once('=').map_or(part, |(k, _)| k).trim().to_ascii_lowercase();
        match (ATTRS.contains(&key.as_str()), out.last_mut()) {
            (true, Some(c)) => {
                c.push_str("; ");
                c.push_str(part);
            }
            (true, None) => {}
            (false, _) if part.contains('=') => {
                let (k, v) = part.split_once('=').unwrap_or((part, ""));
                out.push(format!("{}={}", k.trim(), v.trim().trim_matches('"')));
            }
            (false, _) => {}
        }
    }
    out
}

/// A DASH stream (yt-dlp's `http_dash_segments`) with its playlist (`manifest_url`), WinDM downloads it itself
/// (Round M2): not live (`…_generator`), not DRM, nothing only yt-dlp's site code knows.
pub fn is_dash(f: &serde_json::Value) -> bool {
    let extras = ["hls_aes", "extra_param_to_segment_url"].iter().any(|k| !f[*k].is_null()) || f["has_drm"].as_bool() == Some(true);
    f["protocol"].as_str() == Some("http_dash_segments") && f["manifest_url"].is_string() && !extras
}

/// Which DASH track a yt-dlp format is: its id (yt-dlp names formats after it), kind, height and bitrate.
pub fn dash_want(f: &serde_json::Value) -> windm_core::dash::Want {
    windm_core::dash::Want {
        id: f["format_id"].as_str().map(String::from),
        audio: !has_video(f),
        height: f["height"].as_u64(),
        bandwidth: f["tbr"].as_f64().map(|k| (k * 1000.0) as u64),
    }
}

/// An HLS stream (yt-dlp's `m3u8` / `m3u8_native`): its `url` is the stream's piece list. Not one whose pieces need
/// something only yt-dlp's site code knows (a key from the site, extra link parameters, its own piece list, DRM).
pub fn is_hls(f: &serde_json::Value) -> bool {
    let extras = ["hls_aes", "extra_param_to_segment_url", "fragments"].iter().any(|k| !f[*k].is_null()) || f["has_drm"].as_bool() == Some(true);
    matches!(f["protocol"].as_str(), Some("m3u8" | "m3u8_native")) && !extras
}

fn pick_with(formats: &[serde_json::Value], quality: &str, direct: &dyn Fn(&serde_json::Value) -> bool) -> Option<(serde_json::Value, Option<serde_json::Value>)> {
    let max_h = quality.parse::<u64>().unwrap_or(u64::MAX);
    let size = |f: &serde_json::Value| f["filesize"].as_u64().or_else(|| f["filesize_approx"].as_u64()).unwrap_or(0);
    let has = |f: &serde_json::Value, k: &str| f[k].is_string() && f[k] != "none";
    // YouTube offers most heights both as plain files and as HLS pieces: only plain files count here.
    // The phone joins video and sound into an MP4 itself (Android's MediaMuxer, no re-encoding), so the best picture
    // is taken, MP4 with H.264 first: what MediaMuxer takes on every Android. (Before 2026-12-10 the one file that
    // already had sound won, which on YouTube is the 360p one.)
    let video = formats
        .iter()
        .filter(|f| direct(f) && has_video(f) && f["height"].as_u64().is_some_and(|h| h <= max_h))
        .max_by_key(|f| {
            let is_avc = f["vcodec"].as_str().is_some_and(|c| c.starts_with("avc"));
            (f["ext"] == "mp4", is_avc, f["height"].as_u64().unwrap_or(0), f["fps"].as_f64().unwrap_or(0.0) as u64, size(f))
        })?;
    if has_both(video) {
        return Some((video.clone(), None)); // one file with sound (X: one progress, exact size; FEEDBACK #27)
    }
    // HLS sound tracks often name no codec (X): "no picture" is enough there.
    let audio = formats.iter().filter(|f| direct(f) && !has(f, "vcodec") && (has(f, "acodec") || (is_hls(f) && f["vcodec"] == "none"))).max_by_key(|f| (f["ext"] == "m4a", f["abr"].as_f64().unwrap_or(0.0) as u64))?;
    Some((video.clone(), Some(audio.clone())))
}

/// `analyze_video`, answered from the 30-minute cache when it can. The extension starts a
/// lookup as soon as a video page opens, so the click usually finds the answer here.
/// Failed lookups (bot check, errors) are not kept.
pub async fn analyze_video_cached(url: &str, cookies: Option<&Path>) -> Result<VideoInfo, String> {
    if let Some(info) = FORMATS.locked().get(url, std::time::Instant::now()) {
        return Ok(info);
    }
    let info = analyze_video(url, cookies).await?;
    FORMATS.locked().put(url.to_string(), info.clone(), std::time::Instant::now());
    Ok(info)
}

/// The quality name of a w×h video, as YouTube names it: the biggest standard step the picture fills, by its short
/// side or by its long side at 16:9 (1920×1080 and 1080×1920 → 1080, 1920×800 → 1080, 480×854 → 480). Without a
/// width, the height.
pub fn quality_rung(width: Option<u64>, height: u64) -> u64 {
    let Some(w) = width.filter(|w| *w > 0) else { return height };
    let (short, long) = (w.min(height) as f64, w.max(height) as f64);
    [4320u64, 2160, 1440, 1080, 720, 480, 360, 240, 144]
        .into_iter()
        .find(|r| short >= *r as f64 * 0.95 || long >= *r as f64 * 16.0 / 9.0 * 0.95)
        .unwrap_or(short as u64)
}

pub async fn analyze_video(url: &str, cookies: Option<&Path>) -> Result<VideoInfo, String> {
    let stdout = ytdlp_json(url, cookies).await?;
    let v: serde_json::Value = serde_json::from_slice(&stdout).map_err(|e| e.to_string())?;
    RAW.locked().put(url.to_string(), std::sync::Arc::new(stdout), std::time::Instant::now());
    let mut formats = v["formats"].as_array().cloned().unwrap_or_default();
    // Never DRM (owner): a protected format can't be saved, so it isn't offered (add-on test 2026-12-02: Vimeo listed
    // qualities, then every download said "protected (DRM)"). All of them protected: say so now.
    let all = formats.len();
    formats.retain(|f| f["has_drm"].as_bool() != Some(true));
    if all > 0 && formats.is_empty() {
        return Err(explain("DRM"));
    }
    exact_sizes(&mut formats).await;
    let size = |f: &serde_json::Value| f["filesize"].as_u64().or_else(|| f["filesize_approx"].as_u64());
    let best_audio = formats
        .iter()
        .filter(|f| f["vcodec"] == "none" && f["acodec"] != "none")
        .filter_map(size)
        .max();
    let mut heights: Vec<u64> = formats.iter().filter(|f| has_video(f)).filter_map(|f| f["height"].as_u64()).collect();
    heights.sort_unstable_by(|a, b| b.cmp(a));
    heights.dedup();
    // Each height named like YouTube's own menu (owner, 2026-11-29: a vertical Short's 1080×1920 is "1080p", not
    // "1920p"), biggest first; heights that get the same name keep only the bigger one. The row's id stays the
    // height: the download picks `height<=id`.
    let mut rows: Vec<(u64, u64)> = heights
        .iter()
        .filter(|h| **h >= 144)
        .map(|h| {
            let width = formats.iter().filter(|f| f["height"].as_u64() == Some(*h) && has_video(f)).filter_map(|f| f["width"].as_u64()).max();
            (*h, quality_rung(width, *h))
        })
        .collect();
    rows.sort_by(|a, b| b.1.cmp(&a.1).then(b.0.cmp(&a.0)));
    rows.dedup_by_key(|r| r.1);
    let mut qualities = vec![q("best", "Best available", None)];
    for (h, rung) in rows.iter() {
        let video = formats.iter().filter(|f| f["height"].as_u64() == Some(*h) && has_video(f)).filter_map(size).max();
        let label = match rung {
            2160 => "2160p (4K)".to_string(),
            1440 => "1440p (2K)".to_string(),
            _ => format!("{rung}p"),
        };
        let mut row = q(h.to_string(), label, video.map(|v| v + best_audio.unwrap_or(0)));
        if let Some((note, parts, approx)) = parts_for(&formats, *h) {
            row.size = parts.video_size.map(|v| v + parts.audio_size.unwrap_or(0)).or(row.size);
            row.note = Some(note);
            row.parts = Some(parts);
            row.approx = approx;
        }
        qualities.push(row);
    }
    // No height known (a file without its size in the link): one row, the best there is.
    if qualities.len() == 1 && formats.iter().any(has_video) {
        let size = formats.iter().filter(|f| has_video(f)).filter_map(size).max();
        qualities.push(q("9999", "Best available".to_string(), size));
    }
    qualities[0].size = qualities.get(1).and_then(|q| q.size);
    // Audio only where the sound is a file of its own WinDM saves as it is (YouTube); sites whose sound is inside the
    // video (X, Dailymotion, Streamable, Pinterest) offer video only.
    let audios = if pick_streams(&formats, "audio").is_some() {
        qualities.push(q("audio", "Audio only (MP3)", best_audio));
        // Owner (FEEDBACK #30): one "Best audio" row; the MP3 / M4A / Opus choice stays in the window.
        vec![q("audio", "Best audio", best_audio)]
    } else {
        Vec::new()
    };
    Ok(VideoInfo {
        title: v["title"].as_str().unwrap_or("Video").to_string(),
        thumbnail: v["thumbnail"].as_str().map(String::from),
        duration: v["duration"].as_f64(),
        uploader: v["uploader"].as_str().or(v["channel"].as_str()).map(String::from),
        site: v["extractor_key"].as_str().map(String::from),
        qualities,
        audios,
        subtitles: {
            let mut langs: Vec<String> = v["subtitles"].as_object().map(|o| o.keys().filter(|k| *k != "live_chat").cloned().collect()).unwrap_or_default();
            langs.sort();
            langs
        },
    })
}

/// `<dir>/<title>.<ext>` with characters Windows can't use removed, " (n)" added when the name is taken.
pub fn free_name(dir: &Path, title: &str, ext: &str) -> PathBuf {
    let clean: String = title.chars().map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { ' ' } else { c }).collect::<String>().trim().chars().take(150).collect();
    let base = if clean.is_empty() { "video".to_string() } else { clean };
    let mut out = dir.join(format!("{base}.{ext}"));
    let mut n = 1;
    while out.exists() {
        out = dir.join(format!("{base} ({n}).{ext}"));
        n += 1;
    }
    out
}

#[cfg(target_os = "android")]
pub async fn android_mux_mp4(video: &Path, audio: &Path, out: &Path) -> Result<(), String> {
    let (v, a, o) = (video.to_path_buf(), audio.to_path_buf(), out.to_path_buf());
    tokio::task::spawn_blocking(move || {
        use jni::objects::{JString, JValue};
        crate::android::jvm::with_class(|env, cls| {
            let jv = env.new_string(v.to_string_lossy().as_ref())?;
            let ja = env.new_string(a.to_string_lossy().as_ref())?;
            let jo = env.new_string(o.to_string_lossy().as_ref())?;
            let res = env
                .call_static_method(
                    cls,
                    "muxMp4",
                    "(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
                    &[JValue::Object(&jv), JValue::Object(&ja), JValue::Object(&jo)],
                )?
                .l()?;
            if res.is_null() {
                return Ok(None);
            }
            let err: String = env.get_string(&JString::from(res))?.into();
            Ok(Some(err))
        })
        .and_then(|err| match err {
            None => Ok(()),
            Some(e) => Err(e),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn youtube_ids_from_every_link_form() {
        assert_eq!(youtube_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1").as_deref(), Some("dQw4w9WgXcQ"));
        assert_eq!(youtube_video_id("https://youtu.be/dQw4w9WgXcQ?si=abc").as_deref(), Some("dQw4w9WgXcQ"));
        assert_eq!(youtube_video_id("https://m.youtube.com/shorts/abcDEF12345").as_deref(), Some("abcDEF12345"));
        assert_eq!(youtube_video_id("https://www.youtube.com/embed/abcDEF12345").as_deref(), Some("abcDEF12345"));
        assert_eq!(youtube_video_id("https://www.youtube.com/live/abcDEF12345").as_deref(), Some("abcDEF12345"));
        assert_eq!(youtube_video_id("https://www.youtube.com/playlist?list=PL1"), None);
        assert_eq!(youtube_video_id("https://notyoutube.com/watch?v=x"), None);
    }

    #[test]
    fn innertube_answer_becomes_formats() {
        let v = serde_json::json!({
            "playabilityStatus": { "status": "OK" },
            "videoDetails": { "videoId": "abc", "title": "A video", "author": "Someone", "lengthSeconds": "61",
                "thumbnail": { "thumbnails": [{ "url": "https://i/small.jpg" }, { "url": "https://i/big.jpg" }] } },
            "streamingData": {
                "formats": [{ "itag": 18, "url": "https://v/18", "mimeType": "video/mp4; codecs=\"avc1.42001E, mp4a.40.2\"", "width": 640, "height": 360, "contentLength": "1000" }],
                "adaptiveFormats": [
                    { "itag": 137, "url": "https://v/137", "mimeType": "video/mp4; codecs=\"avc1.640028\"", "width": 1920, "height": 1080, "fps": 30 },
                    { "itag": 140, "url": "https://v/140", "mimeType": "audio/mp4; codecs=\"mp4a.40.2\"", "bitrate": 130000 },
                    { "itag": 999, "mimeType": "video/mp4; codecs=\"avc1\"" },
                    { "itag": 5, "url": "https://v/5", "mimeType": "text/vtt" }
                ]
            }
        });
        let doc = innertube_doc(&v, "abc", "UA").unwrap();
        assert_eq!(doc["title"], "A video");
        assert_eq!(doc["duration"], 61.0);
        assert_eq!(doc["thumbnail"], "https://i/big.jpg");
        let f = doc["formats"].as_array().unwrap();
        assert_eq!(f.len(), 3, "no URL (signature-protected) and non-media streams are left out");
        assert_eq!((f[0]["format_id"].as_str(), f[0]["vcodec"].as_str(), f[0]["acodec"].as_str()), (Some("18"), Some("avc1.42001E"), Some("mp4a.40.2")));
        assert_eq!(f[0]["filesize"], 1000);
        assert_eq!((f[1]["acodec"].as_str(), f[1]["height"].as_u64()), (Some("none"), Some(1080)));
        assert_eq!((f[2]["ext"].as_str(), f[2]["vcodec"].as_str(), f[2]["abr"].as_f64()), (Some("m4a"), Some("none"), Some(130.0)));
        assert_eq!(f[2]["http_headers"]["User-Agent"], "UA");
        // What the Android downloader then picks: the 1080p video and the m4a sound.
        let (video, audio) = pick_streams(f, "best").unwrap();
        assert_eq!(video["format_id"], "137");
        assert_eq!(audio.unwrap()["format_id"], "140");
    }

    #[test]
    fn a_refused_youtube_app_is_skipped_next_time() {
        use std::sync::atomic::Ordering;
        let first = || YT_CLIENTS[YT_FIRST.load(Ordering::Relaxed)].0;
        YT_FIRST.store(0, Ordering::Relaxed);
        // Not from YouTube: nothing to try again.
        assert!(!youtube_stream_refused(&serde_json::json!({ "url": "https://example.com/a.mp4" })));
        assert_eq!(first(), "VISIONOS");
        // Each refused app hands over to the one after it, and the last back to the first.
        assert!(youtube_stream_refused(&serde_json::json!({ "innertube_client": "VISIONOS" })));
        assert_eq!(first(), "ANDROID_VR");
        assert!(youtube_stream_refused(&serde_json::json!({ "innertube_client": "IOS" })));
        assert_eq!(first(), "VISIONOS");
        // An app passed over before the refused one doesn't bring the refused one back (device test 2026-12-10:
        // the Quest app was bot-checked, the Android app refused, and the retry asked the Android app again).
        assert!(youtube_stream_refused(&serde_json::json!({ "innertube_client": "ANDROID" })));
        assert_eq!(first(), "IOS");
        YT_FIRST.store(0, Ordering::Relaxed);
    }

    #[test]
    fn the_visitor_id_is_read_from_the_page() {
        let page = r#"<script>ytcfg.set({"INNERTUBE_API_KEY":"x","VISITOR_DATA":"CgtWSVMxMjM0NTY3OCiAgICABg%3D%3D","GL":"PK"});</script>"#;
        assert_eq!(visitor_in_page(page).as_deref(), Some("CgtWSVMxMjM0NTY3OCiAgICABg%3D%3D"));
        assert_eq!(visitor_in_page("<html>no config</html>"), None);
        assert_eq!(visitor_in_page(r#""VISITOR_DATA":"""#), None);
        assert_eq!(visitor_in_page(r#""VISITOR_DATA":"bad<script>""#), None);
    }

    #[test]
    fn each_youtube_app_sends_its_own_context() {
        let vr = yt_context("ANDROID_VR", "1.65.10", "UA", Some("CgtWSVM"));
        assert_eq!(vr["visitorData"], "CgtWSVM");
        assert!(yt_context("IOS", "1", "UA", None).get("visitorData").is_none());
        assert_eq!(vr["userAgent"], "UA");
        assert_eq!(vr["clientName"], "ANDROID_VR");
        assert_eq!(vr["deviceModel"], "Quest 3");
        assert_eq!(vr["androidSdkVersion"], 32);
        assert_eq!(yt_context("ANDROID", "21.26.364", "UA", None)["androidSdkVersion"], 30);
        assert_eq!(yt_context("IOS", "21.26.4", "UA", None)["deviceModel"], "iPhone16,2");
        assert_eq!(YT_CLIENTS[0].0, "VISIONOS", "the app whose links need no PO token goes first");
        assert_eq!(yt_context("VISIONOS", "1.02", "UA", None)["deviceModel"], "RealityDevice17,1");
    }

    #[test]
    fn innertube_refusals_say_why() {
        let v = serde_json::json!({ "playabilityStatus": { "status": "LOGIN_REQUIRED", "reason": "Sign in to confirm your age" } });
        assert!(innertube_doc(&v, "abc", "UA").is_err());
        let v = serde_json::json!({ "playabilityStatus": { "status": "OK" }, "streamingData": {} });
        assert_eq!(innertube_doc(&v, "abc", "UA").unwrap_err(), "No downloadable streams found for this video");
    }
    #[test]
    fn names_qualities_like_youtube() {
        let r = |w, h| super::quality_rung(Some(w), h);
        assert_eq!([r(1080, 1920), r(720, 1280), r(480, 854), r(360, 640), r(240, 426), r(144, 256)], [1080, 720, 480, 360, 240, 144]);
        assert_eq!([r(1920, 1080), r(1920, 800), r(1280, 720), r(854, 480), r(256, 144)], [1080, 1080, 720, 480, 144]);
        assert_eq!([r(1080, 1350), r(720, 900), r(608, 1080), r(3840, 2160)], [1080, 720, 480, 2160]);
        assert_eq!(super::quality_rung(None, 720), 720);
    }

    #[test]
    fn names_a_video_the_same_way_for_both_downloads() {
        let info = serde_json::json!({ "title": "How to cook: pasta?", "id": "abc123" });
        assert_eq!(super::video_base(Some(&info), None, None).as_deref(), Some("How to cook  pasta  [abc123]"));
        assert_eq!(super::video_base(Some(&info), Some(7), None).as_deref(), Some("07 - How to cook  pasta  [abc123]"));
        assert_eq!(super::video_base(None, None, None), None);
        assert_eq!(super::video_ext("best", Some("mkv")), Some("mkv"));
        assert_eq!(super::video_ext("audio", None), Some("mp3"));
        assert_eq!(super::video_ext("audio", Some("original")), None);
    }

    #[test]
    fn picks_a_free_name_with_a_number() {
        let dir = std::env::temp_dir().join(format!("windm-free-stem-{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        assert_eq!(super::free_stem(&dir, "clip [x]", "mp4"), "clip [x]");
        std::fs::write(dir.join("clip [x].mp4"), b"").unwrap();
        assert_eq!(super::free_stem(&dir, "clip [x]", "mp4"), "clip [x] (1)");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reads_the_total_from_content_range() {
        assert_eq!(super::total_from_content_range("bytes 0-0/6186242"), Some(6186242));
        assert_eq!(super::total_from_content_range("bytes 0-0/*"), None);
        assert_eq!(super::total_from_content_range("garbage"), None);
    }

    #[test]
    fn youtube_refusals_in_plain_words() {
        assert!(super::explain("Sign in to confirm you're not a bot").starts_with(super::BOT_CHECK));
        assert!(super::explain("Sign in to confirm your age").starts_with("YouTube only shows this video to people who are signed in"));
        assert!(super::explain("Private video").starts_with("YouTube only shows this video"));
        assert!(super::explain("The uploader has not made this video available in your country").starts_with("YouTube doesn't allow this video"));
        assert_eq!(super::explain("This video has been removed"), "This video has been removed");
        assert_eq!(super::explain("Video is DRM protected"), "This video is protected (DRM), so it can't be saved.");
    }

    use std::time::{Duration, Instant};

    // FEEDBACK #18: WinDM downloads YouTube's plain https streams itself; HLS only when there's no plain file (M1).
    #[test]
    fn picks_the_streams_yt_dlp_would() {
        let f: Vec<serde_json::Value> = serde_json::from_str(r#"[
            {"format_id":"137","ext":"mp4","vcodec":"avc1","acodec":"none","height":1080,"protocol":"https","url":"https://v/137"},
            {"format_id":"136","ext":"mp4","vcodec":"avc1","acodec":"none","height":720,"protocol":"https","url":"https://v/136"},
            {"format_id":"247","ext":"webm","vcodec":"vp9","acodec":"none","height":720,"protocol":"https","url":"https://v/247"},
            {"format_id":"311","ext":"mp4","vcodec":"avc1","acodec":"none","height":720,"fps":60,"protocol":"m3u8_native","url":"https://v/311.m3u8"},
            {"format_id":"140","ext":"m4a","vcodec":"none","acodec":"mp4a","abr":128.0,"protocol":"https","url":"https://a/140"},
            {"format_id":"251","ext":"webm","vcodec":"none","acodec":"opus","abr":160.0,"protocol":"https","url":"https://a/251"}
        ]"#).unwrap();
        let id = |v: &serde_json::Value| v["format_id"].as_str().unwrap().to_string();
        let (v, a) = pick_streams(&f, "720").unwrap();
        assert_eq!((id(&v), a.map(|a| id(&a))), ("136".to_string(), Some("140".to_string())));
        assert_eq!(id(&pick_streams(&f, "best").unwrap().0), "137");
        // Sound only: the M4A stream itself (the phone keeps it as it is).
        assert_eq!(id(&pick_streams(&f, "audio").unwrap().0), "140");
        let hls: Vec<serde_json::Value> = serde_json::from_str(r#"[{"ext":"mp4","vcodec":"avc1","acodec":"mp4a","height":720,"protocol":"m3u8_native","url":"https://x/m.m3u8"}]"#).unwrap();
        assert_eq!(pick_streams(&hls, "best").unwrap().0["url"], "https://x/m.m3u8");
        // Only HLS, picture and sound apart (X without plain files): both streams, the sound without a codec name.
        let split: Vec<serde_json::Value> = serde_json::from_str(r#"[
            {"format_id":"hls-audio","protocol":"m3u8_native","vcodec":"none","url":"https://x/a.m3u8"},
            {"format_id":"hls-720","protocol":"m3u8_native","ext":"mp4","vcodec":"avc1","acodec":"none","height":720,"url":"https://x/720.m3u8"},
            {"format_id":"hls-1080","protocol":"m3u8_native","ext":"mp4","vcodec":"avc1","acodec":"none","height":1080,"url":"https://x/1080.m3u8"}
        ]"#).unwrap();
        let (v, a) = pick_streams(&split, "720").unwrap();
        assert_eq!((id(&v), a.map(|a| id(&a))), ("hls-720".to_string(), Some("hls-audio".to_string())));
        // A stream that needs yt-dlp's site code (a key from the site) stays with yt-dlp.
        let keyed: Vec<serde_json::Value> = serde_json::from_str(r#"[{"ext":"mp4","vcodec":"avc1","acodec":"mp4a","height":720,"protocol":"m3u8_native","url":"https://x/k.m3u8","hls_aes":{"key":"00"}}]"#).unwrap();
        assert!(pick_streams(&keyed, "best").is_none());
        // Only DASH (Round M2): picture + sound from the playlist; a live one stays with yt-dlp.
        let dash: Vec<serde_json::Value> = serde_json::from_str(r#"[
            {"format_id":"dash-aac","protocol":"http_dash_segments","manifest_url":"https://x/m.mpd","vcodec":"none","acodec":"mp4a.40.2","tbr":128},
            {"format_id":"dash-v720","protocol":"http_dash_segments","manifest_url":"https://x/m.mpd","ext":"mp4","vcodec":"avc1","acodec":"none","height":720,"tbr":3000},
            {"format_id":"dash-live","protocol":"http_dash_segments_generator","manifest_url":"https://x/l.mpd","ext":"mp4","vcodec":"avc1","acodec":"none","height":1080}
        ]"#).unwrap();
        let (v, a) = pick_streams(&dash, "best").unwrap();
        assert_eq!((id(&v), a.map(|a| id(&a))), ("dash-v720".to_string(), Some("dash-aac".to_string())));
        assert_eq!(dash_want(&v).id.as_deref(), Some("dash-v720"));
        assert!(dash_want(&dash[0]).audio);
        // The site's cookies, each with its own attributes, for the cookie jar of WinDM's own engine (Round M3).
        let text = "sid=abc; Domain=.site.test; Path=/; Secure; Expires=Tue, 01 Dec 2026 10:00:00 GMT;lang=\"en\"; Path=/";
        assert_eq!(split_cookies(text), ["sid=abc; Domain=.site.test; Path=/; Secure; Expires=Tue, 01 Dec 2026 10:00:00 GMT", "lang=en; Path=/"]);
        assert!(split_cookies("").is_empty());
        // In a jar they go to the site (and its subdomains), never to another server the pieces come from.
        use reqwest::cookie::CookieStore;
        let jar = reqwest::cookie::Jar::default();
        let site = reqwest::Url::parse("https://www.site.test/v/list.m3u8").unwrap();
        for c in split_cookies("sid=abc; Domain=.site.test; Path=/") {
            jar.add_cookie_str(&c, &site);
        }
        let header = |u: &str| jar.cookies(&reqwest::Url::parse(u).unwrap()).map(|h| h.to_str().unwrap().to_string());
        assert_eq!(header("https://cdn.site.test/p/1.ts").as_deref(), Some("sid=abc"));
        assert_eq!(header("https://cdn.other.test/p/1.ts"), None);
        // A caught stream with one quality (Round M3): yt-dlp knows nothing about it, it's the whole video.
        let single: Vec<serde_json::Value> = serde_json::from_str(r#"[{"format_id":"0","protocol":"m3u8_native","url":"https://x/one.m3u8","ext":"mp4"}]"#).unwrap();
        assert_eq!(pick_streams(&single, "best").map(|(v, a)| (id(&v), a.is_none())), Some(("0".to_string(), true)));
        assert!(pick_streams(&single, "audio").is_none());
        // Only for that case: a known sound-only stream stays with yt-dlp.
        let sound: Vec<serde_json::Value> = serde_json::from_str(r#"[{"format_id":"a","protocol":"m3u8_native","url":"https://x/a.m3u8","vcodec":"none","acodec":"mp4a"}]"#).unwrap();
        assert!(pick_streams(&sound, "best").is_none());
    }

    // FEEDBACK #16: the picker shows both files that get downloaded and their real total.
    #[test]
    fn quality_parts_name_both_files() {
        let f: Vec<serde_json::Value> = serde_json::from_str(r#"[
            {"format_id":"137","ext":"mp4","vcodec":"avc1.640028","acodec":"none","height":1080,"fps":60,"filesize":389400000},
            {"format_id":"248","ext":"webm","vcodec":"vp9","acodec":"none","height":1080,"fps":60,"filesize":300000000},
            {"format_id":"140","ext":"m4a","vcodec":"none","acodec":"mp4a.40.2","abr":128.0,"filesize":23200000},
            {"format_id":"251","ext":"webm","vcodec":"none","acodec":"opus","abr":160.0,"filesize_approx":25000000},
            {"format_id":"18","ext":"mp4","vcodec":"avc1","acodec":"mp4a","height":360,"fps":30,"filesize_approx":52800000}
        ]"#).unwrap();
        let (note, parts, approx) = parts_for(&f, 1080).unwrap();
        assert_eq!(note, "MP4 · 60 fps");
        assert_eq!(parts, Parts { video: "1080p MP4 (H.264)".into(), video_size: Some(389400000), audio: Some("M4A 128 kbps".into()), audio_size: Some(23200000) });
        assert!(!approx);
        // A format that already has sound is one file; an estimated size is "about".
        let (_, p360, approx360) = parts_for(&f, 360).unwrap();
        assert_eq!(p360.audio, None);
        assert!(approx360);
        assert!(parts_for(&f, 720).is_none());
    }

    // FEEDBACK #26 / #27: X lists plain MP4 files without codec info (they hold picture and sound) next to HLS
    // pieces with a separate sound track. WinDM takes the one plain file: one progress, its real size.
    #[test]
    fn x_plain_mp4_is_one_file() {
        let f: Vec<serde_json::Value> = serde_json::from_str(r#"[
            {"format_id":"hls-audio-128000-Audio","protocol":"m3u8_native","vcodec":"none","url":"u"},
            {"format_id":"http-1280","protocol":"https","ext":"mp4","height":720,"filesize":3000000,"url":"u"},
            {"format_id":"hls-286","protocol":"m3u8_native","ext":"mp4","vcodec":"avc1.640020","acodec":"none","height":720,"url":"u"},
            {"format_id":"http-8768","protocol":"https","ext":"mp4","height":1080,"filesize":18564300,"url":"u"},
            {"format_id":"hls-2834","protocol":"m3u8_native","ext":"mp4","vcodec":"avc1.64002A","acodec":"none","height":1080,"url":"u"}
        ]"#).unwrap();
        let (v, a) = pick_streams(&f, "best").unwrap();
        assert_eq!(v["format_id"], "http-8768");
        assert!(a.is_none());
        assert_eq!(pick_streams(&f, "720").unwrap().0["format_id"], "http-1280");
        let (_, parts, approx) = parts_for(&f, 1080).unwrap();
        assert_eq!((parts.video_size, parts.audio), (Some(18564300), None));
        assert!(!approx);
    }

    // FEEDBACK #1: a video's qualities are remembered for 30 minutes.
    #[test]
    fn cache_keeps_30_minutes() {
        let t0 = Instant::now();
        let mut c = TtlCache::default();
        c.put("https://youtu.be/x".into(), 7, t0);
        assert_eq!(c.get("https://youtu.be/x", t0 + Duration::from_secs(29 * 60)), Some(7));
        assert_eq!(c.get("https://youtu.be/x", t0 + Duration::from_secs(31 * 60)), None);
        assert_eq!(c.get("https://youtu.be/other", t0), None);
    }

    #[test]
    fn cookie_file_keeps_only_the_links_site() {
        let text = "# Netscape HTTP Cookie File\n.youtube.com\tTRUE\t/\tTRUE\t0\tA\t1\n.google.com\tTRUE\t/\tTRUE\t0\tB\t2\n\
                    .example.com\tTRUE\t/\tTRUE\t0\tC\t3\nvideo.example.com\tFALSE\t/\tTRUE\t0\tD\t4\nnotexample.com\tFALSE\t/\tTRUE\t0\tE\t5\n";
        let read = |url: &str| std::fs::read_to_string(CookieFile::new(text, url).unwrap().path()).unwrap();
        let yt = read("https://www.youtube.com/watch?v=x");
        assert!(yt.contains("\tA\t1") && !yt.contains("\tB\t2") && !yt.contains("\tC\t3"));
        let ex = read("https://video.example.com/a.m3u8");
        assert!(ex.contains("\tC\t3") && ex.contains("\tD\t4") && !ex.contains("\tE\t5") && !ex.contains("\tA\t1"));
        let other = read("https://www.example.com/");
        assert!(other.contains("\tC\t3") && !other.contains("\tD\t4"));
    }

}
