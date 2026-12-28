import { execSync } from "node:child_process";
import * as os from "node:os";
import * as path from "node:path";
import { AndroidContainer } from "./AndroidContainer.js";
import { CoturnContainer } from "./CoturnContainer.js";
import { PeerJsContainer } from "./PeerJsContainer.js";
import { WebContainer } from "./WebContainer.js";

function detectHostIp(): string {
  const ifaceList = os.networkInterfaces();
  for (const addrs of Object.values(ifaceList)) {
    for (const a of addrs ?? []) {
      if (a.family === "IPv4" && !a.internal) return a.address;
    }
  }
  return "127.0.0.1";
}

export class ContainerManager {
  private coturn: CoturnContainer;
  private peerjs: PeerJsContainer;
  private web: WebContainer;
  private android: AndroidContainer;
  private hostIp: string;
  private webDir: string;

  constructor(webDir: string, nginxConfPath: string, apkPath: string) {
    this.hostIp = detectHostIp();
    this.webDir = path.resolve(webDir);
    this.coturn = new CoturnContainer();
    this.peerjs = new PeerJsContainer();
    this.web = new WebContainer(path.join(this.webDir, "dist"), nginxConfPath);
    this.android = new AndroidContainer(apkPath);
  }

  async startAll(): Promise<void> {
    // Clean up only our e2e containers
    try {
      execSync(
        "docker ps -aq --filter label=hotmic.e2e=true | xargs -r docker rm -f",
        {
          stdio: "ignore",
        },
      );
    } catch {}

    console.log("Building web app with test env vars...");
    execSync("bun run build", {
      stdio: "inherit",
      cwd: this.webDir,
      env: {
        ...process.env,
        VITE_ICE_URLS: `stun:${this.hostIp}:3478,turn:hotmic:testpass@${this.hostIp}:3478`,
        VITE_PEERJS_HOST: "same-origin",
        VITE_PEERJS_PORT: "4243",
        VITE_PEERJS_SECURE: "true",
      },
    });
    console.log("Web app built.");

    console.log("Starting Coturn...");
    await this.coturn.start();
    console.log("Coturn started on port 3478");

    console.log("Starting PeerJs...");
    await this.peerjs.start();
    console.log("PeerJs started on port 9000");

    console.log("Starting Web...");
    await this.web.start();
    console.log("Web started on port 4243");

    console.log("Starting Android (this may take 3-5 minutes)...");
    await this.android.start();
    await this.waitForAndroidBoot();
    await this.disableGms();
    await this.android.exec(["adb", "reverse", "tcp:4243", "tcp:4243"]);
    console.log("Android ready. Appium: http://127.0.0.1:4723");
    console.log("noVNC: http://127.0.0.1:6080/vnc.html");
  }

  private async waitForAndroidBoot(): Promise<void> {
    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline) {
      try {
        const res = await this.android.exec([
          "adb",
          "shell",
          "getprop",
          "sys.boot_completed",
        ]);
        if (res.output.trim().includes("1")) {
          // also wait for settings service
          const settings = await this.android.exec([
            "adb",
            "shell",
            "settings",
            "get",
            "global",
            "adb_enabled",
          ]);
          if (settings.exitCode === 0) return;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 3000));
    }
    throw new Error("Android emulator did not finish booting in time");
  }

  private async disableGms(): Promise<void> {
    // Fresh emulators restart Google Play Services right after boot when its
    // Chimera module config changes. Because WebView binds to GMS's
    // FontsProvider, ActivityManager kills com.hotmic.app when GMS dies,
    // breaking Appium's WebView context switch. Disable GMS for the test.
    await this.android.exec([
      "adb",
      "shell",
      "pm",
      "disable-user",
      "--user",
      "0",
      "com.google.android.gms",
    ]);
    await this.android.exec([
      "adb",
      "shell",
      "am",
      "force-stop",
      "com.google.android.gms",
    ]);
  }

  async stopAll(): Promise<void> {
    await this.android.stop();
    await this.web.stop();
    await this.peerjs.stop();
    await this.coturn.stop();
  }

  getWebUrl(): string {
    return "https://127.0.0.1:4243";
  }
}
