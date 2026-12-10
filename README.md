<p align="center">
  <img src="docs/images/readme-hero.png" width="100%" alt="WinDM: Download anything, from anywhere. Files, videos, music and torrents in one fast queue. No accounts, no ads, nothing to set up.">
</p>

<p align="center">
  <a href="https://github.com/hsn00007/WinDM/releases/latest/download/WinDM-Setup.exe"><img src="docs/images/btn-download-windows.png" height="48" alt="Download for Windows"></a>
</p>

<p align="center">Free and open source · For Windows 11 · <a href="#download">All versions</a></p>

<br>

<p align="center">
  <img src="docs/images/readme-sites.png" width="100%" alt="Paste a link. That's it. Videos and music from YouTube, X, Instagram, Reddit, Facebook, TikTok, Twitch, Spotify and many more.">
</p>

<p align="center">
  <img src="docs/images/readme-features.png" width="100%" alt="Everything in one app: video or audio, see the speed, torrents, grab a website, edit SVG, songs with covers, custom themes, sounds and moving icons, scheduler.">
</p>

## WinDM on Android

This repository (**WinDM-Mobile**) is WinDM brought to Android phones: the same engine, a phone layout with a
bottom bar, and Android's own share sheet, notifications and files apps. It isn't in the Play Store yet. The
[Android build](.github/workflows/android.yml) makes an unsigned APK, and [docs/BUILDING.md](docs/BUILDING.md) shows how
to build and sign one yourself.

**What it does on Android**

- Downloads files from direct links, with the same segmented, resumable engine as on Windows.
- Downloads YouTube videos and Shorts. It reads YouTube itself, so it needs no yt-dlp or FFmpeg, and it joins the
  video and sound on the phone.
- Torrents and magnet links.
- The Site grabber: a page's files, its SVGs, and the page saved as HTML.
- **Share › WinDM** from any app, and opening magnet links and `.torrent` files with WinDM.
- Keeps downloading in the background, with a "Downloading…" notification and **Pause all** on it.

**Not on Android (yet)**: videos from other sites, playlists and Spotify (these need yt-dlp, which the Windows app
uses), the browser add-on, GIFs & stickers, and saving a page as a picture or PDF (these need Microsoft Edge).

**Permissions it asks for**

- Notifications: for the "Downloading…" notification and to say when a download finishes or fails.
- On Android 10 and older only: storage, to save into the Download folder. Newer Android lets WinDM save there without
  asking. WinDM doesn't ask for "All files access". It saves into **Download** and folders inside it.

## Install

<p align="center">
  <img src="docs/images/readme-windows-warning.png" width="100%" alt="Windows will warn you. That's expected. WinDM isn't code-signed yet. Step 1: click More info. Step 2: click Run anyway.">
</p>

1. Download **WinDM-Setup.exe** below and run it.
2. Windows says "Windows protected your PC": click **More info**, then **Run anyway**. WinDM isn't code-signed yet, so
   Windows doesn't know who made it.
3. The setup installs WinDM, connects the browser helper and starts WinDM.

### Add it to your browser

<p align="center">
  <img src="docs/images/readme-browser-addon.png" width="100%" alt="Add it to your browser: 1. In WinDM, Settings › Browser › Open folder. 2. In Edge, open edge://extensions and turn on Developer mode. 3. Click Load unpacked and pick that folder.">
</p>

