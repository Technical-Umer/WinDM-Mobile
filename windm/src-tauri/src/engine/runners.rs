//! The runners: one per kind of download (file, video / music), then `finish` and what runs after a download.

use crate::lock::Lock;
use super::*;

impl Engine {
    pub(super) async fn run(self: Arc<Self>, task: Task, cancel: CancellationToken) {
        if task.kind != Kind::File {
            return self.run_media(task, cancel).await;
        }
        if crate::remote::is_remote(&task.url) {
            return self.run_remote(task, cancel).await; // FTP / FTPS / SFTP (Round G)
        }
        let id = task.id.clone();
        let mut opts = DownloadOptions::default();
        opts.max_connections = task.connections;
        opts.retry_for = Duration::from_secs(self.settings().retry_minutes.max(1) * 60);
        opts.idle_timeout = Duration::from_secs(self.settings().server_wait_secs.clamp(5, 600));
        opts.rate_limiter = Some(self.limiter.clone());
        opts.task_limiter = Some(self.task_limiter(&task));
        opts.on_wait = Some(self.wait_hook(&id));
        opts.in_order = Some(self.order_flag(&id)); // Play while downloading
        opts.servers = Some(self.servers.clone());
        opts.on_server_busy = Some(self.busy_hook(&id));

        let result = match task.path.parent().map(std::fs::create_dir_all).transpose() {
            Err(e) => Err(format!("Couldn't create the folder: {e}")),
            Ok(_) => {
                let (tx, mut rx) = tokio::sync::watch::channel((0u64, None::<u64>));
                let progress_engine = self.clone();
                let progress_id = id.clone();
                let progress = tokio::spawn(async move {
                    let mut last: Option<(Instant, u64)> = None;
                    while rx.changed().await.is_ok() {
                        let (done, total) = *rx.borrow();
                        let mut tasks = progress_engine.tasks.locked();
                        if let Some(t) = tasks.iter_mut().find(|t| t.id == progress_id) {
                            let now = Instant::now();
                            match last {
                                Some((t0, d0)) if now.duration_since(t0) >= Duration::from_millis(500) => {
                                    let dt = now.duration_since(t0).as_secs_f64();
                                    t.speed = done.saturating_sub(d0) as f64 / dt;
                                    last = Some((now, done));
                                }
                                None => last = Some((now, done)),
                                _ => {}
                            }
                            if done > t.downloaded && t.stage.as_deref().is_some_and(|s| s == "Connecting" || is_waiting(s) || s == CHANGED) {
                                t.stage = None; // bytes are arriving
                            }
                            t.downloaded = done;
                            t.total = total;
                        }
                    }
                });
                let session = progress_engine_session(&self, &id);
                let login = self.login_for(&id);
                // The Sign in window's login wins over one written in the link (it answers a refused one).
                let link = match (&login, url::Url::parse(&task.url)) {
                    (Some(_), Ok(mut u)) if !u.username().is_empty() => {
                        let _ = u.set_username("");
                        let _ = u.set_password(None);
                        u.to_string()
                    }
                    _ => task.url.clone(),
                };
                let client = client_with_login(session.as_ref(), login);
                let mut r = download(&client, &link, &task.path, &opts, cancel.clone(), Some(tx.clone())).await;
                if matches!(r, Err(windm_core::WindmError::ContentChanged)) {
                    // Owner (FEEDBACK #46): another size on the server = another file; start over by itself and say so.
                    remove_part(&task.path);
                    self.update(&id, |t| {
                        t.stage = Some(CHANGED.into());
                        t.downloaded = 0;
                    });
                    r = download(&client, &link, &task.path, &opts, cancel.clone(), Some(tx.clone())).await;
                }
                // Drive sent a web page where the file should be (FEEDBACK #175): its virus-scan page has a Download
                // link of its own (with a uuid), which is tried once; its limit page says why, in Drive's words.
                let mut drive_says = None;
                let mut drive_page_title: Option<String> = None;
                if matches!(r, Err(windm_core::WindmError::WebPage)) {
                    match crate::links::drive_page(&client, &task.url).await {
                        crate::links::DrivePage::Link(link) if link != task.url => {
                            self.update(&id, |t| t.url = link.clone());
                            r = download(&client, &link, &task.path, &opts, cancel, Some(tx)).await;
                        }
                        crate::links::DrivePage::Says(text) => drive_says = Some(text),
                        crate::links::DrivePage::Titled(title) => drive_page_title = Some(title),
                        _ => {}
                    }
                }
                progress.abort();
                // The site asks for a user name and password (HTTP 401): the Sign in window (Round G).
                let wants_login = matches!(&r, Err(windm_core::WindmError::BadStatus(s, _)) if s.as_u16() == 401);
                if wants_login {
                    self.site_wants_login(&task);
                }
                // A failed download that can't go on (no byte ranges, or the link is gone) has no use for its part
                // file: delete it now (owner, FEEDBACK #174). One that can go on keeps it for Retry.
                if r.as_ref().err().is_some_and(|e| cannot_continue(e, &task.path)) {
                    remove_part(&task.path);
                    self.update(&id, |t| t.downloaded = 0);
                }
                r.map_err(|e| match (e, drive_says) {
                    (windm_core::WindmError::WebPage, Some(text)) => format!("Google Drive says: {text} What's downloaded so far is kept: use Retry later."),
                    (windm_core::WindmError::WebPage, None) if drive_page_title.is_some() => format!(
                        "Google Drive sent its page \"{}\" instead of the file. What's downloaded so far is kept: use Retry later, or open the link in your browser.",
                        drive_page_title.as_deref().unwrap_or_default()
                    ),
                    (windm_core::WindmError::WebPage, None) => "The site sent a web page instead of the file (a sign-in, warning or download-limit page). What's downloaded so far is kept: use Retry later, or start this download from your browser.".into(),
                    (windm_core::WindmError::BadStatus(s, _), _) if s.as_u16() == 401 => {
                        format!("{} asks for a user name and password. Use Retry to sign in.", host_of(&task.url).unwrap_or_default())
                    }
                    (e, _) => plain_error(&e, opts.retry_for),
                })
            }
        };

        // The start-first switch stays for a download Play was pressed on (it may be resumed); others drop theirs.
        if !opts.in_order.as_ref().is_some_and(|f| f.load(std::sync::atomic::Ordering::Relaxed)) {
            self.in_order.locked().remove(&id);
        }
        self.finish(&id, result.map(|o| o == DownloadOutcome::Completed));
    }

