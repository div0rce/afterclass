// A picture of nobody, for the suites that start a character from a photo (docs/CHARACTER.md §4a): a person
// painted as flat shapes, as a PNG. No photo of a real person is, or may be, in this repository.
import { deflateSync } from 'node:zlib';

const SKIN = [195, 133, 95];
const HAIR = [46, 33, 26];
const SHIRT = [45, 95, 184];
const WALL = [205, 210, 206];

/** The color at a spot, in points of a 180 by 240 frame with the face in the middle of it. */
function at(x, y) {
  const u = (x - 90) / 42;
  const v = (y - 112) / 56;
  const face = u * u + v * v;
  const shade = (color, by) => color.map((c) => Math.max(0, Math.min(255, c + by)));
  if (face <= 1) {
    if (Math.abs(Math.abs(u) - 0.4) < 0.09 && Math.abs(v + 0.12) < 0.09) return [24, 18, 18];
    if (Math.abs(Math.abs(u) - 0.4) < 0.17 && Math.abs(v + 0.34) < 0.03) return HAIR;
    if (Math.abs(u) < 0.24 && Math.abs(v - 0.5 + u * u * 1.6) < 0.035) return [150, 78, 70];
    return shade(SKIN, -14 * u);
  }
  if (Math.abs(u) < 1.55 && v < 1.9 && u * u * 0.5 + Math.min(v, 0) ** 2 * 0.55 < 1.12 && !(Math.abs(u) < 0.55 && v > 0.9)) return shade(HAIR, x % 3 < 1 ? 12 : 0);
  if (Math.abs(u) < 0.5 && v > 0 && v < 1.6) return shade(SKIN, -26);
  if (v > 1.45 + u * u * 0.05 && Math.abs(u) < 2.05) return SHIRT;
  return shade(WALL, -y / 12);
}

const TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0xedb88320 : n >>> 1;
  return n >>> 0;
});
function chunk(name, body) {
  const data = Buffer.concat([Buffer.from(name, 'latin1'), body]);
  const crc = data.reduce((c, byte) => TABLE[(c ^ byte) & 255] ^ (c >>> 8), 0xffffffff);
  const out = Buffer.alloc(data.length + 8);
  out.writeUInt32BE(body.length, 0);
  data.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, data.length + 4);
  return out;
}

/** The PNG. `size` is how many of its pixels one point of the frame takes. */
export function paintedPhoto(size = 4) {
  const [width, height] = [180 * size, 240 * size];
  const rows = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) rows.set(at(x / size, y / size), y * (width * 3 + 1) + 1 + x * 3);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
