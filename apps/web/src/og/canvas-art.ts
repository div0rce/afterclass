// apps/web — the live Quad canvas as a PNG for link previews. The API's public snapshot (the same one
// the canvas page paints from) is cropped to the part people have painted and scaled up with hard
// pixel edges. Returns null when there is nothing to show, so the card falls back to Quad's cover.
import { crc32, deflateSync } from 'node:zlib';
import { colorHexForValue } from '@quad/config';
import type { dto } from '@quad/core';
import { isCanvasMetaResponse, isCanvasSnapshotResponse } from '@/lib/api-response';
import { getJsonAs } from '@/lib/server-api';

const EMPTY_HEX = '#F4F4F4';
/** The smallest square shown: a few early pixels still read as pixels, not as a blur. */
const MIN_SIDE = 24;
/** Fewer painted cells than this shows Quad's cover instead. */
const MIN_CELLS = 12;

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** An 8-bit RGB PNG from `rgb` (width*height*3 bytes, row-major). */
export function encodePng(width: number, height: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // truecolor
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function rgbOf(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace('#', '').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * The painted part of a canvas, squared and padded, drawn at `px`×`px` with nearest-neighbor scaling.
 * Null for a canvas with almost nothing painted yet.
 */
export function paintedSquarePng(snapshot: dto.CanvasSnapshotResponse, palette: string, px: number): Buffer | null {
  const cells = snapshot.cells.filter((c) => c.x >= 0 && c.y >= 0 && c.x < snapshot.width && c.y < snapshot.height);
  // A stray pixel or two in a blank frame reads as a broken image, so the cover stands in until there's a drawing.
  if (cells.length < MIN_CELLS) return null;
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const c of cells) {
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x);
    maxY = Math.max(maxY, c.y);
  }
  // A square around the painted area with a little margin, kept inside the canvas.
  const fullSide = Math.min(snapshot.width, snapshot.height);
  const side = Math.min(fullSide, Math.max(MIN_SIDE, Math.ceil(Math.max(maxX - minX + 1, maxY - minY + 1) * 1.15)));
  const clamp = (lo: number, hi: number, span: number, limit: number) => Math.max(0, Math.min(limit - span, Math.floor((lo + hi + 1 - span) / 2)));
  const left = clamp(minX, maxX, side, snapshot.width);
  const top = clamp(minY, maxY, side, snapshot.height);

  const grid = new Array<string>(side * side).fill(EMPTY_HEX);
  for (const c of cells) {
    const x = c.x - left;
    const y = c.y - top;
    if (x >= 0 && y >= 0 && x < side && y < side) grid[y * side + x] = colorHexForValue(palette, c.color, EMPTY_HEX);
  }
  return gridPng(grid, side, px);
}

/** A `side`×`side` grid of hex colors (row-major) drawn at `px`×`px` with hard pixel edges. */
export function gridPng(grid: readonly string[], side: number, px: number): Buffer {
  const rgb = new Uint8Array(px * px * 3);
  for (let y = 0; y < px; y++) {
    const row = Math.floor((y * side) / px) * side;
    for (let x = 0; x < px; x++) rgb.set(rgbOf(grid[row + Math.floor((x * side) / px)] ?? EMPTY_HEX), (y * px + x) * 3);
  }
  return encodePng(px, px, rgb);
}

// ponytail: one process-wide cache, one entry per host; a shared cache if the web app ever runs on more than one process.
const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; png: Buffer | null }>();

/** The live canvas on `host`, as a PNG data URL, at most five minutes old. Null when unavailable or empty. */
export async function liveCanvasDataUrl(host: string, px: number): Promise<string | null> {
  const hit = cache.get(host);
  let png = hit && Date.now() - hit.at < TTL_MS ? hit.png : undefined;
  if (png === undefined) {
    const [meta, snapshot] = await Promise.all([getJsonAs(host, '/api/v1/canvas/current'), getJsonAs(host, '/api/v1/canvas/current/snapshot', 3000)]);
    png = isCanvasMetaResponse(meta) && isCanvasSnapshotResponse(snapshot) ? paintedSquarePng(snapshot, meta.palette, px) : null;
    // A failed read is remembered too, so a down API is not asked again by every preview.
    cache.set(host, { at: Date.now(), png });
  }
  return png ? `data:image/png;base64,${png.toString('base64')}` : null;
}
