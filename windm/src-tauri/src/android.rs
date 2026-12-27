//! Android glue: calls into `MainActivity`'s static methods (gen/android/.../MainActivity.kt) over JNI.
//!
//! - the foreground download service, so Android doesn't stop downloads when WinDM goes to the background;
//! - whether WinDM is on screen (system notifications are only for when it isn't);
//! - opening downloaded files, folders and web links with other apps (no `xdg-open` on Android);
//! - links shared to WinDM or opened with it (Share › WinDM, magnet links, .torrent files).
//!
//! The summary and text helpers are plain Rust so they are tested on every platform; only the JNI calls are
//! Android-only.
// The plain helpers below are used by the Android-only calls further down (and by the tests on a PC).
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

use crate::engine::{Status, Task};
#[cfg(target_os = "android")]
use jni::objects::JValue;

/// What the "Downloading…" notification shows.
#[derive(Debug, Clone, PartialEq)]
pub struct Summary {
    pub active: usize,
    pub speed: f64,
    pub title: String,
    pub text: String,
    /// 0–100, or -1 when the total size isn't known.
    pub progress: i32,
}

/// One running download, as the notification needs it: name, bytes done, total size, speed (bytes/s).
pub type Row<'a> = (&'a str, u64, Option<u64>, f64);

impl Summary {
    pub fn of(tasks: &[Task]) -> Self {
        Self::from_rows(tasks.iter().filter(|t| t.status == Status::Downloading).map(|t| (t.file_name.as_str(), t.downloaded, t.total, t.speed)).collect())
    }

    pub fn from_rows(running: Vec<Row>) -> Self {
        let active = running.len();
        let speed: f64 = running.iter().map(|r| r.3).sum();
        let done: u64 = running.iter().map(|r| r.1).sum();
        let total: Option<u64> = running.iter().map(|r| r.2.filter(|&n| n > 0)).sum();
        let progress = match total {
            Some(total) if active > 0 => ((done.min(total) as f64 / total as f64) * 100.0).floor() as i32,
            _ => -1,
        };
        let title = match running.as_slice() {
            [] => String::new(),
            [one] => one.0.to_string(),
            _ => format!("Downloading {active} files"),
        };
        let mut text = format!("{}/s", bytes(speed as u64));
        match total {
            Some(total) if active > 0 => text.push_str(&format!(" · {} of {}", bytes(done), bytes(total))),
            _ if done > 0 => text.push_str(&format!(" · {}", bytes(done))),
            _ => {}
        }
        Self { active, speed, title, text, progress }
    }
}

/// "3.4 MB", "820 KB", "12 B" (1024-based, like the rest of WinDM's sizes).
pub fn bytes(n: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut v = n as f64;
    let mut i = 0;
    while v >= 1024.0 && i < UNITS.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    if i == 0 {
        format!("{n} B")
    } else if v < 10.0 {
        format!("{v:.1} {}", UNITS[i])
    } else {
        format!("{v:.0} {}", UNITS[i])
    }
}

/// When to call the service: keeps JNI traffic to one call every couple of seconds, and waits a little before
/// stopping so the gap between one download ending and the next queued one starting doesn't stop the service
/// (Android 12+ won't let a background app start it again).
#[derive(Debug, Default)]
pub struct Pacer {
    running: bool,
    last_active: usize,
    last_sent_ms: u64,
    idle_since_ms: Option<u64>,
}

pub const REFRESH_MS: u64 = 2_000;
pub const STOP_AFTER_MS: u64 = 8_000;

impl Pacer {
    /// `Some(active)` when the service should be told now (0 = stop).
    pub fn decide(&mut self, active: usize, now_ms: u64) -> Option<usize> {
        if active > 0 {
            self.idle_since_ms = None;
            let due = !self.running || active != self.last_active || now_ms.saturating_sub(self.last_sent_ms) >= REFRESH_MS;
            if due {
                self.running = true;
                self.last_active = active;
                self.last_sent_ms = now_ms;
                return Some(active);
            }
            return None;
        }
        if !self.running {
            return None;
        }
        let since = *self.idle_since_ms.get_or_insert(now_ms);
        if now_ms.saturating_sub(since) >= STOP_AFTER_MS {
            self.running = false;
            self.last_active = 0;
            self.idle_since_ms = None;
            return Some(0);
        }
        None
    }
}

