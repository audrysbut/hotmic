#!/usr/bin/env bash
# Install the debug APK on whatever device adb can see — USB-plugged or
# Wi-Fi-paired — using the Docker-only adb helper (no SDK on the host).
# MIUI-safe: pushes the file and installs with `pm install`, because Xiaomi
# blocks plain `adb install` behind the "Install via USB" 24h gate.
set -euo pipefail
cd "$(dirname "$0")/../.."

APK="apps/android/app/build/outputs/apk/debug/app-debug.apk"
[ -f "$APK" ] || { echo "APK not found — run: bun run android:build first" >&2; exit 1; }

# Create the helper container on first use (shares the host USB bus).
if ! docker ps --format '{{.Names}}' | grep -qx hotmic-adb; then
  docker rm -f hotmic-adb >/dev/null 2>&1 || true
  docker run -d --name hotmic-adb \
    -v /dev/bus/usb:/dev/bus/usb \
    --entrypoint sleep \
    budtmo/docker-android:emulator_14.0 infinity >/dev/null
  echo "started helper container 'hotmic-adb'"
fi

echo "== devices =="
docker exec hotmic-adb adb devices
# Empty list? A host-side adb server may own the USB interface — stop it
# (adb kill-server where it runs). For Wi-Fi pairing steps see AGENTS.md
# → "Installing the APK on a real device".

docker cp "$APK" hotmic-adb:/tmp/hotmic.apk
docker exec hotmic-adb adb push /tmp/hotmic.apk /data/local/tmp/hotmic.apk
docker exec hotmic-adb adb shell pm install -r /data/local/tmp/hotmic.apk

echo "installed. Launch with:"
echo "  docker exec hotmic-adb adb shell am start -n com.hotmic.app/.MainActivity"
