# AGENTS.md

HotMic — P2P squad voice chat (Bun + Vite + Preact + TS + PeerJS). Bun
workspace: `apps/web` = the site, `apps/android` = the WebView shell
(Docker-built), `packages/*` reserved for tooling.
Gates: `typecheck` → `build` (CI runs both before deploy), plus `test` and
`lint`.

## Hard rules (from repo owner)

- **Never commit or `git push` unless explicitly asked.** Leave changes in
  the working tree for owner review — commits and pushes happen only on
  explicit request (this applies retroactively, same weight as the push rule).
- **Never start/keep a dev server running** unless asked. Vite 8 has a per-project
  command-lock: a second dev server fails with `vite:command-lock` and a squatted
  port 4200 breaks the owner's own session. Check `ss -tln | grep 4200` first.
- Verify locally (owner tests on a real phone) before suggesting a push.

## Commands

```bash
bun install                 # bun.lock is committed; CI uses --frozen-lockfile
bun run dev                 # vite, http://localhost:4200, host-exposed (LAN)
bun run dev:lan             # LAN=1 vite --host → HTTPS (self-signed). REQUIRED for
                            #   phone testing: getUserMedia needs a secure context
bun run typecheck           # tsc --noEmit — run before every commit
bun run build               # vite build → apps/web/dist/
bun run test                # bun test — unit tests (*.test.ts next to source)
bun run lint                # biome check (format + lint + import order);
                           #   bunx biome check --write . applies fixes
bun run icons               # regenerates apps/web/public/*.png + og.png from
                            #   scripts/gen-icons.ts (zero-dep PNG encoder;
                            #   do NOT hand-edit those PNGs)
bun run android:build       # debug APK — runs entirely in Docker, output at
                            #   apps/android/app/build/outputs/apk/debug/
```

All commands run at the repo root and delegate via `bun run --filter`
(workspace layout: `apps/web`, `apps/android`, `packages/*`).

### Android toolchain (Docker-only — never install an SDK/JDK on the host)

- `apps/android/scripts/build.sh` builds the APK in
  `ghcr.io/cirruslabs/android-sdk` **pinned by digest** (override via
  `HOTMIC_ANDROID_IMAGE`); Gradle deps cache in the `hotmic-gradle-cache`
  volume.
- `apps/android/scripts/wrapper.sh` regenerates the Gradle wrapper —
  `gradle/wrapper/gradle-wrapper.jar` is a **committed binary**: regenerate,
  never hand-edit. Containers run as root; the scripts `chown` outputs back.
- Pinned: AGP 8.7.3 · Gradle 8.9 · Kotlin 2.0.21 · JDK 17 · minSdk 26 ·
  targetSdk/compileSdk 35.
- Debug builds load the LAN dev server (`http://192.168.1.189:4200`,
  override `-Photmic.web.url=…`); release builds load the deployed site.
- The shell loads the **same web bundle** (interoperability with browsers is
  structural): JS bridge = `window.HotMicAndroid` (page→native:
  `setSpeakerMode/isSpeakerOn/isSpeakerAvailable/callStateChanged(active,
  muted, code)/muteChanged(muted)/startQrScan`) and `window.HotMicNative`
  (native→page: `toggleMute/hangUp/onScannedCode` — the notification actions
  and the QR scanner call these). The speaker toggle lives ONLY in the app
  UI (ControlBar); the notification carries Mute + Hang up only, and the
  invite QR/code panel renders for the host only.
  Speaker routing is native-only — Android exposes no `setSinkId` to web
  pages (crbug.com/41276355). Reporting/effects live in
  `apps/web/src/lib/bridge.ts` (feature-detected: no bridge → no behavior
  change in plain browsers).