/// What Android lets WinDM write to without "All files access": the shared Download folder and folders inside it
/// (since Android 11 an app may create files there by path; the files it makes are its own).
pub const ANDROID_FOLDER_RULE: &str = "Android lets WinDM save into the Download and Documents folders and folders inside them. Choose a folder there.";

/// Whether WinDM can make files in `dir` (made if it's missing): writes and removes a small probe file. On Android
/// that is the real test of what scoped storage allows, whatever the Android version.
pub fn folder_writable(dir: &std::path::Path) -> Result<(), String> {
    let explain = |e: std::io::Error| {
        if cfg!(target_os = "android") {
            ANDROID_FOLDER_RULE.to_string()
        } else {
            format!("WinDM can't save into {}: {e}", dir.display())
        }
    };
    std::fs::create_dir_all(dir).map_err(explain)?;
    let probe = dir.join(format!(".windm-write-test-{}", uuid::Uuid::new_v4().simple()));
    std::fs::write(&probe, b"").map_err(explain)?;
    let _ = std::fs::remove_file(&probe);
    Ok(())
}

/// One incoming link from another app.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Incoming {
    /// "torrent" (magnet link or .torrent file) or "link".
    pub kind: &'static str,
    pub value: String,
}

/// Parses `MainActivity.takeIncoming()`'s lines ("t\t…" / "l\t…").
pub fn parse_incoming(text: &str) -> Vec<Incoming> {
    text.lines()
        .filter_map(|line| {
            let (tag, value) = line.split_once('\t')?;
            let value = value.trim();
            if value.is_empty() {
                return None;
            }
            let kind = match tag {
                "t" => "torrent",
                "l" => "link",
                _ => return None,
            };
            Some(Incoming { kind, value: value.to_string() })
        })
        .collect()
}

/// Sets up the HTTPS certificate checker librqbit's web client uses (reqwest 0.13 → rustls-platform-verifier). On
/// Android it asks the system's trust store over JNI and panics with "Expect rustls-platform-verifier to be
/// initialized" until it is given the JVM and the app context (adb test 2026-12-11: magnet links and .torrent links sat
/// on "Reading…"). Needs the verifier's small Kotlin part in the APK (gen/android/app/build.gradle.kts). Call once at
/// startup, before any torrent is added; later calls do nothing.
#[cfg(target_os = "android")]
pub fn init_tls_verifier() -> Result<(), String> {
    let ctx = ndk_context::android_context();
    // SAFETY: ndk_context keeps the process's JavaVM and a global reference to the app context for the whole process.
    let vm = unsafe { jni22::JavaVM::from_raw(ctx.vm().cast()) };
    vm.attach_current_thread(|env| -> jni22::errors::Result<()> {
        // Not owned: init_with_env takes its own global reference to the context.
        let context = unsafe { jni22::objects::JObject::from_raw(env, ctx.context().cast()) };
        rustls_platform_verifier::android::init_with_env(env, context)
    })
    .map_err(|e| e.to_string())
}

// ------------------------------------------------------------------ JNI (Android only)

#[cfg(target_os = "android")]
pub mod jvm {
    use jni::objects::{GlobalRef, JClass, JObject, JString, JValue};
    use jni::JNIEnv;
    use std::sync::OnceLock;

    const MAIN_ACTIVITY: &str = "app.windm.MainActivity";

    /// `MainActivity`'s class, loaded once. The context Tauri gives `ndk_context` is the Application, whose class is
    /// the framework's `android.app.Application` (device test 2026-12-10: every call was a NoSuchMethodError), and
    /// `FindClass` from a native thread only sees system classes. So: `context.getClassLoader().loadClass(…)`.
    fn main_class(env: &mut JNIEnv, context: &JObject) -> jni::errors::Result<&'static GlobalRef> {
        static CLASS: OnceLock<GlobalRef> = OnceLock::new();
        if let Some(c) = CLASS.get() {
            return Ok(c);
        }
        let loader = env.call_method(context, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?.l()?;
        let name = env.new_string(MAIN_ACTIVITY)?;
        let cls = env.call_method(&loader, "loadClass", "(Ljava/lang/String;)Ljava/lang/Class;", &[JValue::Object(&name)])?.l()?;
        let global = env.new_global_ref(cls)?;
        Ok(CLASS.get_or_init(|| global))
    }

