/**
 * Generates the raster brand assets:
 *   public/icon-192.png, public/icon-512.png, public/apple-touch-icon.png,
 *   public/og.png
 *
 * Zero dependencies: a tiny RGBA canvas + PNG encoder on top of node:zlib.
 * Run with: bun scripts/gen-icons.ts
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

/* ------------------------------------------------------------- PNG codec */

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i] ?? 0;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, Buffer.from(data)])), 0);
  return Buffer.concat([len, typeBuf, Buffer.from(data), crc]);
}

function encodePNG(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(
      raw,
      y * (stride + 1) + 1,
    );
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

/* --------------------------------------------------------------- canvas */

type RGB = [number, number, number];

const TEAL: RGB = [45, 212, 191]; // #2dd4bf
const BG_TOP: RGB = [27, 47, 79]; // #1b2f4f
const BG_BOTTOM: RGB = [10, 16, 32]; // #0a1020
const WHITE: RGB = [230, 237, 247]; // #e6edf7

class Canvas {
  data: Uint8Array;

  constructor(
    public w: number,
    public h: number,
  ) {
    this.data = new Uint8Array(w * h * 4);
  }

  /** Source-over blend (all layers are opaque backgrounds or shapes). */
  blend(x: number, y: number, rgb: RGB, alpha: number): void {
    if (alpha <= 0 || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const a = Math.min(1, alpha);
    const i = (y * this.w + x) * 4;
    const d = this.data;
    const inv = 1 - a;
    d[i] = Math.round(rgb[0] * a + (d[i] ?? 0) * inv);
    d[i + 1] = Math.round(rgb[1] * a + (d[i + 1] ?? 0) * inv);
    d[i + 2] = Math.round(rgb[2] * a + (d[i + 2] ?? 0) * inv);
    d[i + 3] = Math.round(255 * a + (d[i + 3] ?? 0) * inv);
  }

  fillGradient(top: RGB, bottom: RGB): void {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const t = (x / this.w + y / this.h) / 2;
        const i = (y * this.w + x) * 4;
        this.data[i] = Math.round(top[0] + (bottom[0] - top[0]) * t);
        this.data[i + 1] = Math.round(top[1] + (bottom[1] - top[1]) * t);
        this.data[i + 2] = Math.round(top[2] + (bottom[2] - top[2]) * t);
        this.data[i + 3] = 255;
      }
    }
  }

  downsample(factor: number): Uint8Array {
    const size = this.w / factor;
    const out = new Uint8Array(size * size * 4);
    const n = factor * factor;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let r = 0,
          g = 0,
          b = 0,
          a = 0;
        for (let sy = 0; sy < factor; sy++) {
          for (let sx = 0; sx < factor; sx++) {
            const i = ((y * factor + sy) * this.w + x * factor + sx) * 4;
            r += this.data[i] ?? 0;
            g += this.data[i + 1] ?? 0;
            b += this.data[i + 2] ?? 0;
            a += this.data[i + 3] ?? 0;
          }
        }
        const o = (y * size + x) * 4;
        out[o] = r / n;
        out[o + 1] = g / n;
        out[o + 2] = b / n;
        out[o + 3] = a / n;
      }
    }
    return out;
  }
}

/* --------------------------------------------------------------- shapes */

function coverage(sd: number): number {
  if (sd <= -0.5) return 1;
  if (sd >= 0.5) return 0;
  return 0.5 - sd;
}

function fillCapsule(
  c: Canvas,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: number,
  rgb: RGB,
): void {
  const pad = r + 1;
  const x0 = Math.floor(Math.min(x1, x2) - pad);
  const xEnd = Math.ceil(Math.max(x1, x2) + pad);
  const y0 = Math.floor(Math.min(y1, y2) - pad);
  const yEnd = Math.ceil(Math.max(y1, y2) + pad);
  const bax = x2 - x1;
  const bay = y2 - y1;
  const len2 = bax * bax + bay * bay || 1;

  for (let y = y0; y < yEnd; y++) {
    for (let x = x0; x < xEnd; x++) {
      const px = x + 0.5 - x1;
      const py = y + 0.5 - y1;
      const h = Math.max(0, Math.min(1, (px * bax + py * bay) / len2));
      const dx = px - bax * h;
      const dy = py - bay * h;
      const cov = coverage(Math.hypot(dx, dy) - r);
      if (cov > 0) c.blend(x, y, rgb, cov);
    }
  }
}