- **Emulator (Docker-only, no host SDK):** `budtmo/docker-android:emulator_14.0`
  run with `--device /dev/kvm -e WEB_VNC=true -p 5555:5555 -p 6080:6080`.
  `WEB_VNC=true` is **mandatory** — the noVNC proxy exits without it (screen
  at `http://localhost:6080`). `adb` exists only inside the container:
  `docker exec hotmic-emulator adb …`; install with
  `adb install -r` (keystore persists in the `hotmic-android-home` volume).
  Headless runs pre-grant the mic: `adb shell pm grant com.hotmic.app
  android.permission.RECORD_AUDIO`.
  **Container-restart landmine:** the image's boot script runs
  `sudo sed -i '1d' /etc/passwd` (deletes the `root:` line!) on _every_ start,
  so on the next restart `sudo chown /dev/kvm` fails with `unknown user root`
  and the emulator never boots. An unclean qemu death ALSO leaves AVD instance
  locks (`multiinstance.lock`, `hardware-qemu.ini.lock`, `.android/avd/running`)
  that make the next boot die with "Running multiple emulators with the same
  AVD". Full restart procedure: restore the root line, clear the locks, then
  restart:
  `docker exec -u 0:0 hotmic-emulator sh -c 'grep -q "^root:" /etc/passwd || sed -i "1i root:x:0:0:root:/root:/bin/bash" /etc/passwd; rm -rf /home/androidusr/emulator/*.lock /home/androidusr/.android/avd/running'` →
  `docker restart hotmic-emulator`. If supervisor wrappers are wedged anyway,
  recreating the container outright is the clean fix (first boot of a fresh
  container needs neither fix): `docker rm -f hotmic-emulator` + the run
  command above, then reinstall the APK and re-grant the mic.
  Also note: the default exec user is NOT
  root (use `-u 0:0`), and `adb emu kill` leaves a zombie qemu that supervisor
  does not respawn — restart the container instead of killing the emulator.

Lint/format is Biome (`biome.json`: 2-space, double quotes, recommended
rules) — there is no prettier/eslint. Order that matters: `typecheck → build`.

### Installing the APK on a real device (adb stays in Docker — no host SDK)

Build first: `bun run android:build` → APK at
`apps/android/app/build/outputs/apk/debug/app-debug.apk`.

**One command** (creates the helper container on first run, detects whatever
device adb can see — USB or Wi-Fi-paired — pushes and installs):

```bash
bun run android:install
```

Manual flow when you want to drive adb yourself:

```bash
# helper container (shares the host USB bus; adb lives only inside it)
docker run -d --name hotmic-adb -v /dev/bus/usb:/dev/bus/usb \
  --entrypoint sleep budtmo/docker-android:emulator_14.0 infinity
bun run adb                      # → shell inside the container
```

- **USB:** enable USB debugging and plug in. An empty `adb devices` usually
  means a host-side adb server owns the interface — stop it
  (`adb kill-server` wherever it runs) so the container gets exclusive
  access; the first connect shows "Allow USB debugging?" on the phone.
- **Wi-Fi (no cable):** phone → Developer options → Wireless debugging →
  "Pair device with pairing code", then inside the container:
  `adb pair <IP:PAIR_PORT> <code>` followed by `adb connect <IP:PORT>` —
  the connect port is the one on the **main** Wireless debugging screen,
  not the pairing dialog's (they differ).
- **Install:** `adb install /tmp/hotmic.apk`. On Xiaomi/MIUI that fails with
  `INSTALL_FAILED_USER_RESTRICTED` (its "Install via USB" gate can demand a
  24h wait) — use the path `android:install` already takes:
  `adb push /tmp/hotmic.apk /data/local/tmp/` +
  `adb shell pm install -r /data/local/tmp/hotmic.apk`.
- **Launch:** `adb shell am start -n com.hotmic.app/.MainActivity`.
- Any device attached to the host (USB or paired over Wi-Fi) follows the
  same three steps: connect → install → launch. Debug builds load the LAN
  dev server (`https://192.168.1.189:4200`, self-signed — auto-accepted by
  the debug build); for a device that cannot reach the LAN, rebuild with
  `-Photmic.web.url=https://audrysbut.github.io/hotmic/`.
