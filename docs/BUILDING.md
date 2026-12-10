# Building WinDM from source

WinDM builds on Windows 10 / 11 (x64).

## What you need

- [Rust](https://www.rust-lang.org/tools/install) (stable, MSVC toolchain)
- [Node.js](https://nodejs.org) 20 or newer
- [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) and WebView2 (already on
  Windows 11) — see [Tauri's prerequisites](https://v2.tauri.app/start/prerequisites/)

## First: the browser helper

The app bundles the small browser helper (`windm-nmhost.exe`) and expects it in
`target\x86_64-pc-windows-gnu\release\`. Build it once (and again when `windm-nmhost/` changes), from the repository
root in PowerShell:

```powershell
cargo build --release -p windm-nmhost; New-Item -ItemType Directory -Force target\x86_64-pc-windows-gnu\release | Out-Null; Copy-Item target\release\windm-nmhost.exe target\x86_64-pc-windows-gnu\release\
```

## Run it while developing

```powershell
cd windm
npm install
npx tauri dev
```

## Run the tests

```powershell
cargo test -p windm-core
cargo test -p windm --lib
```

## Build the installer

After the browser helper (above), from the repository root, in PowerShell:

```powershell
cd windm; npm install; npm run build; npx tauri build; cd ..
```

That makes the plain installer `target\release\bundle\nsis\WinDM_<version>_x64-setup.exe`. To wrap it in the small
setup window (`WinDM-Setup.exe`):

```powershell
$env:WINDM_INSTALLER = "$PWD\target\release\bundle\nsis\WinDM_<version>_x64-setup.exe"; cargo build --release -p windm-setup
```

The result is `target\release\WinDM-Setup.exe`.

## The browser add-on

`extension-chrome/` is the add-on as it ships; the installer copies it next to WinDM. To try changes, load the folder
with **Load unpacked** in `edge://extensions` or `chrome://extensions` (Developer mode on).

## The Android app

Builds on Linux, macOS or Windows. You need, besides Rust and Node.js:

- JDK 17 or newer, and the Android SDK with `platforms;android-37.0`, `build-tools;37.0.0` and the NDK
  (`ndk;30.0.16248370`), e.g. through Android Studio or `sdkmanager`
- the Rust target: `rustup target add aarch64-linux-android`
- `ANDROID_HOME` pointing at the SDK and `NDK_HOME` at the NDK

```bash
cd windm
npm install
npx tauri android build --target aarch64 --apk
```

That makes `windm/src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk`.
Sign it before installing (`zipalign`, then `apksigner sign` with your key), or build a debug APK with `--debug`
(much larger: it keeps the debug symbols). `npx tauri android dev` runs it on a connected phone while you develop.
For test builds to install over each other, use `windm/tools/android-test-apk.sh` (signs with your test key and
raises the versionCode on every build): `KEYSTORE=… KEY_PASS=… windm/tools/android-test-apk.sh`.

The layout check for phone and desktop sizes: `cd windm && npm run build && npm run test:responsive` (set
`CHROME_PATH` if it doesn't find Chrome or Chromium).
The [Android build](../.github/workflows/android.yml) workflow does the same on GitHub and keeps the unsigned APK.