    /// Runs `f` with a JNI env and `MainActivity`'s class, for calling its `@JvmStatic` companion methods.
    pub fn with_class<R>(f: impl FnOnce(&mut JNIEnv, &JClass) -> jni::errors::Result<R>) -> Result<R, String> {
        let ctx = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) }.map_err(|e| e.to_string())?;
        let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
        // Not owned: a reference to the global context ndk_context keeps; never deleted here.
        let context = unsafe { JObject::from_raw(ctx.context().cast()) };
        let out = main_class(&mut env, &context).and_then(|global| {
            // SAFETY: the global ref lives for the whole process (static OnceLock) and points at a java.lang.Class.
            let cls = unsafe { JClass::from_raw(global.as_obj().as_raw()) };
            f(&mut env, &cls)
        });
        if out.is_err() && env.exception_check().unwrap_or(false) {
            let _ = env.exception_describe();
            let _ = env.exception_clear();
        }
        out.map_err(|e| e.to_string())
    }

    pub fn string<'l>(env: &mut JNIEnv<'l>, s: &str) -> jni::errors::Result<JString<'l>> {
        env.new_string(s)
    }

    pub fn call_bool(name: &str, sig: &str, args: &[JValue]) -> bool {
        with_class(|env, cls| env.call_static_method(cls, name, sig, args)?.z()).unwrap_or(false)
    }
}

/// A button pressed on the "Downloading…" notification.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NotificationCommand {
    PauseAll,
}

/// What `MainActivity.updateDownloads` returned.
pub fn parse_command(s: &str) -> Option<NotificationCommand> {
    match s.trim() {
        "pause_all" => Some(NotificationCommand::PauseAll),
        _ => None,
    }
}

/// Tell the foreground service how many downloads run (0 stops it). Called from the engine's 500 ms ticker; returns
/// a notification button pressed since the last update (seen within about 2 s).
#[cfg(target_os = "android")]
pub fn downloads_tick(summary: Summary) -> Option<NotificationCommand> {
    use std::sync::Mutex;
    static PACER: Mutex<Option<Pacer>> = Mutex::new(None);
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
    let send = {
        let mut guard = PACER.lock().unwrap_or_else(|e| e.into_inner());
        guard.get_or_insert_with(Pacer::default).decide(summary.active, now)
    };
    let active = send?;
    let r = jvm::with_class(|env, cls| {
        let title = jvm::string(env, &summary.title)?;
        let text = jvm::string(env, &summary.text)?;
        let out = env
            .call_static_method(
                cls,
                "updateDownloads",
                "(ILjava/lang/String;Ljava/lang/String;I)Ljava/lang/String;",
                &[JValue::Int(active as i32), JValue::Object(&title), JValue::Object(&text), JValue::Int(summary.progress)],
            )?
            .l()?;
        if out.is_null() {
            return Ok(String::new());
        }
        let s: String = env.get_string(&jni::objects::JString::from(out))?.into();
        Ok(s)
    });
    match r {
        Ok(cmd) => parse_command(&cmd),
        Err(e) => {
            tracing::warn!("download service: {e}");
            None
        }
    }
}

/// `MainActivity.protect` / `unprotect` (Android Keystore, AES-256-GCM): `None` when the Keystore refused.
#[cfg(target_os = "android")]
pub fn keystore(method: &str, data: &[u8]) -> Option<Vec<u8>> {
    let r = jvm::with_class(|env, cls| {
        let input = env.byte_array_from_slice(data)?;
        let out = env.call_static_method(cls, method, "([B)[B", &[JValue::Object(&input)])?.l()?;
        if out.is_null() {
            return Ok(None);
        }
        Ok(Some(env.convert_byte_array(&jni::objects::JByteArray::from(out))?))
    });
    match r {
        Ok(v) => v,
        Err(e) => {
            tracing::warn!("keystore {method}: {e}");
            None
        }
    }
}

