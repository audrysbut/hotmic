# AGENTS.md

HotMic — P2P squad voice chat (Bun + Vite + Preact + TS + PeerJS). Single
package, no monorepo. Gates: `typecheck` → `build` (CI runs both before
deploy), plus `test` and `lint`.

## Hard rules (from repo owner)

- **Never `git push` unless explicitly asked.** Committing locally is fine.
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
bun run build               # vite build → dist/
bun run test                # bun test — unit tests (*.test.ts next to source)
bun run lint                # biome check (format + lint + import order);
                           #   bunx biome check --write . applies fixes
bun run icons               # regenerates public/*.png + og.png from scripts/gen-icons.ts
                            #   (zero-dep PNG encoder; do NOT hand-edit those PNGs)
```

Lint/format is Biome (`biome.json`: 2-space, double quotes, recommended
rules) — there is no prettier/eslint. Order that matters: `typecheck → build`.

## Architecture (non-obvious from filenames)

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
  `VITE_ICE_URLS` (see `.env.example`) adds TURN for strict NATs.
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
- **Deploy:** push to `main` → GitHub Actions (`.github/workflows/deploy.yml`)
  → GitHub Pages at `https://audrysbut.github.io/hotmic/` (Pages source must
  stay "GitHub Actions"). Icons/OG/manifest are committed build inputs.
- Ad-hoc browser checks used Playwright MCP (two isolated contexts, grant
  `microphone` per origin); `.playwright-mcp/` output is gitignored.
