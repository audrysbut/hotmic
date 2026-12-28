# AGENTS.md

HotMic — P2P squad voice chat (Bun + Vite + Preact + TS + PeerJS). Root Bun
workspace: `apps/web` = the site, `apps/android` = the WebView shell
(Docker-built), `packages/*` reserved for tooling. `e2e/` is a separate
WebdriverIO project (not a root workspace).

Gates: `typecheck` → `build` (CI runs both before deploy), plus `test` and
`lint`. CI pins Bun 1.4.4 to match `bun.lock` — don't casually upgrade the
lockfile.

## Hard rules (from repo owner)

- **Never commit or `git push` unless explicitly asked.** Leave changes in
  the working tree for owner review — commits and pushes happen only on
  explicit request (this applies retroactively, same weight as the push rule).
- **Never start/keep a dev server running** unless asked. Vite 8 has a
  per-project command-lock: a second dev server fails with `vite:command-lock`
  and a squatted port 4200 breaks the owner's own session. Check
  `ss -tln | grep 4200` first.
- Verify locally (owner tests on a real phone) before suggesting a push.

## Commands

```bash
bun install                 # bun.lock is committed; CI uses --frozen-lockfile
bun run dev                 # vite, http://localhost:4200, host-exposed (LAN)
bun run dev:lan             # LAN=1 vite --host → HTTPS (self-signed). REQUIRED for
                            #   phone testing: getUserMedia needs a secure context
bun run typecheck           # tsc --noEmit — run before every commit
bun run build               # vite build → apps/web/dist/
bun run test                # bun test apps/web/src — unit tests (*.test.ts next to source)
bun run lint                # biome check (format + lint + import order);
                            #   bunx biome check --write . applies fixes
bun run icons               # regenerates apps/web/public/*.png + og.png from
                            #   scripts/gen-icons.ts (zero-dep PNG encoder;
                            #   do NOT hand-edit those PNGs)
bun run qr <apk-url>        # regenerates .github/release-qr.svg after a release
bun run android:build       # debug APK — runs entirely in Docker, output at
                            #   apps/android/app/build/outputs/apk/debug/
```

Root commands delegate via `bun run --filter`. Lint/format is Biome
(`biome.json`: 2 spaces, double quotes, recommended rules) — no
prettier/eslint. Order that matters: `typecheck → build`.

### E2E tests (local only, not CI)

```bash
cd e2e && bun install
cd e2e && bun run test        # WDIO — NOT `bun test` (Bun's native runner)
cd e2e && bun run test:allure
bunx tsc -p e2e/tsconfig.json --noEmit
```

- Uses Docker/Testcontainers (Coturn, PeerJS, nginx HTTPS, Android emulator),
  needs `/dev/kvm`, and takes minutes. It rebuilds the web app with local
  PeerJS/TURN env vars and **always rebuilds the debug APK** for the e2e URL.
- Specs: Scenario A web hosts → Android joins → voice → web sends a file to
  Android; Scenario B Android hosts → Web joins → voice. Video/folder/app
  restart are not covered.
- Shared DOM behavior lives in `e2e/src/pages/ChannelPage.ts`; platform page
  objects only handle setup (`WebChannelPage`, `AndroidChannelPage`).
- Tests are single-worker; failure screenshots go to `e2e/test-results/`
  (gitignored).

### Android toolchain (Docker-only — never install an SDK/JDK on the host)

- `apps/android/scripts/build.sh` builds the APK in
  `ghcr.io/cirruslabs/android-sdk` **pinned by digest** (override via
  `HOTMIC_ANDROID_IMAGE`); Gradle caches live in `hotmic-gradle-cache` /
  `hotmic-android-home` volumes.
- `apps/android/scripts/wrapper.sh` regenerates the Gradle wrapper —
  `gradle/wrapper/gradle-wrapper.jar` is a **committed binary**: regenerate,
  never hand-edit. Containers run as root; the scripts `chown` outputs back.
- Pinned: AGP 8.7.3 · Gradle 8.9 · Kotlin 2.0.21 · JDK 17 · minSdk 26 ·
  targetSdk/compileSdk 35.
- Debug builds load the LAN dev server (`https://192.168.1.189:4200`,
  override `-Photmic.web.url=…`); release builds load the deployed site.