1. In WinDM: **Settings › Browser › Open folder**.
2. In Edge open `edge://extensions` (Chrome: `chrome://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and pick that folder.

To remove WinDM: **Windows Settings › Apps › Installed apps › WinDM**. Your downloaded files stay where they are.

## Download

The newest version is at the top. WinDM 1.9.30 and newer update themselves.

| Version | What's new | Released | |
|---|---|---|---|
| **WinDM 1.9.41** (latest) | Windows open at their final size; new windows no longer open on top of each other | 4&nbsp;Dec&nbsp;2026 | [<img src="docs/images/btn-download-latest.png" height="33" alt="Download WinDM 1.9.41">](https://github.com/hsn00007/WinDM/releases/download/v1.9.41/WinDM-Setup.exe) |
| **WinDM 1.9.40** | Download video works on many more sites | 3&nbsp;Dec&nbsp;2026 | [<img src="docs/images/btn-download.png" height="35" alt="Download WinDM 1.9.40">](https://github.com/hsn00007/WinDM/releases/download/v1.9.40/WinDM-Setup.exe) |
| **WinDM 1.9.37** | Clear messages instead of an empty window | 1&nbsp;Dec&nbsp;2026 | [<img src="docs/images/btn-download.png" height="35" alt="Download WinDM 1.9.37">](https://github.com/hsn00007/WinDM/releases/download/v1.9.37/WinDM-Setup.exe) |
| **WinDM 1.9.36** | Installs on any Windows PC; video tools no longer start over | 1&nbsp;Dec&nbsp;2026 | [<img src="docs/images/btn-download.png" height="35" alt="Download WinDM 1.9.36">](https://github.com/hsn00007/WinDM/releases/download/v1.9.36/WinDM-Setup.exe) |

[All versions →](../../releases)

## Privacy

WinDM has no accounts and sends nothing to its developers. For a download your browser hands over, the add-on gives
WinDM that site's cookies, referrer and browser name, so the file downloads the way it would in the browser; WinDM
keeps them encrypted with that download (Windows DPAPI) and deletes them when it's done.

Once a day WinDM asks this repository's latest release whether there's a new version (a plain download of
`latest.json` from GitHub; nothing about you is sent). Updates are signed, and WinDM installs only a file whose
signature matches.

**On Android**: the cookies a download needs and the proxy login are encrypted with a key kept in the phone's Android
Keystore, so they can't be read off the phone. Nothing is sent to the developers; the Android app has no update check.
Links you share to WinDM stay on the phone.

## Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

- Only WinDM's own programs are signed (`WinDM-Setup.exe` and the installer it contains), built by this repository's
  [release build](.github/workflows/release.yml) on GitHub from the code you see here. Nothing built on a personal PC is
  signed, and no other project's files are signed with WinDM's certificate.
- **Committers and reviewers:** [hsn00007](https://github.com/hsn00007). A change from anyone else is reviewed by a
  committer before it is merged.
- **Approvers:** [hsn00007](https://github.com/hsn00007). Every release is approved by hand before it is signed.
- **Privacy:** this program will not transfer any information to other networked systems unless specifically requested
  by the user or the person installing or operating it (see [Privacy](#privacy) for the downloads you start and the
  daily update check).

## Project layout

| Folder | What it is |
|---|---|
| `windm/` | The app: [Tauri 2](https://v2.tauri.app) + React + TypeScript (`src/`), Rust backend (`src-tauri/`) |
| `windm/src-tauri/gen/android/` | The Android app's shell (Kotlin): the download service, sharing, opening files, the Keystore |
| `windm-core/` | The download engine: segmented, resumable HTTP, speed limiter, local control port |
| `windm-nmhost/` | Native-messaging helper between the browser add-on and the running app |
| `windm-setup/` | The small setup window (`WinDM-Setup.exe`) that runs the installer |
| `extension-chrome/` | The browser add-on (Manifest V3, Edge and Chrome) |

Build it yourself: [docs/BUILDING.md](docs/BUILDING.md).

## Contributing

Bug reports and ideas are welcome in [Issues](../../issues). See [CONTRIBUTING.md](CONTRIBUTING.md) and, for security
problems, [SECURITY.md](SECURITY.md).

## Licence

WinDM is released under the [MIT licence](LICENSE). It is built on open-source libraries listed with their licences
in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Thanks to [Animate UI](https://animate-ui.com) for WinDM's switches, menus, dialogs and pop-ups. Site logos on this
page: [Simple Icons](https://simpleicons.org) (CC0); icons: [Hugeicons](https://hugeicons.com) free set (MIT).
