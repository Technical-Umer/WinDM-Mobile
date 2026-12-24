# To do

Open items for WinDM for Android, newest first.

## Bugs
- **Test APKs won't install over the previous build** (reported 2026-12-10, build 100494990). The old app has to be
  uninstalled first, which also loses its downloads list and settings. *Parked: not being worked on yet.*
- ~~YouTube videos fail with 403~~: fixed in build 100495047 (asks as YouTube on Apple Vision Pro first).
- **Keep the YouTube app versions current.** YouTube changes which apps it lets through every few months, and yt-dlp
  updates its list (`yt_dlp/extractor/youtube/_base.py`). WinDM's list is built in, so it needs a new build each
  time. An option: read yt-dlp's current list at most once a day.

## Not yet tested on a phone
- In-app browser: catching a download (GoFile free link, a countdown host), cookies, magnets from a page
- Browser ad block, pop-up blocker and bookmarks (2026-12-25): blocking on real pages (the emulator's WebView
  couldn't render pages)
- Video sites (2026-12-24): X, Pinterest, Vimeo, Dailymotion, Streamable links; Download video in the browser on
  Reddit, Instagram, TikTok and Facebook (separate picture and sound files joined)
- Show in folder (new order: Files app, then Samsung My Files)
- Choosing a download folder (scoped storage rework)
- Downloads with the screen off for 30–60 minutes (doze)
- The proxy password after restarting the app
- Downloads on Android 14 or newer (user-initiated data transfer jobs)

## Decisions needed
- A release signing key (test builds use a test key).
- How Android version numbers should work.
