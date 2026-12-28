/// <reference types="@wdio/globals" />
declare const browser: WebdriverIO.MultiRemoteBrowser;

import * as path from "node:path";
import { expect } from "@wdio/globals";
import type { AndroidChannelPage } from "../pages/AndroidChannelPage.js";
import type { WebChannelPage } from "../pages/WebChannelPage.js";
import { createChannelPages } from "../support/pages.js";

describe("Scenario A: Web hosts, Android joins", () => {
  let webPage: WebChannelPage;
  let androidPage: AndroidChannelPage;

  before(() => {
    ({ webPage, androidPage } = createChannelPages(browser));
  });

  it("web creates channel and android joins", async () => {
    const code = await webPage.createChannel("WebHost");
    expect(code).toMatch(/^[A-Z2-9]{8}$/);

    await androidPage.joinChannel("AndroidGuest", code);
    await androidPage.waitForConnected();

    const webRoster = await webPage.getRoster();
    expect(webRoster.some((n) => n.includes("AndroidGuest"))).toBe(true);
  });

  it("voice connection is established", async () => {
    expect(await webPage.waitForVoiceConnected()).toBe(true);
  });

  it("web sends a file and android receives it", async () => {
    const testFile = path.resolve(process.cwd(), "test-data/sample.txt");
    await webPage.sendFile("AndroidGuest", testFile);
    await androidPage.acceptTransfer();
    await androidPage.waitForTransferDone(60000);
    await webPage.waitForTransferDone(60000);
  });

  it("teardown: web leaves", async () => {
    await webPage.leaveChannel();
  });
});
