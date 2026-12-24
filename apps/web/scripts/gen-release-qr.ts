/**
 * Regenerate the README's release QR (`.github/release-qr.svg`).
 *
 * Run after cutting a GitHub release:
 *   bun scripts/gen-release-qr.ts <apk-download-url> [outfile]
 * e.g.
 *   bun scripts/gen-release-qr.ts \
 *     https://github.com/audrysbut/hotmic/releases/download/v0.1.0/hotmic-v0.1.0-debug.apk
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import qrcode from "qrcode";

const [url, out = "../../.github/release-qr.svg"] = process.argv.slice(2);
if (!url) {
  console.error(
    "usage: bun scripts/gen-release-qr.ts <apk-download-url> [outfile]",
  );
  process.exit(1);
}

const svg = await qrcode.toString(url, {
  type: "svg",
  margin: 2,
  errorCorrectionLevel: "M",
  color: { dark: "#0f172aff", light: "#ffffffff" },
});
// Accessibility: Biome's noSvgWithoutTitle — keep the generator compliant.
const titled = svg.replace(
  /^<svg([^>]*)>/,
  "<svg$1><title>HotMic APK download QR</title>",
);
writeFileSync(resolve(out), `${titled}\n`);
console.log(`wrote ${out} for ${url}`);