    /// A YouTube video: looked up (InnerTube, `media::info_json`), its video and sound streams downloaded by WinDM's
    /// own engine (resumable, several connections), then joined on the phone (`fetch_and_join`).
    pub(super) async fn run_media(self: Arc<Self>, task: Task, cancel: CancellationToken) {
        use crate::media;
        let id = task.id.clone();
        let cookie_text: Option<String> = None; // the browser add-on's YouTube cookies: no add-on on Android
        let quality = task.quality.clone().unwrap_or_else(|| "best".into());
        let result = async {
            std::fs::create_dir_all(&task.path).map_err(|e| format!("Couldn't create the folder: {e}"))?;
            if task.kind != Kind::Video {
                return Err("Photo posts aren't supported any more. Paste the link again to save its video.".to_string());
            }
            self.update(&id, |t| t.stage = Some("Connecting".into()));
            let info_cache = data_dir().join("cache").join(format!("{id}.info.json"));
            let cookies = cookie_text.as_deref().and_then(|t| media::CookieFile::new(t, &task.url));
            // FEEDBACK #17: start from the lookup the window already made.
            media::prime_info_cache(&task.url, &info_cache);
            // One name for the whole run (owner, 2026-11-28): the one File already exists settled, or on the first
            // run "Title [id]" (+ " (1)" when that's already in the folder). Kept for Resume.
            let mut task = task;
            if task.video_name.is_none() {
                if let Some(ext) = media::video_ext(&quality, task.format.as_deref()) {
                    let info = media::info_json(&task.url, &info_cache, cookies.as_ref().map(|c| c.path())).await.ok();
                    if let Some(base) = media::video_base(info.as_ref(), task.number, None) {
                        let name = media::free_stem(&task.path, &base, ext);
                        self.update(&id, |t| t.video_name = Some(name.clone()));
                        task.video_name = Some(name);
                    }
                }
            }
            let mut tries = 0;
            loop {
                tries += 1;
                let r = match self.run_video_direct(&task, &quality, &info_cache, cookies.as_ref().map(|c| c.path()), &cancel).await {
                    Some(r) => r,
                    None => Err("This video is live, protected or in several parts, which WinDM can't download.".into()),
                };
                // YouTube refused a stream: look the video up again (another YouTube app, fresh links) and go on
                // from what's downloaded, once.
                match r {
                    Err(e) if e.starts_with(YOUTUBE_REFUSED) && tries < 2 && !cancel.is_cancelled() => {
                        crate::logfile::line("Video", "youtube.com", "YouTube refused a stream (403): looking the video up again with another YouTube app");
                        self.update(&id, |t| t.stage = Some("Connecting".into()));
                    }
                    other => break other,
                }
            }
        }
        .await;
        let result = match result {
            Err(e) if e.starts_with(media::BOT_CHECK) => Err(self.bot_check_text(cookie_text.is_some(), true)),
            other => other,
        };
        let outcome = match result {
            _ if cancel.is_cancelled() => Ok(false),
            Ok(()) => Ok(true),
            Err(e) => Err(e),
        };
        self.finish(&id, outcome);
    }