function fillRingArc(
  c: Canvas,
  cx: number,
  cy: number,
  rIn: number,
  rOut: number,
  a0: number,
  a1: number,
  rgb: RGB,
): void {
  const R = rOut + 1;
  const x0 = Math.floor(cx - R);
  const xEnd = Math.ceil(cx + R);
  const y0 = Math.floor(cy - R);
  const yEnd = Math.ceil(cy + R);
  const midR = (rIn + rOut) / 2;
  const half = (rOut - rIn) / 2;
  const e0x = cx + Math.cos(a0) * midR;
  const e0y = cy + Math.sin(a0) * midR;
  const e1x = cx + Math.cos(a1) * midR;
  const e1y = cy + Math.sin(a1) * midR;

  for (let y = y0; y < yEnd; y++) {
    for (let x = x0; x < xEnd; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const dx = px - cx;
      const dy = py - cy;
      const d = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      let sd: number;
      if (ang >= a0 && ang <= a1) {
        sd = Math.max(rIn - d, d - rOut);
      } else {
        sd =
          Math.min(
            Math.hypot(px - e0x, py - e0y),
            Math.hypot(px - e1x, py - e1y),
          ) - half;
      }
      const cov = coverage(sd);
      if (cov > 0) c.blend(x, y, rgb, cov);
    }
  }
}

/* ----------------------------------------------------------------- mic */

const deg = (d: number) => (d * Math.PI) / 180;

/** HotMic mic glyph, sized/positioned by `s` (canvas-width-relative unit). */
function drawMic(c: Canvas, cx: number, cy: number, s: number): void {
  fillCapsule(c, cx, cy - 0.14 * s, cx, cy + 0.02 * s, 0.105 * s, TEAL);
  fillRingArc(
    c,
    cx,
    cy + 0.03 * s,
    0.165 * s,
    0.225 * s,
    deg(8),
    deg(172),
    TEAL,
  );
  fillCapsule(c, cx, cy + 0.245 * s, cx, cy + 0.31 * s, 0.032 * s, TEAL);
  fillCapsule(
    c,
    cx - 0.1 * s,
    cy + 0.32 * s,
    cx + 0.1 * s,
    cy + 0.32 * s,
    0.032 * s,
    TEAL,
  );
}

/* --------------------------------------------------------------- fonts */

const FONT: Record<string, string[]> = {
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  I: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "#####"],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
};

function fillRect(
  c: Canvas,
  x: number,
  y: number,
  w: number,
  h: number,
  rgb: RGB,
): void {
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  const x1 = Math.round(x + w);
  const y1 = Math.round(y + h);
  for (let yy = y0; yy < y1; yy++) {
    for (let xx = x0; xx < x1; xx++) c.blend(xx, yy, rgb, 1);
  }
}

function drawText(
  c: Canvas,
  text: string,
  x: number,
  y: number,
  s: number,
  rgb: RGB,
): void {
  let cursor = x;
  for (const ch of text) {
    const glyph = FONT[ch];
    if (!glyph) continue;
    for (let row = 0; row < glyph.length; row++) {
      const line = glyph[row] ?? "";
      for (let col = 0; col < line.length; col++) {
        if (line[col] === "#") {
          fillRect(c, cursor + col * s, y + row * s, s, s, rgb);
        }
      }
    }
    cursor += 5 * s + s; // glyph width + tracking
  }
}

/* ------------------------------------------------------------- outputs */

const OUT_DIR = fileURLToPath(new URL("../public", import.meta.url));
const SS = 4; // supersampling factor for smooth edges

function renderIcon(size: number): Uint8Array {
  const big = new Canvas(size * SS, size * SS);
  big.fillGradient(BG_TOP, BG_BOTTOM);
  const w = big.w;
  drawMic(big, w / 2, 0.446 * w, w);
  return big.downsample(SS);
}

function renderOg(width: number, height: number): Uint8Array {
  const big = new Canvas(width * SS, height * SS);
  big.fillGradient(BG_TOP, BG_BOTTOM);

  const s = 340 * SS; // mic size unit
  drawMic(big, 300 * SS, 297 * SS, s);

  const fontSize = 17 * SS;
  drawText(big, "HOTMIC", 560 * SS, 256 * SS, fontSize, WHITE);

  // accent bar under the wordmark
  fillRect(big, 560 * SS, 395 * SS, 595 * SS, 6 * SS, TEAL);

  return big.downsample(SS);
}

function writePng(
  name: string,
  width: number,
  height: number,
  rgba: Uint8Array,
) {
  const path = join(OUT_DIR, name);
  writeFileSync(path, encodePNG(width, height, rgba));
  console.log(`✓ ${name} (${width}×${height})`);
}

mkdirSync(OUT_DIR, { recursive: true });
writePng("icon-192.png", 192, 192, renderIcon(192));
writePng("icon-512.png", 512, 512, renderIcon(512));
writePng("apple-touch-icon.png", 180, 180, renderIcon(180));
writePng("og.png", 1200, 630, renderOg(1200, 630));
