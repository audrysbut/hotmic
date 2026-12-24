#!/usr/bin/env bash
# Build the debug APK inside Docker — no Android SDK/JDK on the host (repo rule).
# Image pinned by digest; override with HOTMIC_ANDROID_IMAGE if needed.
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE="${HOTMIC_ANDROID_IMAGE:-ghcr.io/cirruslabs/android-sdk@sha256:c724009e305b4607157287624033ab97f319af44c244bfc9f73b6293f3bb01b9}"

docker run --rm \
  -v "$(cd ../.. && pwd)":/workspace \
  -w /workspace/apps/android \
  -v hotmic-gradle-cache:/root/.gradle \
  -v hotmic-android-home:/root/.android \
  "$IMAGE" \
  bash -c "./gradlew --no-daemon assembleDebug && chown -R $(id -u):$(id -g) .gradle app/build"

echo "APK → apps/android/app/build/outputs/apk/debug/app-debug.apk"
