#!/usr/bin/env bash
# Builds a signed arm64 test APK that installs over the previous test build.
#
# Every build gets a higher versionCode (100,000,000 + minutes since 2026-01-01), so Android treats it as an update.
# With the same versionCode on every build, some phones' installers sat on "Installing…" until the old app was
# removed (device test 2026-12-10). Test builds are signed with your own test key; a release build (other key, the
# normal versionCode) needs the test build uninstalled first.
#
# Usage: KEYSTORE=path/to/test.keystore KEY_PASS=… tools/android-test-apk.sh [out.apk]
# Needs ANDROID_HOME, NDK_HOME and the Rust target aarch64-linux-android (docs/BUILDING.md).
# TARGET=x86_64 builds for an x86_64 emulator instead (Rust target x86_64-linux-android); phones need the default.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${KEYSTORE:?set KEYSTORE to your test keystore (keytool -genkeypair …)}"
: "${KEY_PASS:?set KEY_PASS to its password}"
OUT="${1:-WinDM.apk}"
BT="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)"
CODE=$(( 100000000 + ( $(date -u +%s) - $(date -u -d 2026-01-01 +%s) ) / 60 ))
npx tauri android build --target "${TARGET:-aarch64}" --apk --config "{\"bundle\":{\"android\":{\"versionCode\":$CODE}}}"
APK=src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk
TMP="$(mktemp -d)"
"$BT/zipalign" -f -p 4 "$APK" "$TMP/aligned.apk"
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass "pass:$KEY_PASS" --key-pass "pass:$KEY_PASS" --out "$OUT" "$TMP/aligned.apk"
rm -rf "$TMP" "$OUT.idsig"
echo "Built $OUT (versionCode $CODE)"
