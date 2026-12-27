# Test APK

`WinDM.apk` is the latest test build of WinDM for Android:

- **Phones:** arm64 (64-bit ARM), Android 7 and newer.
- **Version:** 1.9.41, versionCode 100519664, built 2026-12-28.
- **App ID:** `app.windm` since 2026-12-24 (it was `app.windm.desktop`). Android sees that as a new app: uninstall the old WinDM once.
- **Signing:** signed with a test key (CN=WinDM test). It installs over earlier test builds. A build signed with
  another key (a release build) needs this one uninstalled first.
- **SHA-256:** `d8ab4808c9292854c9bf44e64ea8484bca829a5a3e3fcc0b800d14c7cd8cccae`

Each new test build replaces the file. Build one yourself with `windm/tools/android-test-apk.sh`
(see [docs/BUILDING.md](../docs/BUILDING.md)).
