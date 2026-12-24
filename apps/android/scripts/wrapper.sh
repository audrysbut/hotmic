#!/usr/bin/env bash
# One-time (or when upgrading Gradle): generate the Gradle wrapper.
# gradle/wrapper/gradle-wrapper.jar is a committed binary — regenerate it
# with this script, never hand-edit.
set -euo pipefail
cd "$(dirname "$0")/.."

docker run --rm \
  -v "$(cd ../.. && pwd)":/workspace \
  -w /workspace/apps/android \
  -v hotmic-gradle-cache:/root/.gradle \
  gradle:8.9-jdk17 \
  gradle wrapper --gradle-version 8.9 --distribution-type bin

# The container runs as root — hand the generated files back to the caller.
docker run --rm \
  -v "$(cd ../.. && pwd)/apps/android":/x \
  gradle:8.9-jdk17 \
  chown -R "$(id -u):$(id -g)" /x
