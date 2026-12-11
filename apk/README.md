# Test APK

`WinDM-Mobile-test.apk` is the latest test build of WinDM for Android:

- **Phones:** arm64 (64-bit ARM), Android 7 and newer.
- **Version:** 1.9.41, versionCode 100496548, built 2026-12-11.
- **Signing:** signed with a test key (CN=WinDM test). It installs over earlier test builds. A build signed with
  another key (a release build) needs this one uninstalled first.
- **SHA-256:** `ac4280c544965fea3f0a3ee2304855a02e5ebda9308ae7b9ad781c93cf1f0600`

Each new test build replaces the file. Build one yourself with `windm/tools/android-test-apk.sh`
(see [docs/BUILDING.md](../docs/BUILDING.md)).
