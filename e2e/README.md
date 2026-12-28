# HotMic E2E Tests (Local Only)

These tests run locally via Docker/Testcontainers. They are **not** part of CI.

## Prerequisites

- Docker with KVM support (for Android emulator)
- Node.js 24+
- Web app and APK are rebuilt automatically by the WDIO prepare hooks

## Run

```bash
# From repo root
cd e2e
bun install
bun run test        # Runs WDIO (NOT 'bun test' which is Bun's native runner)

# View Allure report
bun run test:allure
```

**Important**: Use `bun run test`, NOT `bun test`. The latter runs Bun's native test runner
which does not work with WDIO test specs.

## What's tested

- **Scenario A**: Web hosts channel → Android joins → voice connection → web sends a file to Android
- **Scenario B**: Android hosts channel → Web joins → voice connection

Video, folder-transfer, and app-restart helpers were removed until those specs exist.

## Monitoring

- Android emulator UI: http://localhost:6080 (noVNC)
- Appium: http://localhost:4723
- Allure report: `bun run test:allure`

## Architecture

- **Framework**: WebdriverIO v9 (unified web + mobile)
- **Containers**: Testcontainers (Node.js) manages Coturn, PeerJs, Web, Android
- **Page Objects**: shared `ChannelPage` DOM driver; `WebChannelPage` and
  `AndroidChannelPage` only add platform setup
- **APK management**: Always rebuilt before a run with the e2e web URL

## Notes

- Uses local coturn (STUN/TURN) and peerjs-server (signaling) in Docker
- Chrome uses fake media devices (no real mic/camera needed)
- Android emulator needs KVM (`/dev/kvm`)
- Tests are single-worker (P2P connections are stateful)
