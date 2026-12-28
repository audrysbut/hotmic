import { ChannelPage } from "./ChannelPage.js";

export class AndroidChannelPage extends ChannelPage {
  protected override async prepare(): Promise<void> {
    // App is auto-launched by Appium (forceAppLaunch). Just wait for WebView.
    await this.browser.pause(3000);
    await this.switchToWebView();
  }

  protected override async ensureWebView(): Promise<void> {
    await this.switchToWebView();
  }

  private async switchToWebView(): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < 30000) {
      try {
        const contexts = await this.browser.getContexts();
        const names = contexts.map((c) =>
          typeof c === "string"
            ? c
            : typeof c === "object" && c !== null && "id" in c
              ? String(c.id)
              : "",
        );
        const webview = names.find((n) => n.includes("WEBVIEW_com.hotmic.app"));
        if (webview) {
          await this.browser.switchContext(webview);
          return;
        }
      } catch {}
      await this.browser.pause(1000);
    }
    throw new Error("WEBVIEW_com.hotmic.app context not found");
  }
}
