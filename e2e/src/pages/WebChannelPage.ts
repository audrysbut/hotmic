import { ChannelPage } from "./ChannelPage.js";

export class WebChannelPage extends ChannelPage {
  private readonly baseUrl: string;

  constructor(
    browser: WebdriverIO.Browser,
    baseUrl = "https://127.0.0.1:4243",
  ) {
    super(browser);
    this.baseUrl = baseUrl;
  }

  protected override async prepare(): Promise<void> {
    await this.browser.url(this.baseUrl);
    await this.browser.pause(3000);
  }
}