    /// FEEDBACK #18 / #16: a video whose video and sound are plain https files (YouTube) is downloaded by WinDM's
    /// own engine, each file with several connections and resumable, then joined; one progress with the real total.
    /// Also HLS streams (pieces, AES-128, resumable; `windm_core::hls`) and DASH streams (`windm_core::dash`).
    /// None = not possible (live, DRM, several parts, no stream to pick).
    pub(super) async fn run_video_direct(self: &Arc<Self>, task: &Task, quality: &str, info_cache: &Path, cookies: Option<&Path>, cancel: &CancellationToken) -> Option<Result<(), String>> {
        use crate::media;
        let info = match media::info_json(&task.url, info_cache, cookies).await {
            Ok(i) => i,
            Err(e) => return Some(Err(e)),
        };
        let (video, audio) = media::pick_streams(info["formats"].as_array()?, quality)?;
        // Which YouTube app's links these are, in Activity: YouTube treats them differently (403s, device test
        // 2026-12-10).
        if let Some(app_name) = video["innertube_client"].as_str() {
            let passed = info["innertube_skipped"].as_str().filter(|t| !t.is_empty()).map(|t| format!(" (passed over: {t})")).unwrap_or_default();
            // The short side, as the quality list says it (a vertical Short is 1080p, not 1920p: device test 2026-12-11).
            let what = |f: &serde_json::Value| {
                let side = match (f["width"].as_u64(), f["height"].as_u64()) {
                    (Some(w), Some(h)) => Some(w.min(h)),
                    (_, h) => h,
                };
                format!("{} {}", f["format_id"].as_str().unwrap_or("?"), side.map(|h| format!("{h}p")).unwrap_or_else(|| "sound".into()))
            };
            let streams = std::iter::once(what(&video)).chain(audio.as_ref().map(what)).collect::<Vec<_>>().join(" + ");
            crate::errors::note(&self.app, "Video", &task.url, &format!("Streams from YouTube's {app_name} app: {streams}{passed}"));
        }
        let work = video_work_dir(&task.path, &task.id).ok()?;
        let out_ext = if audio.is_none() {
            video["ext"].as_str().unwrap_or("mp4").to_string()
        } else {
            "mp4".to_string()
        };
        let mut files: Vec<(serde_json::Value, PathBuf)> = Vec::new();
        for (name, f) in std::iter::once(("video", video)).chain(audio.map(|a| ("audio", a))) {
            // An HLS stream's pieces are joined into one file of the stream's own kind (TS or fragmented MP4);
            // FFmpeg reads what it is (Round M1).
            let ext = if media::is_hls(&f) || media::is_dash(&f) { "stream" } else { f["ext"].as_str().unwrap_or("bin") };
            let path = work.join(format!("{name}.{ext}"));
            files.push((f, path));
        }
        let title = format!("{}{} [{}]", media::number_prefix(task.number), info["title"].as_str().unwrap_or("video"), info["id"].as_str().unwrap_or(""));
        let out = match task.video_name.as_deref() {
            Some(name) => task.path.join(format!("{name}.{out_ext}")),
            None => media::free_name(&task.path, &title, &out_ext),
        };
        self.fetch_and_join(task, files, out, Some(info_cache), cancel).await
    }

