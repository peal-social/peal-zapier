/**
 * Generates assets/peal-icon-512.png (512x512 RGBA transparent PNG, 144 DPI)
 * from Peal's official 3-facet isometric cube geometry (.github/logo/peal-mark.svg).
 *
 * Satisfies Zapier Branding Guidelines & automated check M004:
 * - Square PNG >= 512x512px (strictly satisfies both 512px guidelines and 256px M004)
 * - RGBA mode with transparent background
 * - >= 72 DPI (embeds pHYs chunk at 144 DPI = 5669 px/m)
 * - No text inside the mark
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const SIZE = 512;
const SCALE = SIZE / 64; // 8px per SVG viewBox unit
const PIXELS_PER_METER_144_DPI = 5669;

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

type PathCmd =
  | { readonly kind: "M"; readonly x: number; readonly y: number }
  | { readonly kind: "L"; readonly x: number; readonly y: number }
  | {
      readonly kind: "Q";
      readonly cx: number;
      readonly cy: number;
      readonly x: number;
      readonly y: number;
    };

function sampleQuad(p0: Point, p1: Point, p2: Point, steps = 16): Point[] {
  const pts: Point[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const mt = 1 - t;
    pts.push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
    });
  }
  return pts;
}

function flattenPolygon(cmds: readonly PathCmd[]): Point[] {
  const poly: Point[] = [];
  let cur: Point = { x: 0, y: 0 };
  for (const cmd of cmds) {
    if (cmd.kind === "M" || cmd.kind === "L") {
      cur = { x: cmd.x, y: cmd.y };
      poly.push(cur);
    } else {
      const next: Point = { x: cmd.x, y: cmd.y };
      poly.push(...sampleQuad(cur, { x: cmd.cx, y: cmd.cy }, next));
      cur = next;
    }
  }
  return poly;
}

function parseHexRgb(hex: string): Rgb {
  const clean = hex.replace(/^#/, "");
  return {
    r: Number.parseInt(clean.slice(0, 2), 16),
    g: Number.parseInt(clean.slice(2, 4), 16),
    b: Number.parseInt(clean.slice(4, 6), 16),
  };
}

// Exact facet clip paths and highlight polygons from .github/logo/peal-mark.svg
const TOP_CLIP = flattenPolygon([
  { kind: "M", x: 11.13, y: 27.11 },
  { kind: "Q", cx: 9.83, cy: 26.36, x: 9.83, y: 24.86 },
  { kind: "L", x: 9.83, y: 22.4 },
  { kind: "Q", cx: 9.83, cy: 19.2, x: 12.6, y: 17.6 },
  { kind: "L", x: 29.23, y: 8 },
  { kind: "Q", cx: 32, cy: 6.4, x: 34.77, y: 8 },
  { kind: "L", x: 44.87, y: 13.83 },
  { kind: "Q", cx: 46.17, cy: 14.58, x: 44.87, y: 15.33 },
  { kind: "L", x: 26.46, y: 25.96 },
  { kind: "Q", cx: 24.9, cy: 26.86, x: 24.9, y: 28.66 },
  { kind: "L", x: 24.9, y: 33.56 },
  { kind: "Q", cx: 24.9, cy: 35.06, x: 23.6, y: 34.31 },
]);

const TOP_HIGHLIGHT = flattenPolygon([
  { kind: "M", x: 7.23, y: 17.7 },
  { kind: "L", x: 32, y: 3.4 },
  { kind: "L", x: 48.33, y: 13.33 },
  { kind: "L", x: 50.5, y: 14.58 },
  { kind: "L", x: 26.63, y: 27.86 },
]);

const RIGHT_CLIP = flattenPolygon([
  { kind: "M", x: 46.67, y: 16.37 },
  { kind: "Q", cx: 47.97, cy: 15.62, x: 49.27, y: 16.37 },
  { kind: "L", x: 51.4, y: 17.6 },
  { kind: "Q", cx: 54.17, cy: 19.2, x: 54.17, y: 22.4 },
  { kind: "L", x: 54.17, y: 41.6 },
  { kind: "Q", cx: 54.17, cy: 44.8, x: 51.4, y: 46.4 },
  { kind: "L", x: 41.3, y: 52.23 },
  { kind: "Q", cx: 40, cy: 52.98, x: 40, y: 51.48 },
  { kind: "L", x: 40, y: 30.22 },
  { kind: "Q", cx: 40, cy: 28.42, x: 38.44, y: 27.52 },
  { kind: "L", x: 34.2, y: 25.07 },
  { kind: "Q", cx: 32.9, cy: 24.32, x: 34.2, y: 23.57 },
]);

const RIGHT_HIGHLIGHT = flattenPolygon([
  { kind: "M", x: 56.77, y: 17.7 },
  { kind: "L", x: 56.77, y: 46.3 },
  { kind: "L", x: 40, y: 55.48 },
  { kind: "L", x: 37.84, y: 56.73 },
  { kind: "L", x: 38.27, y: 29.42 },
]);

const BOTTOM_LEFT_CLIP = flattenPolygon([
  { kind: "M", x: 38.2, y: 52.52 },
  { kind: "Q", cx: 38.2, cy: 54.02, x: 36.9, y: 54.77 },
  { kind: "L", x: 34.77, y: 56 },
  { kind: "Q", cx: 32, cy: 57.6, x: 29.23, y: 56 },
  { kind: "L", x: 12.6, y: 46.4 },
  { kind: "Q", cx: 9.83, cy: 44.8, x: 9.83, y: 41.6 },
  { kind: "L", x: 9.83, y: 29.94 },
  { kind: "Q", cx: 9.83, cy: 28.44, x: 11.13, y: 29.19 },
  { kind: "L", x: 29.54, y: 39.82 },
  { kind: "Q", cx: 31.1, cy: 40.72, x: 32.66, y: 39.82 },
  { kind: "L", x: 36.9, y: 37.37 },
  { kind: "Q", cx: 38.2, cy: 36.62, x: 38.2, y: 38.12 },
]);

const BOTTOM_LEFT_HIGHLIGHT = flattenPolygon([
  { kind: "M", x: 32, y: 60.6 },
  { kind: "L", x: 7.23, y: 46.3 },
  { kind: "L", x: 7.66, y: 27.19 },
  { kind: "L", x: 7.66, y: 24.69 },
  { kind: "L", x: 31.1, y: 38.72 },
]);

interface Facet {
  readonly clip: readonly Point[];
  readonly base: Rgb;
  readonly highlightPoly: readonly Point[];
  readonly highlight: Rgb;
}

const FACETS: readonly Facet[] = [
  {
    clip: TOP_CLIP,
    base: parseHexRgb("#e3a800"),
    highlightPoly: TOP_HIGHLIGHT,
    highlight: parseHexRgb("#ffca00"),
  },
  {
    clip: RIGHT_CLIP,
    base: parseHexRgb("#9278f5"),
    highlightPoly: RIGHT_HIGHLIGHT,
    highlight: parseHexRgb("#b9a6ff"),
  },
  {
    clip: BOTTOM_LEFT_CLIP,
    base: parseHexRgb("#2840bd"),
    highlightPoly: BOTTOM_LEFT_HIGHLIGHT,
    highlight: parseHexRgb("#415eee"),
  },
];

function pointInPolygon(x: number, y: number, poly: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const pi = poly[i];
    const pj = poly[j];
    if (!pi || !pj) continue;
    const intersects =
      pi.y > y !== pj.y > y &&
      x < ((pj.x - pi.x) * (y - pi.y)) / (pj.y - pi.y) + pi.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i] ?? 0;
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const typeBytes = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBytes, data, crc]);
}

export function renderPealIconPng(): Buffer {
  const sub = 4;
  const totalSamples = sub * sub;
  const raw = Buffer.alloc(SIZE * (1 + SIZE * 4));

  for (let py = 0; py < SIZE; py += 1) {
    const rowOffset = py * (1 + SIZE * 4);
    raw[rowOffset] = 0; // filter type 0 (None)
    for (let px = 0; px < SIZE; px += 1) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let hits = 0;

      for (let sy = 0; sy < sub; sy += 1) {
        const y = (py + (sy + 0.5) / sub) / SCALE;
        for (let sx = 0; sx < sub; sx += 1) {
          const x = (px + (sx + 0.5) / sub) / SCALE;
          for (const facet of FACETS) {
            if (pointInPolygon(x, y, facet.clip)) {
              const color = pointInPolygon(x, y, facet.highlightPoly)
                ? facet.highlight
                : facet.base;
              rSum += color.r;
              gSum += color.g;
              bSum += color.b;
              hits += 1;
              break;
            }
          }
        }
      }

      const idx = rowOffset + 1 + px * 4;
      if (hits > 0) {
        raw[idx] = Math.round(rSum / hits);
        raw[idx + 1] = Math.round(gSum / hits);
        raw[idx + 2] = Math.round(bSum / hits);
        raw[idx + 3] = Math.round((hits / totalSamples) * 255);
      } else {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const phys = Buffer.alloc(9);
  phys.writeUInt32BE(PIXELS_PER_METER_144_DPI, 0);
  phys.writeUInt32BE(PIXELS_PER_METER_144_DPI, 4);
  phys[8] = 1; // unit: meters

  const idat = deflateSync(raw, { level: 9 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("pHYs", phys),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

const scriptPath = fileURLToPath(import.meta.url);
if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  const outPath = path.resolve(
    path.dirname(scriptPath),
    "..",
    "assets",
    "peal-icon-512.png"
  );
  mkdirSync(path.dirname(outPath), { recursive: true });
  const png = renderPealIconPng();
  writeFileSync(outPath, png);
  console.log(`Generated ${outPath} (${SIZE}x${SIZE} RGBA, 144 DPI, ${png.length} bytes)`);
}
