#!/usr/bin/env bash
# Build the APK in Docker — no SDK/JDK on the host (repo rule).
#   scripts/build.sh           → debug APK  (loads the LAN dev server)
#   scripts/build.sh release   → release APK (loads the deployed site) —
#                                this is what goes into GitHub Releases.
# Image pinned by digest; override with HOTMIC_ANDROID_IMAGE if needed.
set -euo pipefail
cd "$(dirname "$0")/.."

TYPE="${1:-debug}"
case "$TYPE" in
  debug|release) ;;
  *) echo "usage: $0 [debug|release]" >&2; exit 1 ;;
esac

IMAGE="${HOTMIC_ANDROID_IMAGE:-ghcr.io/cirruslabs/android-sdk@sha256:c724009e305b4607157287624033ab97f319af44c244bfc9f73b6293f3bb01b9}"

docker run --rm \
  -v "$(cd ../.. && pwd)":/workspace \
  -w /workspace/apps/android \
  -v hotmic-gradle-cache:/root/.gradle \
  -v hotmic-android-home:/root/.android \
  "$IMAGE" \
  bash -c "./gradlew --no-daemon assemble${TYPE^} && chown -R $(id -u):$(id -g) .gradle app/build"

if [ "$TYPE" = "release" ]; then
  echo "APK → apps/android/app/build/outputs/apk/release/app-release.apk"
else
  echo "APK → apps/android/app/build/outputs/apk/debug/app-debug.apk"
fi