    /// Downloads `files` (formats, each to its path) with WinDM's own engine, one progress for all, then joins them
    /// into `out` (Android's MediaMuxer). None = a stream WinDM can't do (checked before anything starts).
    async fn fetch_and_join(self: &Arc<Self>, task: &Task, files: Vec<(serde_json::Value, PathBuf)>, out: PathBuf, info_cache: Option<&Path>, cancel: &CancellationToken) -> Option<Result<(), String>> {
        use crate::media;
        let size_of = |f: &serde_json::Value| f["filesize"].as_u64().or_else(|| f["filesize_approx"].as_u64());
        let id = task.id.clone();
        self.update(&id, |t| t.stage = Some("Downloading".into()));
        let mut opts = DownloadOptions::default();
        opts.max_connections = self.settings().connections;
        opts.retry_for = Duration::from_secs(self.settings().retry_minutes.max(1) * 60);
        opts.idle_timeout = Duration::from_secs(self.settings().server_wait_secs.clamp(5, 600));
        opts.rate_limiter = Some(self.limiter.clone());
        opts.task_limiter = Some(self.task_limiter(task));
        opts.on_wait = Some(self.wait_hook(&id));
        opts.servers = Some(self.servers.clone());
        opts.on_server_busy = Some(self.busy_hook(&id));
        // A DASH track WinDM can't do (live, DRM, several parts): yt-dlp downloads the whole video, before any file
        // here starts (else a finished picture file would leave the sound failing on every Resume). Round M2.
        for (f, _) in &files {
            if media::is_dash(f) {
                let client = crate::engine::client_for_format(f);
                let (url, want) = (f["manifest_url"].as_str()?, media::dash_want(f));
                let check = tokio::select! {
                    _ = cancel.cancelled() => return Some(Ok(())), // paused while looking
                    c = windm_core::dash::check(&client, url, &want) => c,
                };
                if let Err(windm_core::WindmError::Unsupported(_)) = check {
                    return None;
                }
            }
        }
        let mut before = 0u64; // bytes of the files already finished
        let planned = task.total.filter(|&p| p > 0);
        for (i, (f, path)) in files.iter().enumerate() {
            // A DASH track's link is its playlist (Round M2).
            let url = if media::is_dash(f) { f["manifest_url"].as_str()? } else { f["url"].as_str()? };
            let later: u64 = files[i + 1..].iter().filter_map(|(g, _)| size_of(g)).sum();
            let later_unknown = files[i + 1..].iter().any(|(g, _)| size_of(g).is_none());
            let state = DownloadState::state_path_for(path);
            if path.exists() && !state.exists() {
                before += path.metadata().map(|m| m.len()).unwrap_or(0); // finished in an earlier run
                continue;
            }
            // Resuming with a fresh lookup: same file, new link.
            // (Not for a DASH track: its link is the playlist, not the file.)
            if let (false, Ok(Some(mut st))) = (media::is_dash(f), DownloadState::load(path)) {
                if st.url != url {
                    st.url = url.to_string();
                    let _ = st.save();
                }
            }
            let (tx, mut rx) = tokio::sync::watch::channel((0u64, None::<u64>));
            let engine = self.clone();
            let pid = id.clone();
            let progress = tokio::spawn(async move {
                let mut last: Option<(Instant, u64)> = None;
                while rx.changed().await.is_ok() {
                    let (done, total) = *rx.borrow();
                    let done = before + done;
                    // One bar over both files (v1.8 test #62), with the server's real size (2026-11-30).
                    let total = video_total(done, before, total, later, later_unknown, planned);
                    let now = Instant::now();
                    let speed = match last {
                        Some((t0, d0)) if now.duration_since(t0) >= Duration::from_millis(500) => {
                            last = Some((now, done));
                            Some(done.saturating_sub(d0) as f64 / now.duration_since(t0).as_secs_f64())
                        }
                        None => {
                            last = Some((now, done));
                            None
                        }
                        _ => None,
                    };
                    engine.update(&pid, |t| {
                        if let Some(sp) = speed {
                            t.speed = sp;
                        }
                        if done > t.downloaded && t.stage.as_deref().is_some_and(is_waiting) {
                            t.stage = Some("Downloading".into()); // the network is back
                        }
                        t.downloaded = done;
                        t.total = total.or(t.total);
                    });
                }
            });
            let client = crate::engine::client_for_format(f);
            let r = if media::is_hls(f) {
                windm_core::hls::download_hls(&client, url, path, &opts, cancel.clone(), Some(tx)).await
            } else if media::is_dash(f) {
                windm_core::dash::download_dash(&client, url, &media::dash_want(f), path, &opts, cancel.clone(), Some(tx)).await
            } else {
                download(&client, url, path, &opts, cancel.clone(), Some(tx)).await
            };
            progress.abort();
            match r {
                // Live, protected (DRM) or in several parts: yt-dlp tries it, as before Rounds M1 / M2.
                Err(windm_core::WindmError::Unsupported(_)) if before == 0 => return None,
                Ok(DownloadOutcome::Completed) => before += path.metadata().map(|m| m.len()).unwrap_or(0),
                Ok(DownloadOutcome::Paused) => return Some(Ok(())),
                Err(e) => {
                    // Old links (403) or a changed file: the next Resume looks the video up again; a changed file
                    // starts over.
                    if let Some(c) = info_cache {
                        let _ = std::fs::remove_file(c);
                    }
                    if matches!(e, windm_core::WindmError::ContentChanged) {
                        let _ = std::fs::remove_file(&state);
                        let _ = std::fs::remove_file(path);
                    }
                    // YouTube refused this app's stream: the next lookup asks another YouTube app (media.rs
                    // YT_CLIENTS), and run_media tries once more by itself.
                    let refused = matches!(&e, windm_core::WindmError::BadStatus(s, _) if s.as_u16() == 403);
                    if refused && media::youtube_stream_refused(f) {
                        media::forget_lookup(&task.url);
                        return Some(Err(format!("{YOUTUBE_REFUSED}\n{e} (YouTube app: {})", f["innertube_client"].as_str().unwrap_or("?"))));
                    }
                    return Some(Err(plain_error(&e, opts.retry_for)));
                }
            }
        }
        self.update(&id, |t| {
            t.stage = Some("Joining".into());
            t.speed = 0.0;
        });
        let r = match files.get(1) {
            // One HLS / DASH stream (TS or fragmented MP4 pieces, joined): repackaged as a plain MP4 on the phone,
            // which more players open (the sound, when there is any, is in the same stream).
            None if media::is_hls(&files[0].0) || media::is_dash(&files[0].0) => {
                if let Some(parent) = out.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                #[cfg(target_os = "android")]
                let packed = media::android_mux_mp4(&files[0].1, &files[0].1, &out).await;
                #[cfg(not(target_os = "android"))]
                let packed: Result<(), String> = Err("repackaging works in the Android app".into());
                match packed {
                    Ok(()) => {
                        let _ = std::fs::remove_file(&files[0].1);
                        Ok(())
                    }
                    // Not repackaged (a codec Android's MP4 writer doesn't take): the joined pieces are kept as they
                    // are, which video players open too.
                    Err(e) => {
                        crate::errors::note(&self.app, "Video", &task.url, &format!("Kept the stream as joined (not repackaged as MP4: {e})"));
                        std::fs::rename(&files[0].1, &out)
                            .or_else(|_| {
                                std::fs::copy(&files[0].1, &out)?;
                                std::fs::remove_file(&files[0].1)
                            })
                            .map_err(|e| e.to_string())
                    }
                }
            }
            // One file (a plain video with its sound, or sound only): it is the result.
            None => {
                if let Some(parent) = out.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                std::fs::rename(&files[0].1, &out)
                    .or_else(|_| {
                        std::fs::copy(&files[0].1, &out)?;
                        std::fs::remove_file(&files[0].1)
                    })
                    .map_err(|e| e.to_string())
            }
            // Video and sound: joined on the phone without re-encoding.
            Some((_, audio_path)) => {
                if let Some(parent) = out.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                #[cfg(target_os = "android")]
                {
                    media::android_mux_mp4(&files[0].1, audio_path, &out).await
                }
                #[cfg(not(target_os = "android"))]
                {
                    let _ = audio_path;
                    Err("Joining video and sound works in the Android app".to_string())
                }
            }
        };
        if cancel.is_cancelled() {
            return Some(Ok(()));
        }
        if let Err(e) = r {
            return Some(Err(format!("Couldn't join the video and sound: {e}")));
        }
        remove_video_work(&task.path, &task.id);
        if let Some(c) = info_cache {
            let _ = std::fs::remove_file(c);
        }
        let size = out.metadata().map(|m| m.len()).unwrap_or(before);
        self.update(&id, |t| {
            t.file_name = out.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            t.path = out.clone();
            t.downloaded = size;
            t.total = Some(size);
        });
        Some(Ok(()))
    }

