/// <reference types="@wdio/globals" />
declare const browser: WebdriverIO.MultiRemoteBrowser;

import { expect } from "@wdio/globals";
import type { AndroidChannelPage } from "../pages/AndroidChannelPage.js";
import type { WebChannelPage } from "../pages/WebChannelPage.js";
import { createChannelPages } from "../support/pages.js";

describe("Scenario B: Android hosts, Web joins", () => {
  let webPage: WebChannelPage;
  let androidPage: AndroidChannelPage;

  before(() => {
    ({ webPage, androidPage } = createChannelPages(browser));
  });

  it("android creates channel and web joins", async () => {
    const code = await androidPage.createChannel("AndroidHost");
    expect(code).toMatch(/^[A-Z2-9]{8}$/);

    await webPage.joinChannel("WebGuest", code);
    await webPage.waitForConnected();

    const webRoster = await webPage.getRoster();
    expect(webRoster.some((n) => n.includes("AndroidHost"))).toBe(true);
  });

  it("voice connection is established", async () => {
    expect(await webPage.waitForVoiceConnected()).toBe(true);
  });

  it("teardown: web leaves", async () => {
    await webPage.leaveChannel();
  });
});
