# Test APK

`WinDM.apk` is the latest test build of WinDM for Android:

- **Phones:** arm64 (64-bit ARM), Android 7 and newer.
- **Version:** 1.9.41, versionCode 100526874, built 2027-01-01.
- **App ID:** `app.windm` since 2026-12-24 (it was `app.windm.desktop`). Android sees that as a new app: uninstall the old WinDM once.
- **Signing:** signed with a test key (CN=WinDM test). It installs over earlier test builds. A build signed with
  another key (a release build) needs this one uninstalled first.
- **SHA-256:** `6d07b85ce96d33e25855ff84a072e0a634c8fc1227fca760687eb7441226b42a`

Each new test build replaces the file. Build one yourself with `windm/tools/android-test-apk.sh`
(see [docs/BUILDING.md](../docs/BUILDING.md)).