    /// Record how a run ended: Ok(true) completed, Ok(false) paused.
    pub(super) fn finish(self: &Arc<Self>, id: &str, result: Result<bool, String>) {
        self.active.locked().remove(id);
        self.task_limiters.locked().remove(id);
        // A "finished" file that is empty, or a web page where a file was expected, is not a
        // download (owner: Drive "Download complete · 0 B"). The site usually wanted a sign-in
        // or a confirmation that only the browser has.
        let result = match (result, self.task(id)) {
            (Ok(true), Some(t)) if t.kind == Kind::File => match not_a_file(&t.path) {
                Some(why) => Err(why),
                None => Ok(true),
            },
            (r, _) => r,
        };
        if matches!(result, Ok(true)) {
            self.drop_session(id);
        }
        let mut log_detail = None;
        let mut replaced = None;
        let finished = {
            let mut tasks = self.tasks.locked();
            let Some(t) = tasks.iter_mut().find(|t| t.id == id) else { return }; // removed while running
            t.speed = 0.0;
            t.stage = None;
            match result {
                Ok(true) => {
                    t.status = Status::Completed;
                    t.completed_at = Some(now_ms());
                    // Overwrite the old file (owner, 2026-11-28): only now, so a failed download never costs the old
                    // one. If it can't be replaced (open in another app), the new file keeps its "name (1)".
                    if let Some(old) = t.replaces.take().filter(|o| *o != t.path) {
                        if t.path.is_file() && std::fs::rename(&t.path, &old).is_ok() {
                            t.file_name = old.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                            t.path = old;
                            replaced = Some(t.path.clone());
                        }
                    }
                    if let Ok(m) = std::fs::metadata(&t.path) {
                        if m.is_file() {
                            t.downloaded = m.len();
                            t.total = Some(m.len());
                        }
                    }
                }
                Ok(false) => t.status = Status::Paused,
                Err(message) => {
                    t.status = Status::Failed;
                    // The row shows the plain first line; the Error log also gets the technical detail under it.
                    t.error = Some(message.lines().next().unwrap_or_default().to_string());
                    log_detail = Some(message);
                }
            }
            let done = t.clone();
            // The old file was overwritten: its finished row would show the same file twice (owner, 2026-11-29).
            if let Some(path) = &replaced {
                tasks.retain(|x| x.id == done.id || !(x.status == Status::Completed && &x.path == path));
            }
            done
        };
        if finished.status != Status::Paused {
            let _ = self.app.emit("task-finished", &finished);
        }
        #[cfg(target_os = "android")]
        if finished.status == Status::Completed {
            let path = finished.path.clone();
            std::thread::spawn(move || crate::android::scan(&path));
        }
        match finished.status {
            Status::Completed => crate::notify::send(&self.app, &self.settings(), crate::notify::Event::Finished, &finished.file_name),
            Status::Failed => crate::notify::send(&self.app, &self.settings(), crate::notify::Event::Failed, &finished.file_name),
            _ => {}
        }
        // Activity (owner, #144): site only, no file names or links.
        match finished.status {
            Status::Completed => {
                let size = finished.total.map(|n| format!(" ({})", size_text(n))).unwrap_or_default();
                crate::errors::note(&self.app, super::queues::area_of(finished.kind), &finished.url, &format!("Download finished{size}"));
            }
            Status::Failed => crate::errors::note(&self.app, super::queues::area_of(finished.kind), &finished.url, &format!("Download failed: {}", finished.error.as_deref().unwrap_or("unknown error"))),
            _ => {}
        }
        if finished.status == Status::Failed {
            self.report_error(&finished, log_detail.as_deref().or(finished.error.as_deref()).unwrap_or("Download failed"));
        }
        self.save();
        self.schedule();
        if matches!(finished.status, Status::Completed | Status::Failed) {
            self.check_all_done();
            if finished.status == Status::Completed {
                self.sweep_finished();
            }
        }
        if finished.status == Status::Completed && (finished.checksum.is_some() || self.settings().extract_archives) {
            // Checksum and extraction run first; the "when
            // finished" choices follow once they're done.
            let engine = self.clone();
            let t = finished.clone();
            tauri::async_runtime::spawn(async move { engine.after_download(t).await });
            return;
        }
        if finished.status == Status::Completed {
            if finished.open_when_done {
                open_path(&finished.path, false);
            } else if finished.reveal_when_done {
                open_path(&finished.path, true);
            }
            if finished.shutdown_when_done {
                self.pending_action(format!("{} finished", finished.file_name), "shutdown");
            }
        }
    }

