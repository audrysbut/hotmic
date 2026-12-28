import * as fs from "node:fs";
import * as path from "node:path";
import { Selectors } from "./selectors.js";

/**
 * Shared HotMic DOM driver. Web and Android WebView render the same bundle,
 * so all channel interactions live here; subclasses only handle context setup.
 */
export abstract class ChannelPage {
  constructor(protected readonly browser: WebdriverIO.Browser) {}

  /** Platform-specific setup done before creating/joining a channel. */
  protected async prepare(): Promise<void> {}

  /** Make sure browser commands target the page/WebView DOM. */
  protected async ensureWebView(): Promise<void> {}

  private async getPhase(): Promise<string | undefined> {
    const phase = await this.browser.execute(
      () => window.__hotmic?.state?.phase,
    );
    return typeof phase === "string" ? phase : undefined;
  }

  private async waitForPhase(
    expected: string,
    timeout: number,
    timeoutMsg?: string,
  ): Promise<void> {
    await this.browser.waitUntil(
      async () => (await this.getPhase()) === expected,
      { timeout, timeoutMsg },
    );
  }

  async createChannel(name: string): Promise<string> {
    await this.prepare();
    const nameInput = await this.browser.$(Selectors.nameInput);
    await nameInput.waitForExist({ timeout: 20000 });
    await nameInput.setValue(name);
    await (await this.browser.$(Selectors.createButton)).click();
    await this.waitForPhase("connected", 30000, "Channel creation timed out");
    const code = await this.browser.execute(() => window.__hotmic?.state?.code);
    if (typeof code !== "string" || !code) {
      throw new Error("Failed to get channel code");
    }
    return code;
  }

  async joinChannel(name: string, code: string): Promise<void> {
    await this.prepare();
    const nameInput = await this.browser.$(Selectors.nameInput);
    await nameInput.waitForExist({ timeout: 20000 });
    await nameInput.setValue(name);
    await (await this.browser.$(Selectors.codeInput)).setValue(code);
    await (await this.browser.$(Selectors.joinButton)).click();
    await this.waitForPhase("connected", 30000, "Join timed out");
  }

  async leaveChannel(): Promise<void> {
    await this.ensureWebView();
    // Dismiss any open sheet (e.g. Transfers) so the control bar is reachable.
    const closeBtn = await this.browser.$(
      `${Selectors.sheet} ${Selectors.sheetClose}`,
    );
    if (await closeBtn.isExisting()) {
      await closeBtn.click();
      await this.browser.pause(200);
    }
    await (await this.browser.$(Selectors.leaveButton)).click();
    const confirmBtn = await this.browser.$(Selectors.confirmLeaveButton);
    await confirmBtn.waitForExist({ timeout: 5000 });
    await confirmBtn.click();
    await this.waitForPhase("idle", 10000);
  }

  async getRoster(): Promise<string[]> {
    await this.ensureWebView();
    const result = await this.browser.execute(() => {
      const roster = window.__hotmic?.state?.roster;
      return roster ? Object.values(roster).map((p) => p.name ?? "") : [];
    });
    return Array.isArray(result) ? (result as string[]) : [];
  }

  async waitForConnected(timeout = 30000): Promise<void> {
    await this.ensureWebView();
    await this.waitForPhase("connected", timeout);
  }

  async toggleCamera(): Promise<void> {
    await this.ensureWebView();
    await (await this.browser.$(Selectors.cameraButton)).click();
  }

  async isVoiceConnected(): Promise<boolean> {
    await this.ensureWebView();
    const connected = await this.browser.execute(() => {
      const peer = window.__hotmic?.peer as
        | { _connections?: unknown }
        | undefined;
      const conns = peer?._connections;
      if (!conns) return false;
      const groups =
        conns instanceof Map
          ? Array.from(conns.values())
          : Object.values(conns);
      for (const group of groups) {
        const entries = Array.isArray(group) ? group : [group];
        for (const conn of entries) {
          if (typeof conn !== "object" || conn === null) continue;
          const pc = (conn as { peerConnection?: { connectionState?: string } })
            .peerConnection;
          if (pc?.connectionState === "connected") return true;
        }
      }
      return false;
    });
    return connected === true;
  }

  async waitForVoiceConnected(timeout = 15000): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await this.isVoiceConnected()) return true;
      await this.browser.pause(500);
    }
    return false;
  }

  async openParticipantSheet(peerName: string): Promise<void> {
    await this.ensureWebView();
    const btn = await this.browser.$(Selectors.participantActions(peerName));
    await btn.click();
    await this.browser.pause(500);
  }

  async sendFile(peerName: string, filePath: string): Promise<void> {
    await this.openParticipantSheet(peerName);
    // Populate the hidden file input via DataTransfer: WebDriver's
    // setValue/clear rejects hidden inputs ("element not interactable").
    const payload = {
      name: path.basename(filePath),
      base64: fs.readFileSync(filePath).toString("base64"),
    };
    await this.browser.execute((file: { name: string; base64: string }) => {
      const bin = atob(file.base64);
      const bytes = new Uint8Array(new ArrayBuffer(bin.length));
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const dt = new DataTransfer();
      dt.items.add(
        new File([bytes], file.name, { type: "application/octet-stream" }),
      );
      const input = document.querySelector(
        'input[type="file"][multiple]:not([webkitdirectory])',
      ) as HTMLInputElement | null;
      if (!input) throw new Error("file input not found");
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }, payload);
  }

  async acceptTransfer(): Promise<void> {
    await this.ensureWebView();
    const btn = await this.browser.$(Selectors.acceptButton);
    await btn.waitForExist({ timeout: 15000 });
    await btn.click();
  }

  async waitForTransferDone(timeout = 30000): Promise<void> {
    await this.ensureWebView();
    await this.browser.waitUntil(
      async () => {
        const done = await this.browser.execute(() => {
          const transfers = window.__hotmic?.state?.transfers;
          return transfers
            ? Object.values(transfers).some((t) => t.status === "done")
            : false;
        });
        return done === true;
      },
      { timeout, timeoutMsg: "Transfer did not complete" },
    );
  }
}
