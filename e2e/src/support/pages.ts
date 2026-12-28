import * as fs from "node:fs";
import { AndroidChannelPage } from "../pages/AndroidChannelPage.js";
import { WebChannelPage } from "../pages/WebChannelPage.js";

const DEFAULT_WEB_URL = "https://127.0.0.1:4243";

function readWebUrl(): string {
  try {
    const raw = fs.readFileSync("/tmp/hotmic-test-urls.json", "utf-8");
    const urls = JSON.parse(raw) as { web?: string };
    return urls.web || DEFAULT_WEB_URL;
  } catch {
    return DEFAULT_WEB_URL;
  }
}

export function createChannelPages(multi: WebdriverIO.MultiRemoteBrowser): {
  webPage: WebChannelPage;
  androidPage: AndroidChannelPage;
} {
  const webBrowser = multi.getInstance("web") as unknown as WebdriverIO.Browser;
  const androidBrowser = multi.getInstance(
    "android",
  ) as unknown as WebdriverIO.Browser;
  return {
    webPage: new WebChannelPage(webBrowser, readWebUrl()),
    androidPage: new AndroidChannelPage(androidBrowser),
  };
}