    /// After a download finishes: verify its checksum, extract an archive — as Settings and the task say.
    pub(super) async fn after_download(self: Arc<Self>, t: Task) {
        let s = self.settings();
        let mut notes: Vec<String> = Vec::new();
        let path = t.path.clone();
        if let Some(expected) = t.checksum.clone() {
            self.update(&t.id, |x| x.stage = Some("Checking checksum".into()));
            let p = path.clone();
            match tauri::async_runtime::spawn_blocking(move || crate::post::verify_checksum(&p, &expected)).await.unwrap_or_else(|e| Err(e.to_string())) {
                Ok(algo) => notes.push(format!("{algo} checksum matches")),
                Err(e) => {
                    self.report_error(&t, &e);
                    self.update(&t.id, |x| {
                        x.status = Status::Failed;
                        x.error = Some(e.clone());
                        x.stage = None;
                    });
                    self.save();
                    return;
                }
            }
        }
        if s.extract_archives && path.is_file() && crate::post::is_archive(&path) {
            self.update(&t.id, |x| x.stage = Some("Extracting".into()));
            notes.push(crate::post::extract(&path).await);
        }
        let note = notes.join(" · ");
        self.update(&t.id, |x| {
            x.stage = None;
            x.post = (!note.is_empty()).then(|| note.clone());
        });
        self.save();
        if t.open_when_done {
            open_path(&t.path, false);
        } else if t.reveal_when_done {
            open_path(&t.path, true);
        }
        if t.shutdown_when_done {
            self.pending_action(format!("{} finished", t.file_name), "shutdown");
        }
    }
}

