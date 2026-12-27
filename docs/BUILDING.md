# Building WinDM for Android from source

Builds on Linux, macOS or Windows.

## What you need

- [Rust](https://www.rust-lang.org/tools/install) (stable) and the Android target:
  `rustup target add aarch64-linux-android`
- [Node.js](https://nodejs.org) 20 or newer
- JDK 17 or newer
- The Android SDK with `platforms;android-37.0`, `build-tools;37.0.0` and the NDK (`ndk;30.0.16248370`), through
  Android Studio or `sdkmanager`
- `ANDROID_HOME` pointing at the SDK, and `NDK_HOME` at the NDK

See also [Tauri's Android prerequisites](https://v2.tauri.app/start/prerequisites/#android).

## Run it on your phone while developing

Turn on USB debugging on the phone, plug it in, then:

```bash
cd windm
npm install
npx tauri android dev
```

## Build an APK

```bash
cd windm
npm install
npx tauri android build --target aarch64 --apk
```

That makes `windm/src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk`.
Sign it before installing: run `zipalign`, then `apksigner sign` with your key. Or build a debug APK with `--debug`,
which is much larger because it keeps the debug symbols.

**Test builds that install over each other:** `windm/tools/android-test-apk.sh` signs with your test key and raises
the versionCode on every build:

```bash
KEYSTORE=path/to/test.keystore KEY_PASS=… windm/tools/android-test-apk.sh
```

For an x86_64 emulator, add `TARGET=x86_64` (needs the Rust target `x86_64-linux-android`). Phones need the default
(arm64).

Make a test key once with
`keytool -genkeypair -keystore test.keystore -alias test -keyalg RSA -keysize 2048 -validity 3650`. Keep it: a build
signed with a different key won't install over the old one.

## Run the tests

```bash
cargo test -p windm-core
cargo test -p windm --lib
```

On Linux the second one needs the WebKitGTK development packages that Tauri uses (Ubuntu:
`libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev librsvg2-dev`).

Code that only runs on Android (`#[cfg(target_os = "android")]`) is compiled by the APK build, not by these tests, so
keep its logic in plain functions that are tested on every platform (see `windm/src-tauri/src/android.rs`).

**The layout check** at phone, landscape and tablet sizes, in a headless Chromium:

```bash
cd windm
npm run build
npm run test:responsive
```

Set `CHROME_PATH` if it doesn't find Chrome or Chromium.

The [Android build](../.github/workflows/android.yml) and [Tests](../.github/workflows/ci.yml) workflows do the same on
GitHub for every pull request.