/// Tells Android's media index about a finished file (and, for a folder, the files in it), so it shows in the Files
/// and Gallery apps at once. Android 11+ mostly does this by itself for files written by path; older ones don't.
#[cfg(target_os = "android")]
pub fn scan(path: &std::path::Path) {
    let mut files = Vec::new();
    if path.is_dir() {
        let mut stack = vec![path.to_path_buf()];
        while let Some(d) = stack.pop() {
            for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
                let p = e.path();
                let name = e.file_name();
                if name.to_string_lossy().starts_with('.') {
                    continue; // WinDM's own work folders (.windm)
                }
                if p.is_dir() {
                    stack.push(p);
                } else if files.len() < 2000 {
                    files.push(p.to_string_lossy().to_string());
                }
            }
        }
    } else {
        files.push(path.to_string_lossy().to_string());
    }
    if files.is_empty() {
        return;
    }
    let joined = files.join("\n");
    let r = jvm::with_class(|env, cls| {
        let p = jvm::string(env, &joined)?;
        env.call_static_method(cls, "scanFiles", "(Ljava/lang/String;)V", &[JValue::Object(&p)])?;
        Ok(())
    });
    if let Err(e) = r {
        tracing::warn!("media scan: {e}");
    }
}

/// Whether WinDM is on screen right now.
#[cfg(target_os = "android")]
pub fn is_foreground() -> bool {
    jvm::call_bool("isInForeground", "()Z", &[])
}

/// Open a downloaded file with another app, or (`reveal`, or a folder) its folder in the Files app.
#[cfg(target_os = "android")]
pub fn open_file(path: &std::path::Path, reveal: bool) -> bool {
    let path = path.to_string_lossy().to_string();
    jvm::with_class(|env, cls| {
        let p = jvm::string(env, &path)?;
        env.call_static_method(cls, "openFile", "(Ljava/lang/String;Z)Z", &[JValue::Object(&p), JValue::Bool(reveal as u8)])?.z()
    })
    .unwrap_or(false)
}

/// The system share sheet for these files (FileProvider links, read access granted to the app picked).
#[cfg(target_os = "android")]
pub fn share_files(paths: &[String]) -> bool {
    let joined = paths.join("\n");
    jvm::with_class(|env, cls| {
        let p = jvm::string(env, &joined)?;
        env.call_static_method(cls, "shareFiles", "(Ljava/lang/String;)Z", &[JValue::Object(&p)])?.z()
    })
    .unwrap_or(false)
}

/// Open a web link in the browser.
#[cfg(target_os = "android")]
pub fn open_url(url: &str) -> bool {
    jvm::with_class(|env, cls| {
        let u = jvm::string(env, url)?;
        env.call_static_method(cls, "openUrl", "(Ljava/lang/String;)Z", &[JValue::Object(&u)])?.z()
    })
    .unwrap_or(false)
}

/// Links shared to WinDM since the page last asked (the page asks on start and when the activity tells it to).
#[tauri::command]
pub fn take_incoming() -> Vec<Incoming> {
    #[cfg(target_os = "android")]
    {
        let text = jvm::with_class(|env, cls| {
            let obj = env.call_static_method(cls, "takeIncoming", "()Ljava/lang/String;", &[])?.l()?;
            let s: String = env.get_string(&jni::objects::JString::from(obj))?.into();
            Ok(s)
        });
        match text {
            Ok(t) => parse_incoming(&t),
            Err(e) => {
                tracing::warn!("incoming links: {e}");
                Vec::new()
            }
        }
    }
    #[cfg(not(target_os = "android"))]
    Vec::new()
}

/// A download the in-app browser caught (`BrowserActivity.catchDownload`), with the page's session.
#[derive(Debug, Clone, PartialEq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Captured {
    pub url: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub cookie: Option<String>,
    #[serde(default)]
    pub referrer: Option<String>,
    #[serde(default)]
    pub user_agent: Option<String>,
    #[serde(default)]
    pub size: Option<u64>,
    #[serde(default)]
    pub mime: Option<String>,
    /// "Download video": the stream requests the page made, newest first (`url` is then the page itself).
    #[serde(default)]
    pub media: Vec<CaughtMedia>,
}

/// One stream request a page made while playing a video, with the cookies WebView holds for its address.
#[derive(Debug, Clone, PartialEq, serde::Deserialize)]
pub struct CaughtMedia {
    pub url: String,
    #[serde(default)]
    pub cookie: Option<String>,
}

