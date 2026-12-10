# To do

Open items for WinDM-Mobile, newest first.

## Bugs
- **Test APKs won't install over the previous build** (reported 2026-12-10, build 100494990). The old app has to be
  uninstalled first, which also loses its downloads list and settings. *Parked: not being worked on yet.*
- **YouTube videos fail with 403** (Shorts work). The Quest app was bot-checked, and the Android app's links are
  refused for normal videos. Build 100495018 sends YouTube's visitor ID to get past the bot check; to be tested. If
  the Quest app is still bot-checked, next try: the iPhone app's HLS streams.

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
