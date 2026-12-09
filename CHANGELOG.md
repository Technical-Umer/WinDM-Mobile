# Changelog

All notable changes to **WinDM-Mobile** are documented in this file.

## [Unreleased] - 2026-12-09

### Fixed
- Fixed `.torrent` file picking on Android (`content://` URIs returning `os error 2`) by adding `MainActivity.readContentUri` (`contentResolver.openInputStream`) and `read_content_uri` in `windm/src-tauri/src/torrent.rs` for both `inspect` and `add`.
- Removed remaining `ensure_tools` / `yt-dlp` fallback calls on Android (`engine/runners.rs`, `commands/media.rs`, `tools.rs`, `control.rs`, `media.rs`) so YouTube downloads run directly via InnerTube + `windm_core` without triggering `"Install yt-dlp and put it on PATH"`.
- Fixed YouTube HTTP 400 error on Android by updating InnerTube clients to `ANDROID 20.10.38` and `IOS 20.10.4` with matching `User-Agent` headers in `windm/src-tauri/src/media.rs`.
- Added adaptive video/audio stream selection and native on-device MP4+M4A muxing (`MainActivity.muxMp4` via Android `MediaExtractor` + `MediaMuxer` and JNI in `media.rs` / `engine/runners.rs`) so YouTube Shorts and adaptive videos download without `ffmpeg`.