impl Captured {
    /// The browser session the download keeps (saved with it, encrypted, so it resumes).
    pub fn session(&self) -> windm_core::ipc::BrowserSession {
        windm_core::ipc::BrowserSession { cookie: self.cookie.clone(), referrer: self.referrer.clone(), user_agent: self.user_agent.clone(), size: self.size, mime: self.mime.clone() }
    }
}

/// Parses `MainActivity.takeCaptured()`: one JSON object per line; only http(s) links, other lines are skipped.
pub fn parse_captured(text: &str) -> Vec<Captured> {
    text.lines()
        .filter_map(|l| serde_json::from_str::<Captured>(l.trim()).ok())
        .filter(|c| c.url.starts_with("https://") || c.url.starts_with("http://"))
        .collect()
}

/// A short message over whatever is on screen (`MainActivity.toast`): the browser covers WinDM's own page.
#[cfg(target_os = "android")]
pub fn toast(text: &str) {
    let _ = jvm::with_class(|env, cls| {
        let s = env.new_string(text)?;
        env.call_static_method(cls, "toast", "(Ljava/lang/String;)V", &[jni::objects::JValue::Object(&s)])?;
        Ok(())
    });
}

/// "Download video" in WinDM's browser: the page's video, at its best quality. A page on a site WinDM reads (YouTube,
/// X, Reddit, Vimeo …) is looked up as if its link were pasted (the real title, every quality); any other page
/// (Instagram, Facebook, TikTok …) gives what it played (`sites::caught_doc`), kept as the download's lookup.
#[cfg(target_os = "android")]
pub async fn add_caught_video(engine: std::sync::Arc<crate::engine::Engine>, app: tauri::AppHandle, c: Captured) {
    let page = c.url.clone();
    let youtube = crate::media::youtube_video_id(&page).is_some();
    let read = if crate::sites::is_supported(&page) { crate::sites::video_doc(&page).await.and_then(Result::ok) } else { None };
    let doc = match read {
        _ if youtube => Ok(None),
        Some(d) => Ok(Some(d)),
        None => {
            let items: Vec<(String, Option<String>)> = c.media.iter().map(|m| (m.url.clone(), m.cookie.clone())).collect();
            crate::sites::caught_doc(&page, c.name.as_deref(), c.user_agent.as_deref(), &items).await.map(Some)
        }
    };
    // "Downloading" only for a video WinDM can download (device test 2026-12-27: a reel said "downloading", then
    // failed in the list).
    let doc = doc.and_then(|d| match &d {
        Some(v) if crate::media::pick_streams(v["formats"].as_array().map(Vec::as_slice).unwrap_or(&[]), "best").is_none() => {
            Err("WinDM couldn't get this video. Play it for a few seconds, then tap Download video again.".to_string())
        }
        _ => Ok(d),
    });
    match doc {
        Ok(doc) => {
            let raw = doc.as_ref().and_then(|d| serde_json::to_vec(d).ok());
            if let Some(raw) = &raw {
                crate::media::remember_lookup(&page, raw.clone());
            }
            let title = doc.as_ref().and_then(|d| d["title"].as_str().map(String::from)).or(c.name.clone());
            let thumb = doc.as_ref().and_then(|d| d["thumbnail"].as_str().map(String::from));
            let t = engine.add_media(crate::engine::Kind::Video, page.clone(), "best".into(), title.clone(), thumb, None, None, true, Default::default());
            if let Some(raw) = &raw {
                // The download's own lookup file (kept 4 h), so a later Resume needn't ask the page again.
                let cache = crate::engine::data_dir().join("cache");
                let _ = std::fs::create_dir_all(&cache);
                let _ = std::fs::write(cache.join(format!("{}.info.json", t.id)), raw);
            }
            crate::errors::note(&app, "Video", &page, "Caught in the browser");
            let _ = tauri::Emitter::emit(&app, "windm-added", t.file_name.clone());
            // The first 3 words (owner, 2026-12-25: names stay short everywhere).
            let title = title.unwrap_or_else(|| "the video".into());
            let words: Vec<&str> = title.split_whitespace().collect();
            let name = if words.len() > 3 { format!("{}…", words[..3].join(" ")) } else { title.clone() };
            toast(&format!("WinDM: downloading {name}"));
        }
        Err(e) => {
            crate::errors::note(&app, "Video", &page, &format!("Couldn't catch the video: {e}"));
            toast(&e);
        }
    }
}