- **After cutting a GitHub release**, regenerate the README's install QR
  (`bun run qr <apk-download-url>` → `.github/release-qr.svg`) so it
  always points at the newest asset.
- **Release assets must be built with `bun run android:build:release`** —
  that buildType loads the deployed site (`https://audrysbut.github.io/hotmic/`)
  and is signed with the debug keystore, so `pm install -r` upgrades
  debug ↔ release seamlessly. NEVER attach `android:build` (debug) output to
  a release: it points at the LAN dev server and loads nothing outside your
  network.

## Architecture (non-obvious from filenames)

Unless stated otherwise, `src/…` paths below are relative to `apps/web/`.

- **Channel code = host's custom PeerJS peer ID** (8 chars, crypto-random,
  alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789` — no `0O1Il` by design).
- **Routing is query-only** (`/?c=CODE`). Vite `base: './'` (relative) is safe
  _because of this_ — do not introduce path-based routes; there is no 404.html
  SPA fallback on GitHub Pages.
- **Host is rendezvous only; control plane is a full mesh.** After
  `join`/`welcome`, every pair holds its own data connection — roster events
  gossip directly, there is **no `left` message** (departure = local `close`
  event), and the channel survives the host leaving/refreshing.
- Protocol = discriminated union in `src/net/protocol.ts`
  (`join | welcome | joined | mute | hello | kick`). Voice is separate: direct
  WebRTC media per pair, deduped by id order (`smaller id calls, other answers`).
  `kick` = host removes a participant (manual cleanup of a ghost tile);
  members accept it ONLY from the host connection — never from a peer.
- `src/session.ts` is the orchestrator (phase state machine, join retry with
  fresh Peer per attempt, reconnect watchdog). UI screens switch on the
  `phase` signal in `src/app.tsx`. State = `@preact/signals` in
  `src/state/store.ts`; components read `.value` during render.
- Debug: `window.__hotmic.state` / `.peer` in the console (signaling health,
  roster, join attempts).

## Gotchas that cost time

- **Signaling:** public broker `0.peerjs.com` (rate-limited, can silently drop
  hosts). Host re-registration = watchdog + `peer.reconnect()`; members probe
  an "offline" host every 3s and re-announce with `hello`. Optional
  `VITE_ICE_URLS` (see `apps/web/.env.example`) adds TURN for strict NATs.
- **Refresh ≠ close:** `sessionStorage['hotmic.session']` offers a Rejoin
  prompt after refresh; closing the tab wipes it by design (never migrate this
  to localStorage — owner explicitly does not want forced rejoin).
- **Mic/echo:** constraints (`echoCancellation`, `voiceIsolation`, …) live in
  `src/audio/localStream.ts`; `false` from `getSettings()` triggers a toast.
  Same-room two-device echo is physical — the UI advises headphones; don't
  "fix" it in code.
- **Output device** needs `setSinkId` (Safari 18.4+; Android Chrome cannot
  enumerate outputs) — always feature-detect, never assume.
- **Tailwind v4 is CSS-first**: custom colors (`--color-panel`, `--color-accent`,
  …) are declared in `src/styles.css` `@theme` — no tailwind.config file exists.
- **iOS/Android UX invariants:** safe-area classes (`safe-top`/`safe-bottom`),
  16px inputs (no focus zoom), audio unlock overlay, wake lock — preserve when
  touching layout.
- **Deploy:** push to `main` → GitHub Actions (`.github/workflows/deploy.yml`
  builds `apps/web`, publishes `apps/web/dist`) → GitHub Pages at
  `https://audrysbut.github.io/hotmic/` (Pages source must stay
  "GitHub Actions"). Icons/OG/manifest are committed build inputs.
- Ad-hoc browser checks used Playwright MCP (two isolated contexts, grant
  `microphone` per origin); `.playwright-mcp/` output is gitignored.