/// A size the way the app's screens write it (`formatBytes` in api.ts: 1024 bytes a KB, one decimal from KB). The
/// Activity line said 44.4 MB for a file the screens called 42.4 MB (device test 2026-12-11).
fn size_text(n: u64) -> String {
    const UNITS: [&str; 5] = ["B", "KB", "MB", "GB", "TB"];
    let mut v = n as f64;
    let mut i = 0;
    while v >= 1024.0 && i < UNITS.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    if i == 0 { format!("{n} B") } else { format!("{v:.1} {}", UNITS[i]) }
}

/// A YouTube stream refused with 403 (first line of the error; the technical text follows for the Error log).
const YOUTUBE_REFUSED: &str = "YouTube refused the video stream (403). Retry looks the video up again and continues.";

/// A failed download that Retry can't continue: the server gives no byte ranges, or the link is gone (404 / 410).
fn cannot_continue(e: &windm_core::WindmError, path: &Path) -> bool {
    match e {
        windm_core::WindmError::BadStatus(status, _) if matches!(status.as_u16(), 404 | 410) => true,
        _ => DownloadState::load(path).ok().flatten().is_some_and(|s| !s.supports_range),
    }
}

/// The engine's error in plain words, with its technical text on a second line for the Error log (owner,
/// FEEDBACK #162, docs/WORDING.md §5).
pub(crate) fn plain_error(e: &windm_core::WindmError, retry_for: Duration) -> String {
    use windm_core::WindmError as E;
    let plain = match e {
        E::BadStatus(s, _) if s.as_u16() == 403 => "The site refused the download (403). The link may have expired: get a new one from the page.".to_string(),
        E::BadStatus(s, _) if matches!(s.as_u16(), 404 | 410) => format!("The file isn't there any more ({}).", s.as_u16()),
        // Round H: the proxy wants a login (or refused the saved one).
        E::BadStatus(s, _) if s.as_u16() == 407 => "Your proxy asks for a user name and password (407). Add them in Settings › Advanced › Proxy.".to_string(),
        E::BadStatus(s, _) => format!("The site answered {} instead of the file.", s.as_u16()),
        E::SegmentFailed(_) => "The connection kept failing. What's downloaded is kept: use Retry.".to_string(),
        // Android without "All files access": writing outside Download is refused (os error 13 / 1).
        E::Io(io) if cfg!(target_os = "android") && matches!(io.kind(), std::io::ErrorKind::PermissionDenied) => {
            crate::android::ANDROID_FOLDER_RULE.replace("Choose a folder there.", "Choose a folder there in Settings › Downloads.")
        }
        // A link reqwest can't even make a request from (device test 2026-12-10: an autocorrected "Https://… . Com"
        // read as a network error).
        E::Http(h) if h.is_builder() => "That link isn't a valid web address. Check it for typos or spaces.".to_string(),
        E::Http(h) => {
            let why = if h.is_timeout() { "it took too long" } else if h.is_connect() { "no connection" } else { "network error" };
            format!("Couldn't reach the site ({why}).")
        }
        // Round I: the site limits connections and kept saying so even to one.
        E::TooManyRequests(_) => "The site says too many downloads are coming from this device (429). What's downloaded so far is kept: use Retry in a few minutes.".to_string(),
        E::ConnectionLost => format!("No connection for {} minutes, so it paused. Resume continues it.", retry_for.as_secs().div_ceil(60)),
        other => return other.to_string(),
    };
    format!("{plain}\n{e}")
}