/// Downloads the in-app browser caught since the last call.
#[cfg(target_os = "android")]
pub fn take_captured() -> Vec<Captured> {
    let text = jvm::with_class(|env, cls| {
        let obj = env.call_static_method(cls, "takeCaptured", "()Ljava/lang/String;", &[])?.l()?;
        let s: String = env.get_string(&jni::objects::JString::from(obj))?.into();
        Ok(s)
    });
    text.map(|t| parse_captured(&t)).unwrap_or_default()
}

/// Opens WinDM's own browser (`BrowserActivity`), at `url` when it isn't empty.
#[cfg(target_os = "android")]
pub fn open_browser(url: &str) -> bool {
    jvm::with_class(|env, cls| {
        let u = jvm::string(env, url)?;
        env.call_static_method(cls, "openBrowser", "(Ljava/lang/String;)Z", &[JValue::Object(&u)])?.z()
    })
    .unwrap_or(false)
}

/// Settings › Advanced › Browser data › Clear: cookies, cache and site storage of WinDM's browser
/// (`MainActivity.clearBrowserData`). It keeps no list of visited pages.
#[tauri::command]
pub fn clear_browser_data() -> Result<(), String> {
    #[cfg(target_os = "android")]
    return if jvm::call_bool("clearBrowserData", "()Z", &[]) { Ok(()) } else { Err("Couldn't clear the browser's data".into()) };
    #[cfg(not(target_os = "android"))]
    Err("The browser is part of the Android app".into())
}