- The shell loads the **same web bundle** (interoperability with browsers is
  structural). JS bridge: `window.HotMicAndroid` (page→native:
  `setSpeakerMode/isSpeakerOn/isSpeakerAvailable/callStateChanged(active,
  muted, code)/muteChanged(muted)/startQrScan/pickFolder/readFileChunk/
  releaseFolderPick`) and `window.HotMicNative` (native→page:
  `toggleMute/hangUp/onScannedCode/onFolderPicked/onFolderPickCancelled/
  onFolderPickError`). The speaker toggle lives ONLY in the app UI
  (ControlBar); the notification carries Mute + Hang up only, and the invite
  QR/code panel renders for the host only. Speaker routing is native-only —
  Android exposes no `setSinkId` to web pages (crbug.com/41276355).
  Reporting/effects live in `apps/web/src/lib/bridge.ts` (feature-detected:
  no bridge → no behavior change in plain browsers).
- **Emulator (Docker-only, no host SDK):** `budtmo/docker-android:emulator_14.0`
  run with `--device /dev/kvm -e WEB_VNC=true -p 5555:5555 -p 6080:6080`.
  `WEB_VNC=true` is **mandatory** — the noVNC proxy exits without it (screen
  at `http://localhost:6080`). `adb` exists only inside the container:
  `docker exec hotmic-emulator adb …`; install with `adb install -r`
  (keystore persists in `hotmic-android-home`). Headless runs pre-grant the
  mic: `adb shell pm grant com.hotmic.app android.permission.RECORD_AUDIO`.
  **Container-restart landmine:** the image's boot script runs
  `sudo sed -i '1d' /etc/passwd` (deletes the `root:` line!) on _every_ start,
  so on the next restart `sudo chown /dev/kvm` fails with `unknown user root`
  and the emulator never boots. An unclean qemu death ALSO leaves AVD instance
  locks (`multiinstance.lock`, `hardware-qemu.ini.lock`, `.android/avd/running`)
  that make the next boot die with "Running multiple emulators with the same
  AVD". Full restart procedure: restore the root line, clear the locks, then
  restart:
  `docker exec -u 0:0 hotmic-emulator sh -c 'grep -q "^root:" /etc/passwd || sed -i "1i root:x:0:0:root:/root:/bin/bash" /etc/passwd; rm -rf /home/androidusr/emulator/*.lock /home/androidusr/.android/avd/running'`
  → `docker restart hotmic-emulator`. If supervisor wrappers are wedged anyway,
  recreating the container outright is the clean fix (first boot of a fresh
  container needs neither fix): `docker rm -f hotmic-emulator` + the run
  command above, then reinstall the APK and re-grant the mic. Also note: the
  default exec user is NOT root (use `-u 0:0`), and `adb emu kill` leaves a
  zombie qemu that supervisor does not respawn — restart the container instead
  of killing the emulator.

### Installing the APK on a real device (adb stays in Docker)

Build first: `bun run android:build` → APK at
`apps/android/app/build/outputs/apk/debug/app-debug.apk`.

**One command** (creates helper container on first run, detects USB or
Wi-Fi-paired device, pushes and installs):

```bash
bun run android:install
```

Manual flow:

```bash
docker run -d --name hotmic-adb -v /dev/bus/usb:/dev/bus/usb \
  --entrypoint sleep budtmo/docker-android:emulator_14.0 infinity
bun run adb                      # → shell inside the container
```

- **USB:** enable USB debugging and plug in. Empty `adb devices` usually means
  a host-side adb server owns the interface — stop it (`adb kill-server`
  wherever it runs). First connect shows "Allow USB debugging?" on the phone.
- **Wi-Fi (no cable):** phone → Developer options → Wireless debugging →
  "Pair device with pairing code", then inside the container:
  `adb pair <IP:PAIR_PORT> <code>` followed by `adb connect <IP:PORT>` — the
  connect port is on the **main** Wireless debugging screen, not the pairing
  dialog's.
- **Install:** `adb install /tmp/hotmic.apk`. On Xiaomi/MIUI that can fail
  with `INSTALL_FAILED_USER_RESTRICTED` — use the path `android:install`
  already takes:
  `adb push /tmp/hotmic.apk /data/local/tmp/` +
  `adb shell pm install -r /data/local/tmp/hotmic.apk`.
- **Launch:** `adb shell am start -n com.hotmic.app/.MainActivity`.
- If a device cannot reach the LAN, rebuild with
  `-Photmic.web.url=https://audrysbut.github.io/hotmic/`.
