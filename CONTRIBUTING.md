# Contributing to WinDM for Android

Thanks for helping. WinDM is a small project with one maintainer, so please keep these in mind:

- **Bugs:** open an [issue](../../issues/new/choose) with the WinDM version (Settings › About), what you did, what you
  expected and what happened. The Error log (More › Error log in WinDM) often has the exact message.
- **Ideas:** open an issue first and describe the problem it solves, before writing code.
- **Pull requests:** keep each one to one change, run the tests (`docs/BUILDING.md`), and describe how you checked it.
  Small, focused changes are much easier to review.
- **Android changes:** also build the APK (`docs/BUILDING.md`, "The Android app") and check the phone layout with
  `npm run test:responsive` in `windm/`. Say which phone and Android version you tried it on. Code that only runs on
  Android (`#[cfg(target_os = "android")]`) can't be tested on a PC, so keep its logic in plain functions that have
  tests, as `android.rs` does.

What WinDM will not add: accounts, sign-ins to WinDM itself, ads, tracking, or anything that downloads DRM-protected
video.

By contributing you agree that your contribution is released under the [MIT licence](LICENSE).