/// Opens WinDM's own browser, at `url` (http/https) or empty. Downloads it catches come back through
/// `take_captured`.
#[tauri::command]
pub fn open_browser_cmd(url: Option<String>) -> Result<(), String> {
    let url = url.unwrap_or_default();
    if !url.is_empty() && !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("Not a web link".into());
    }
    #[cfg(target_os = "android")]
    return if open_browser(&url) { Ok(()) } else { Err("Couldn't open the browser".into()) };
    #[cfg(not(target_os = "android"))]
    {
        let _ = url;
        Err("The browser is part of the Android app".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn caught_videos_carry_the_pages_stream_requests() {
        let text = r#"{"url":"https://www.instagram.com/reel/Cx1/","name":"someone on Instagram","cookie":"sessionid=1","referrer":"https://www.instagram.com/reel/Cx1/","userAgent":"Mozilla/5.0","media":[{"url":"https://scontent.cdninstagram.com/v/t66/a.mp4?efg=x","cookie":"c=1"},{"url":"https://scontent.cdninstagram.com/v/t66/b.mp4"}]}"#;
        let got = parse_captured(text);
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].url, "https://www.instagram.com/reel/Cx1/");
        assert_eq!(got[0].media.len(), 2);
        assert_eq!(got[0].media[0].cookie.as_deref(), Some("c=1"));
        assert_eq!(got[0].media[1].cookie, None);
        // A plain caught download has none.
        assert!(parse_captured(r#"{"url":"https://example.com/a.zip"}"#)[0].media.is_empty());
    }

    #[test]
    fn caught_downloads_keep_the_pages_session() {
        let text = concat!(
            r#"{"url":"https://store3.example.com/dl/movie.mkv","name":"movie.mkv","cookie":"a=1; b=2","referrer":"https://example.com/f/1","userAgent":"Mozilla/5.0","size":123,"mime":"video/x-matroska"}"#,
            "\n",
            r#"{"url":"blob:https://example.com/123"}"#,
            "\n",
            "not json\n",
            r#"{"url":"http://example.com/a.zip"}"#,
        );
        let got = parse_captured(text);
        assert_eq!(got.len(), 2);
        assert_eq!(got[0].name.as_deref(), Some("movie.mkv"));
        let s = got[0].session();
        assert_eq!(s.cookie.as_deref(), Some("a=1; b=2"));
        assert_eq!(s.referrer.as_deref(), Some("https://example.com/f/1"));
        assert_eq!(s.user_agent.as_deref(), Some("Mozilla/5.0"));
        assert_eq!(s.size, Some(123));
        assert_eq!(got[1].cookie, None);
    }

    #[test]
    fn the_browser_opens_only_web_links() {
        assert!(open_browser_cmd(Some("javascript:alert(1)".into())).is_err());
        assert!(open_browser_cmd(Some("file:///sdcard/x".into())).is_err());
    }

    #[test]
    fn summary_of_one_download_names_it_and_shows_progress() {
        let s = Summary::from_rows(vec![("movie.mp4", 512 * 1024 * 1024, Some(1024 * 1024 * 1024), 3.5 * 1024.0 * 1024.0)]);
        assert_eq!(s.active, 1);
        assert_eq!(s.title, "movie.mp4");
        assert_eq!(s.progress, 50);
        assert_eq!(s.text, "3.5 MB/s · 512 MB of 1.0 GB");
    }

    #[test]
    fn summary_without_a_known_size_is_indeterminate() {
        let s = Summary::from_rows(vec![("a", 100, Some(200), 0.0), ("b", 2048, None, 1024.0)]);
        assert_eq!(s.active, 2);
        assert_eq!(s.title, "Downloading 2 files");
        assert_eq!(s.progress, -1);
        assert_eq!(s.text, "1.0 KB/s · 2.1 KB");
    }

    #[test]
    fn summary_of_nothing_running() {
        let s = Summary::from_rows(vec![]);
        assert_eq!(s.active, 0);
        assert_eq!(s.progress, -1);
    }

    #[test]
    fn pacer_starts_at_once_refreshes_every_two_seconds_and_stops_late() {
        let mut p = Pacer::default();
        assert_eq!(p.decide(0, 0), None, "nothing to stop before it ever ran");
        assert_eq!(p.decide(1, 1_000), Some(1), "starts at once");
        assert_eq!(p.decide(1, 1_500), None);
        assert_eq!(p.decide(2, 1_600), Some(2), "a new download updates at once");
        assert_eq!(p.decide(2, 3_600), Some(2), "refresh after 2 s");
        assert_eq!(p.decide(0, 4_000), None, "waits before stopping");
        assert_eq!(p.decide(1, 6_000), Some(1), "the next queued download keeps it");
        assert_eq!(p.decide(0, 7_000), None);
        assert_eq!(p.decide(0, 14_999), None);
        assert_eq!(p.decide(0, 15_000), Some(0), "stops after 8 s idle");
        assert_eq!(p.decide(0, 20_000), None, "stops only once");
    }

    #[test]
    fn incoming_lines_parse_and_skip_junk() {
        let got = parse_incoming("t\tmagnet:?xt=urn:btih:abc\nl\thttps://youtu.be/x \nbad line\nx\tnope\nl\t\n");
        assert_eq!(
            got,
            vec![Incoming { kind: "torrent", value: "magnet:?xt=urn:btih:abc".into() }, Incoming { kind: "link", value: "https://youtu.be/x".into() }]
        );
        assert!(parse_incoming("").is_empty());
    }

    #[test]
    fn writable_folder_check() {
        let base = std::env::temp_dir().join(format!("windm-w-{}", uuid::Uuid::new_v4().simple()));
        assert!(folder_writable(&base.join("new").join("deeper")).is_ok(), "made when missing");
        assert_eq!(std::fs::read_dir(base.join("new").join("deeper")).unwrap().count(), 0, "probe removed");
        let file = base.join("a-file");
        std::fs::write(&file, b"x").unwrap();
        assert!(folder_writable(&file.join("sub")).is_err(), "a file in the way");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn notification_commands() {
        assert_eq!(parse_command("pause_all"), Some(NotificationCommand::PauseAll));
        assert_eq!(parse_command(""), None);
        assert_eq!(parse_command("rm -rf"), None);
    }

    #[test]
    fn sizes_read_like_the_app() {
        assert_eq!(bytes(12), "12 B");
        assert_eq!(bytes(1536), "1.5 KB");
        assert_eq!(bytes(820 * 1024), "820 KB");
        assert_eq!(bytes(3 * 1024 * 1024 * 1024), "3.0 GB");
    }
}
