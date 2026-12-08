# Changelog

All notable changes to **WinDM-Mobile** are documented in this file.

## [Unreleased] - 2026-12-07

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
