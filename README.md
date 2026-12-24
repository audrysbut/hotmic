# HotMic 🔊

P2P squad voice chat — create a channel, share the code or QR, talk. No server
stores anything: audio flows directly between players over WebRTC (PeerJS),
and the control plane is a full mesh, so the channel survives the host leaving.

## Features

- **Create / join by code** — 8-character crypto-random codes, plus `/?c=CODE`
  deep links and a **QR invite** (native share sheet on mobile)
- **Full-mesh voice** — direct peer-to-peer media between every pair
- **Mute + speaking indicators** — hysteresis-based voice activity detection
- **Device selection** — pick microphone (live input meter) and speaker
  (test sound; feature-detected, iOS 18.4+/Chrome)
- **Per-participant + master volume**
- **Speaker mode** — loudspeaker toggle in the call bar: native routing in
  the Android app, `setSinkId` where the browser allows output selection
- **Background call (Android app)** — foreground service keeps the call
  alive with screen off; ongoing **Mute · Hang up** notification
- **Mobile-first UI** — safe areas, thumb-zone controls, leave double-tap
  guard, iOS audio unlock, screen wake lock, PWA manifest + OG tags
- **Reconnect resilience** — `peer.reconnect()` + roster re-announce on
  transient network loss

## Install — Android

Scan with your phone's camera, or open the link directly:

<p align="center">
  <img src=".github/release-qr.svg" width="192" alt="QR code → HotMic v0.1.0 APK download" />
</p>

**[hotmic-v0.1.0.apk](https://github.com/audrysbut/hotmic/releases/download/v0.1.0/hotmic-v0.1.0.apk)**
(24 MB — loads the deployed site above; sideload it. On Xiaomi/MIUI install
via `pm install` instead of `adb install`, see AGENTS.md)

All releases: [github.com/audrysbut/hotmic/releases](https://github.com/audrysbut/hotmic/releases)

## Development (Bun)

```bash
bun install
bun run dev          # http://localhost:4200 (exposed on the LAN)
bun run dev:lan      # HTTPS on the LAN — needed for mic access from phones
bun run typecheck    # tsc --noEmit
bun run build        # production bundle → apps/web/dist/
bun run preview      # serve apps/web/dist/ on :4200
bun run icons        # regenerate apps/web/public/*.png brand assets
bun run test         # unit tests (bun test)
bun run lint         # biome check (format + lint + import order)
```

## Repository layout

Bun workspace: `apps/web` is this site — every command above delegates to it
via `bun run --filter @hotmic/web`. `apps/android` is a thin WebView shell
around the same bundle (native speaker toggle + background call); it builds
entirely in Docker — `bun run android:build` — no Android SDK on the host.
Install it on a phone with `bun run android:install` (adb also runs in
Docker — details in AGENTS.md).
`packages/*` is reserved for tooling.

## Deploy

GitHub Actions deploys `apps/web/dist/` to GitHub Pages on every push to `main`
(`.github/workflows/deploy.yml`). One-time setup: **Settings → Pages →
Source: GitHub Actions**.

## How it works

| Plane      | Transport                            | Notes                                    |
| ---------- | ------------------------------------ | ---------------------------------------- |
| Signaling  | Public PeerJS cloud (`0.peerjs.com`) | only for WebRTC handshakes               |
| Rendezvous | Host peer = channel code             | existing members then mesh with joiners  |
| Voice      | Full-mesh WebRTC media               | one connection per pair, id-order dedupe |

Documented limits: comfortable up to ~6–8 participants (full mesh); new joins
need the host online; iOS suspends audio when the app is backgrounded.

Set `VITE_ICE_URLS` (see `.env.example`) to add a TURN server for restrictive
mobile NATs.