/// The size shown for a video downloaded as plain files (`run_video_direct`): the files already done (`before`) + the
/// current file's size from its server (`file_total`) + the later files' sizes from the lookup (`later`). The
/// picker's estimate (`planned`) is only used where a size is unknown, and never below what's known or downloaded.
/// Before 2026-11-30 the estimate always won: a too-low one (YouTube said 61.5 MB for a 91.2 MB file) made the row
/// show 100 % with the size growing with every byte.
fn video_total(done: u64, before: u64, file_total: Option<u64>, later: u64, later_unknown: bool, planned: Option<u64>) -> Option<u64> {
    match file_total {
        Some(t) => {
            let known = before + t + later;
            Some(if later_unknown { planned.map_or(known, |p| p.max(known)) } else { known }.max(done))
        }
        None => planned.map(|p| p.max(done)),
    }
}

#[cfg(test)]
mod video_total_tests {
    #[test]
    fn sizes_are_written_like_the_screens() {
        assert_eq!(super::size_text(44_438_324), "42.4 MB");
        assert_eq!(super::size_text(512), "512 B");
        assert_eq!(super::size_text(1536), "1.5 KB");
        assert_eq!(super::size_text(3 * 1024 * 1024 * 1024), "3.0 GB");
    }

    use super::video_total;
    const MB: u64 = 1_000_000;

    #[test]
    fn the_servers_size_wins_over_a_low_estimate() {
        // Owner's 360p video, 2026-11-30: YouTube estimated 61.5 MB, the server's file is 91.2 MB, 81 MB done.
        // Before the fix the row showed "81 MB, 100 %" and grew with every byte.
        assert_eq!(video_total(81 * MB, 0, Some(91_207_792), 0, false, Some(61_500_000)), Some(91_207_792));
    }

    #[test]
    fn video_and_sound_add_up() {
        // Video file done (40 MB), sound file 5 MB of 10 MB: one bar over both.
        assert_eq!(video_total(45 * MB, 40 * MB, Some(10 * MB), 0, false, Some(48 * MB)), Some(50 * MB));
        // While the video downloads, the sound file's size (from the picker) is added.
        assert_eq!(video_total(5 * MB, 0, Some(40 * MB), 10 * MB, false, Some(48 * MB)), Some(50 * MB));
    }

    #[test]
    fn the_estimate_helps_only_when_a_size_is_unknown() {
        // The server doesn't say the size: the picker's estimate, never below what's downloaded.
        assert_eq!(video_total(5 * MB, 0, None, 0, false, Some(48 * MB)), Some(48 * MB));
        assert_eq!(video_total(60 * MB, 0, None, 0, false, Some(48 * MB)), Some(60 * MB));
        // The sound file's size is unknown: the estimate covers it, but never below the real sizes known so far.
        assert_eq!(video_total(5 * MB, 0, Some(40 * MB), 0, true, Some(48 * MB)), Some(48 * MB));
        assert_eq!(video_total(5 * MB, 0, Some(40 * MB), 0, true, Some(30 * MB)), Some(40 * MB));
        assert_eq!(video_total(5 * MB, 0, None, 0, false, None), None);
    }
}
