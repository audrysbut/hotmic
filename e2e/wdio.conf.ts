import * as fs from "node:fs";
import * as path from "node:path";
import { ensureApk } from "./src/containers/apk.js";
import { ContainerManager } from "./src/containers/ContainerManager.js";

/// <reference types="@wdio/globals" />
declare const browser: WebdriverIO.MultiRemoteBrowser;
const __dirname = path.dirname(new URL(import.meta.url).pathname);
const containerManager = new ContainerManager(
  path.resolve(__dirname, "../apps/web"),
  path.resolve(__dirname, "nginx.conf"),
  path.resolve(
    __dirname,
    "../apps/android/app/build/outputs/apk/debug/app-debug.apk",
  ),
);

export const config: WebdriverIO.MultiremoteConfig = {
  runner: "local",
  specs: ["./src/tests/**/*.e2e.ts"],
  maxInstances: 1,
  capabilities: {
    web: {
      baseUrl: "https://127.0.0.1:4243",
      capabilities: {
        browserName: "chrome",
        acceptInsecureCerts: true,
        "goog:chromeOptions": {
          args: [
            "--use-fake-ui-for-media-stream",
            "--use-fake-device-for-media-stream",
            "--autoplay-policy=no-user-gesture-required",
            "--ignore-certificate-errors",
            "--disable-gpu",
            "--headless=new",
          ],
        },
      },
    },
    android: {
      hostname: "127.0.0.1",
      port: 4723,
      path: "/",
      capabilities: {
        platformName: "Android",
        "appium:automationName": "UiAutomator2",
        "appium:deviceName": "Android Emulator",
        "appium:app": "/tmp/hotmic.apk",
        "appium:noReset": true,
        "appium:fullReset": false,
        "appium:autoGrantPermissions": true,
        "appium:newCommandTimeout": 300,
        "appium:forceAppLaunch": true,
        "appium:shouldTerminateApp": true,
      },
    },
  },
  logLevel: "warn",
  framework: "mocha",
  mochaOpts: {
    ui: "bdd",
    timeout: 180000,
    retries: 0,
  },
  reporters: ["spec", ["allure", { outputDir: "allure-results" }]],
  services: [],
  onPrepare: async () => {
    await ensureApk();
    await containerManager.startAll();
    fs.mkdirSync(path.resolve(__dirname, "test-results"), { recursive: true });
    fs.writeFileSync(
      "/tmp/hotmic-test-urls.json",
      JSON.stringify({ web: containerManager.getWebUrl() }),
    );
  },
  onComplete: async () => {
    await containerManager.stopAll();
  },
  afterTest: async (test, _context, { error }) => {
    if (!error) return;
    for (const name of ["web", "android"] as const) {
      try {
        const instance = browser.getInstance(
          name,
        ) as unknown as WebdriverIO.Browser;
        await instance.saveScreenshot(
          `./test-results/${test.title}-${name}.png`,
        );
      } catch {}
    }
  },
};