- **Release assets must be built with `bun run android:build:release`** —
  that build loads `https://audrysbut.github.io/hotmic/` and is signed with
  the debug keystore, so `pm install -r` upgrades debug ↔ release seamlessly.
  NEVER attach `android:build` (debug) output to a release. After cutting a
  GitHub release, run `bun run qr <apk-download-url>` so the README install
  QR points at the newest asset.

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
- Protocol = discriminated union in `src/net/protocol.ts`, validated/rebuilt
  from untrusted bytes by `parseMessage` (bounded names/ids/offers, whitelisted
  fields): `join | welcome | joined | mute | video | hello | kick | file-*`.
  Voice is separate WebRTC media per pair, deduped by id order (`smaller id
  calls, other answers`). `kick` = host removes a participant; members accept
  it ONLY from the host connection — never from a peer.
- **File transfers** (`src/transfer/`) use a separate reliable PeerJS
  `DataConnection`; control messages (`file-offer/accept/reject/cancel/done/
  error`) carry offers/outcomes, while bytes flow over that connection.
  `store.ts` holds shared maps/timers/cleanup, `offer.ts` creates offers,
  `send.ts` serializes outgoing sends per peer, `receive.ts` handles
  destination pickers/chunks/finalize, `manager.ts` wires control hooks.
  Preserve: one active sender per peer, incoming binary chunks routed by the
  latest `fs` metadata id per peer, and total-size caps checked before picking
  a destination and while receiving.
- `src/session/` is the orchestrator (`index.ts` public actions, `transport.ts`
  join/retry/watchdog, `state.ts` runtime, `mic.ts` mic setup). UI screens
  switch on the `phase` signal in `src/app.tsx`. State is `@preact/signals`;
  `src/state/store.ts` is a public facade re-exporting domain modules
  (`session.ts`, `media.ts`, `transfers.ts`, `ui.ts`, `pip.ts`, …). Use
  `src/lib/storage.ts` for guarded web storage (`localStorage`/`sessionStorage`
  can throw in private mode).
- Debug: `window.__hotmic.state` / `.peer` in the console (signaling health,
  roster, join attempts, transfers).

## Gotchas that cost time

- **Signaling:** public broker `0.peerjs.com` (rate-limited, can silently drop
  hosts). Host re-registration = watchdog + `peer.reconnect()`; members probe
  an "offline" host every 3s and re-announce with `hello`. `VITE_ICE_URLS`
  adds STUN/TURN; `VITE_PEERJS_HOST/PORT/PATH/SECURE` override the broker
  (see `apps/web/.env.example`; e2e uses local values).
- **Refresh ≠ close:** `sessionStorage['hotmic.session']` offers a Rejoin
  prompt after refresh; closing the tab wipes it by design (never migrate this
  to localStorage — owner explicitly does not want forced rejoin).
- **Mic/echo:** constraints (`echoCancellation`, `voiceIsolation`, …) live in
  `src/audio/localStream.ts`; `false` from `getSettings()` triggers a toast.
  Same-room two-device echo is physical — the UI advises headphones; don't
  "fix" it in code. Voice-activity monitoring/WebAudio is optional and must not
  block mic setup if unavailable.
- **Output device** needs `setSinkId` (Safari 18.4+; Android Chrome cannot
  enumerate outputs) — always feature-detect, never assume.
- **Tailwind v4 is CSS-first**: custom colors (`--color-panel`, `--color-accent`,
  …) are declared in `src/styles.css` `@theme` — no tailwind.config file exists.
- **iOS/Android UX invariants:** safe-area classes (`safe-top`/`safe-bottom`),
  16px inputs (no focus zoom), audio unlock overlay, wake lock — preserve when
  touching layout.
- **Unit tests:** tests touching web storage import `src/state/testStorage`
  before any state module (module bodies read storage on import). Bun's test
  runner needs no DOM; `src/state/store.test.ts` is the pattern.
- **Deploy:** push to `main` → GitHub Actions (`.github/workflows/deploy.yml`
  builds `apps/web`, publishes `apps/web/dist`) → GitHub Pages at
  `https://audrysbut.github.io/hotmic/` (Pages source must stay
  "GitHub Actions"). Icons/OG/manifest are committed build inputs.
- Ad-hoc browser checks use Playwright MCP (two isolated contexts, grant
  `microphone` per origin); `.playwright-mcp/` output is gitignored.
