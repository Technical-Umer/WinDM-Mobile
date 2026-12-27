<p align="center">
  <img src="docs/images/logo.png" width="96" alt="WinDM logo">
</p>

<h1 align="center">WinDM</h1>

<p align="center">A fast download manager for Android: files, YouTube videos, file hosts and torrents in one list. No accounts,
no ads, nothing to set up.</p>

<p align="center"><a href="../../raw/main/apk/WinDM.apk">Download the APK</a> · Free and open source · Android 7 and newer</p>

WinDM for Android is the phone version of [WinDM](https://github.com/hsn00007/WinDM) for Windows: the same download engine, a phone
layout with a bottom bar, and Android's own share sheet, notifications and files apps. It isn't in the Play Store yet.

## What it does

- **Downloads files from direct links**, Google Drive, Pixeldrain and GoFile (with a premium token). Each download
  uses several connections and can be paused and resumed. There are speed limits.
- **Downloads videos from YouTube, X, Pinterest, Vimeo, Dailymotion and Streamable.** Paste or share a post's
  link: WinDM reads the site itself and joins the video and sound on the phone.
- **Reddit, Instagram, Facebook, TikTok and other sites through WinDM's browser.** Play the video, then tap
  **Download video**.
- **Torrents and magnet links.** You can pick which files you want, and see the trackers and peers.
- **Site grabber.** It lists the files a page links to, grabs the page's SVGs, or saves the page as HTML.
- **Its own browser** for file hosts' countdown pages: it catches downloads, has an ad blocker and pop-up blocker,
  and keeps bookmarks.
- **Share › WinDM** from any app (browser, YouTube, …). Magnet links and `.torrent` files open in WinDM too.
- **Keeps going in the background.** A "Downloading…" notification shows the progress and has **Pause all**. On
  Android 14 and newer, a download you start has no daily time limit.

**Not supported (yet):** playlists, Spotify, and videos protected with DRM (Netflix and the like).

## Install

1. Download the latest test build, [`apk/WinDM.apk`](../../raw/main/apk/WinDM.apk) (arm64, Android 7 and newer).
   Each new build replaces this file.
2. Open it on your phone. Android asks to allow installing apps from your browser or files app: allow it once.
3. Test builds are signed with a test key. If an install fails with "App not installed", uninstall the older WinDM
   first.

## Permissions

| Permission | Why |
|---|---|
| Notifications | The "Downloading…" notification, and "Download finished / failed" while WinDM isn't on screen |
| Storage (Android 10 and older only) | Saving into the Download folder. Newer Android lets WinDM save there without asking |
| Run in the background (foreground service, data transfer jobs) | Keeps downloads running while you use other apps |

WinDM doesn't ask for **All files access**. It saves into **Download/WinDM** (or another folder inside Download that
you choose in Settings).

## Privacy

WinDM has no accounts and sends nothing to its developers. It only connects to the sites you download from.

- The cookies a download needs and your proxy login are encrypted with a key kept in the phone's Android Keystore, so
  they can't be read off the phone.
- Links you share to WinDM stay on the phone.
- There is no update check.

## Build it yourself

See [docs/BUILDING.md](docs/BUILDING.md). The [Android build](.github/workflows/android.yml) workflow builds an
unsigned APK for every pull request.

## Project layout

| Folder | What it is |
|---|---|
| `windm/` | The app: [Tauri 2](https://v2.tauri.app) + React + TypeScript (`src/`), Rust (`src-tauri/`) |
| `windm/src-tauri/gen/android/` | The Android shell (Kotlin): the download service and jobs, sharing, opening files, the Keystore |
| `windm-core/` | The download engine: segmented, resumable HTTP, HLS and DASH, the speed limiter |

## Contributing

Bug reports and ideas are welcome in [Issues](../../issues). See [CONTRIBUTING.md](CONTRIBUTING.md) and, for security
problems, [SECURITY.md](SECURITY.md).

## Licence

WinDM for Android is released under the [MIT licence](LICENSE). It is based on
[WinDM](https://github.com/hsn00007/WinDM) (MIT) and built on open-source libraries listed with their licences in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Thanks to [Animate UI](https://animate-ui.com) for the switches,
menus and dialogs, and [Hugeicons](https://hugeicons.com) (MIT) for the icons.