### Added
- Added Android in-app **Choose folder** browser (`windm/src/FolderPicker.tsx`, `api.listDirs` in `windm/src/api.ts`, `list_dirs` / `create_dir` Tauri commands in `commands/tasks.rs`) and Android 11+ `MANAGE_EXTERNAL_STORAGE` prompt in `MainActivity.kt`, fixing the `Browse` button across Settings, Torrents, and Site Grabber.
- Added pure-Rust YouTube & Shorts InnerTube extractor (`youtube_video_id` / `youtube_innertube_json` in `windm/src-tauri/src/media.rs`) with direct single-stream progressive MP4 / audio download in `engine/runners.rs`, removing the desktop `yt-dlp` / `ffmpeg` requirement on Android.
- Added Android back-button / gesture navigation (`OnBackPressedCallback` in `MainActivity.kt` + `window.__windmHandleBack` in `App.tsx` and `BottomNav.tsx`) so pressing Back closes open sheets/dialogs/menus or returns from sub-screens (Error log, Settings, Scheduler, Site grabber sub-views) to the main screens before backgrounding the app.
- Wired Android `app_data_dir()` and `app_cache_dir()` at startup (`windm/src-tauri/src/lib.rs`, `engine/mod.rs`, `windm-core/src/ipc.rs`) and defaulted Android downloads to `/storage/emulated/0/Download/WinDM`.
- Added Android storage & notification permissions (`READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `MANAGE_EXTERNAL_STORAGE`, `POST_NOTIFICATIONS`, `requestLegacyExternalStorage`) in `AndroidManifest.xml`.
- Enabled `librqbit` torrent & persistent DHT on Android (`windm/src-tauri/src/torrent.rs` explicit `DhtPersistenceConfig` path in app data dir).

### Changed
- Enabled free download path editing in `windm/src/settings.tsx` (`Enter`/`onBlur`) and guarded desktop-only file pickers in `torrents.tsx` and `gifs.tsx`.
- Removed Windows-only and non-Android options when running on Android (`settings.tsx`, `scheduler.tsx`, `downloadwindow.tsx`, `MobileWindowHost.tsx`, `fileinfo.tsx`, `grabber.tsx`, `sitegrabber.tsx`, `svggrabber.tsx`) while keeping desktop UI intact.

## [Unreleased] - 2026-12-08

### Fixed
- Fixed `.torrent` file picking on Android (`content://` URIs returning `os error 2`) by adding `MainActivity.readContentUri` (`contentResolver.openInputStream`) and `read_content_uri` in `windm/src-tauri/src/torrent.rs` for both `inspect` and `add`.
- Removed remaining `ensure_tools` / `yt-dlp` fallback calls on Android (`engine/runners.rs`, `commands/media.rs`, `tools.rs`, `control.rs`, `media.rs`) so YouTube downloads run directly via InnerTube + `windm_core` without triggering `"Install yt-dlp and put it on PATH"`.
- Fixed YouTube HTTP 400 error on Android by updating InnerTube clients to `ANDROID 20.10.38` and `IOS 20.10.4` with matching `User-Agent` headers in `windm/src-tauri/src/media.rs`.
- Added adaptive video/audio stream selection and native on-device MP4+M4A muxing (`MainActivity.muxMp4` via Android `MediaExtractor` + `MediaMuxer` and JNI in `media.rs` / `engine/runners.rs`) so YouTube Shorts and adaptive videos download without `ffmpeg`.

### Added
- Added responsive mobile shell & navigation (`windm/src/responsive.ts`, `windm/src/BottomNav.tsx`, `windm/src/MobileWindowHost.tsx`) converting the desktop sidebar into a mobile bottom navigation bar on narrow viewports (`< 768px` / Android `< 960px`) and routing small windows in-app.
- Added mobile-responsive layouts, touch-friendly controls, and responsive dialogs/sheets/cards/tables across primary views (`App.tsx`, `downloader.tsx`, `torrents.tsx`, `sitegrabber.tsx`, `grabber.tsx`, `settings.tsx`, `scheduler.tsx`, `search.tsx`, `speedpanel.tsx`, `torrentpanel.tsx`, `ui/*`).
- Added IME keyboard inset handling and light/dark system bar icon contrast in `MainActivity.kt`.
- Added Playwright responsive verification suite (`windm/tests/verify-responsive.mjs`).

## [Unreleased] - 2026-12-07

### Fixed
- Fixed `.torrent` file picking on Android (`content://` URIs returning `os error 2`) by adding `MainActivity.readContentUri` (`contentResolver.openInputStream`) and `read_content_uri` in `windm/src-tauri/src/torrent.rs` for both `inspect` and `add`.
- Removed remaining `ensure_tools` / `yt-dlp` fallback calls on Android (`engine/runners.rs`, `commands/media.rs`, `tools.rs`, `control.rs`, `media.rs`) so YouTube downloads run directly via InnerTube + `windm_core` without triggering `"Install yt-dlp and put it on PATH"`.
- Fixed YouTube HTTP 400 error on Android by updating InnerTube clients to `ANDROID 20.10.38` and `IOS 20.10.4` with matching `User-Agent` headers in `windm/src-tauri/src/media.rs`.
- Added adaptive video/audio stream selection and native on-device MP4+M4A muxing (`MainActivity.muxMp4` via Android `MediaExtractor` + `MediaMuxer` and JNI in `media.rs` / `engine/runners.rs`) so YouTube Shorts and adaptive videos download without `ffmpeg`.

### Added
- Initialized Tauri v2 Android project (`windm/src-tauri/gen/android`) via `tauri android init`.
- Added `[lib]` crate target (`windm_lib`, `cdylib`/`staticlib`/`rlib`) in `windm/src-tauri/Cargo.toml` and `#[cfg_attr(mobile, tauri::mobile_entry_point)] pub fn run()` in `windm/src-tauri/src/lib.rs`.
- Verified first Android `arm64-v8a` debug APK build (`app-arm64-debug.apk`).

### Fixed
- Applied Android `WindowInsetsCompat` (`systemBars` + `displayCutout`) padding in `MainActivity.kt` and added `viewport-fit=cover` in `windm/index.html` so the app no longer draws behind the mobile status bar and navigation bar.

### Changed
- Moved desktop-only dependencies (`tauri` `tray-icon` feature, `tauri-plugin-single-instance`, `tauri-plugin-updater`) under `[target.'cfg(not(any(target_os = "android", target_os = "ios")))'.dependencies]` in `windm/src-tauri/Cargo.toml`.
- Gated desktop-only APIs (`tauri::menu`, `tauri::tray`, `tauri_plugin_single_instance`, `tauri_plugin_updater`, and desktop window builder/control methods) behind `#[cfg(desktop)]` in `windm/src-tauri/src/lib.rs` and `windm/src-tauri/src/appupdate.rs`.
- Gated Windows `CommandExt::creation_flags` behind `#[cfg(windows)]` in `windm/src-tauri/src/appupdate.rs`.
