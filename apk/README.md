# Test APK

`WinDM-Mobile-test.apk` is the latest test build of WinDM for Android:

- **Phones:** arm64 (64-bit ARM), Android 7 and newer.
- **Version:** 1.9.41, versionCode 100496449, built 2026-12-11.
- **Signing:** signed with a test key (CN=WinDM test). It installs over earlier test builds. A build signed with
  another key (a release build) needs this one uninstalled first.
- **SHA-256:** `f132e7ebf96a6c8a822003459a8b365d58369fe96c55690cf59975cd5237d6ee`

Each new test build replaces the file. Build one yourself with `windm/tools/android-test-apk.sh`
(see [docs/BUILDING.md](../docs/BUILDING.md)).
