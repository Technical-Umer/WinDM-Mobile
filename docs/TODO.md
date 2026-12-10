# To do

Open items for WinDM-Mobile, newest first.

## Bugs
- **Test APKs won't install over the previous build** (reported 2026-12-10, build 100494990). The old app has to be
  uninstalled first, which also loses its downloads list and settings. *Parked: not being worked on yet.*
- **YouTube videos fail with 403** (Shorts work). The Android, iOS and Quest apps' links need a PO token now.
  Build 100495047 asks as YouTube on Apple Vision Pro first (yt-dlp's only client without JavaScript); to be tested.
- **Keep the YouTube app versions current.** YouTube changes which apps it lets through every few months, and yt-dlp
  updates its list (`yt_dlp/extractor/youtube/_base.py`). WinDM's list is built in, so it needs a new build each
  time. An option: read yt-dlp's current list at most once a day.

## Not yet tested on a phone
- Show in folder (new order: Files app, then Samsung My Files)
- Choosing a download folder (scoped storage rework)
- Downloads with the screen off for 30–60 minutes (doze)
- The proxy password after restarting the app
- Downloads on Android 14 or newer (user-initiated data transfer jobs)

## Decisions needed
- The app ID is still `app.windm.desktop`. It can't change after publishing.
- A release signing key (test builds use a test key).
- How Android version numbers should work.
