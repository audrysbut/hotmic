import { execSync } from "node:child_process";
import * as path from "node:path";

const ANDROID_IMAGE =
  "ghcr.io/cirruslabs/android-sdk@sha256:c724009e305b4607157287624033ab97f319af44c244bfc9f73b6293f3bb01b9";

export async function ensureApk(): Promise<string> {
  const repoRoot = path.resolve("..");
  const apkPath = path.resolve(
    repoRoot,
    "apps/android/app/build/outputs/apk/debug/app-debug.apk",
  );
  const webUrl = "https://127.0.0.1:4243";
  console.log("Building APK for e2e...");
  const buildCmd =
    `docker run --rm -v "$(pwd)":/workspace -w /workspace/apps/android ` +
    "-v hotmic-gradle-cache:/root/.gradle " +
    "-v hotmic-android-home:/root/.android " +
    `${ANDROID_IMAGE} bash -c './gradlew --no-daemon assembleDebug ` +
    `-Photmic.web.url=${webUrl} && chown -R $(id -u):$(id -g) .gradle app/build'`;
  execSync(buildCmd, {
    stdio: "inherit",
    cwd: repoRoot,
    shell: "/bin/bash",
  });
  console.log("APK built successfully.");
  return apkPath;
}
