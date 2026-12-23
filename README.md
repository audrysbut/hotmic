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
- **Mobile-first UI** — safe areas, thumb-zone controls, leave double-tap
  guard, iOS audio unlock, screen wake lock, PWA manifest + OG tags
- **Reconnect resilience** — `peer.reconnect()` + roster re-announce on
  transient network loss

## Development (Bun)

```bash
bun install
bun run dev          # http://localhost:4200 (exposed on the LAN)
bun run dev:lan      # HTTPS on the LAN — needed for mic access from phones
bun run typecheck    # tsc --noEmit
bun run build        # production bundle → dist/
bun run preview      # serve dist/ on :4200
bun run icons        # regenerate public/*.png brand assets
```

## Deploy

GitHub Actions deploys `dist/` to GitHub Pages on every push to `main`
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
