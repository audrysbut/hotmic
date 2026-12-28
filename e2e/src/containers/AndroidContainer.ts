import * as path from "node:path";
import { Wait } from "testcontainers";
import { BaseContainer } from "./BaseContainer.js";

export class AndroidContainer extends BaseContainer {
  private apkPath: string;

  constructor(apkPath: string) {
    super("budtmo/docker-android:emulator_14.0");
    this.apkPath = path.resolve(apkPath);
  }

  configure() {
    return this.container
      .withNetworkMode("host")
      .withPrivilegedMode()
      .withBindMounts([
        { source: "/dev/kvm", target: "/dev/kvm" },
        { source: this.apkPath, target: "/tmp/hotmic.apk" },
      ])
      .withEnvironment({
        APPIUM: "true",
        RELAXED_SECURITY: "true",
        WEB_VNC: "true",
        EMULATOR_DEVICE: "Samsung Galaxy S10",
        APPIUM_ADDITIONAL_ARGS:
          "--allow-insecure=uiautomator2:adb_shell,uiautomator2:chromedriver_autodownload",
      })
      .withWaitStrategy(Wait.forListeningPorts().withStartupTimeout(300000));
  }
}
