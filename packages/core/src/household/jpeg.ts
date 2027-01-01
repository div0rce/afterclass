// @quad/core — what the server keeps of a chore photo (docs/HOUSEHOLD.md §4): the picture and nothing
// else. A phone writes where and when a photo was taken, and on what, beside the picture (Exif, XMP,
// comments, sometimes a whole video after the end). The file is rebuilt here from only the parts a
// JPEG needs to be drawn, so none of that is ever stored. Pure.

/** The most bytes a photo may be as it arrives. The page sends one well under this. */
export const PHOTO_MAX_BYTES = 600 * 1024;
/** The longest side a photo may have, in pixels. */
export const PHOTO_MAX_SIDE = 1600;
const PHOTO_MIN_SIDE = 16;

export interface CleanPhoto {
  readonly bytes: Uint8Array;
  readonly width: number;
  readonly height: number;
}

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
/** Tables and settings the picture is decoded with: quantization, Huffman, restart interval. */
const TABLES: ReadonlySet<number> = new Set([0xdb, 0xc4, 0xdd]);
/** The frames every browser draws: baseline, extended and progressive. */
const FRAMES: ReadonlySet<number> = new Set([0xc0, 0xc1, 0xc2]);
const isRestart = (m: number): boolean => m >= 0xd0 && m <= 0xd7;

/**
 * The photo with everything that is not the picture left out, or null when it is not a JPEG that can
 * be drawn, or is too large. Reads the whole file and never trusts a length in it.
 */
export function cleanPhoto(file: Uint8Array): CleanPhoto | null {
  const at = (i: number): number => file[i] ?? -1;
  if (file.length > PHOTO_MAX_BYTES || at(0) !== 0xff || at(1) !== SOI) return null;
  const kept: Uint8Array[] = [file.subarray(0, 2)];
  let size: { width: number; height: number } | null = null;
  let scans = 0;
  let i = 2;
  while (i < file.length) {
    if (at(i) !== 0xff) return null;
    while (at(i + 1) === 0xff) i++; // fill bytes before a marker
    const marker = at(i + 1);
    if (marker === EOI) {
      if (!size || scans === 0) return null;
      kept.push(new Uint8Array([0xff, EOI])); // whatever follows the end is left behind
      return { ...size, bytes: join(kept) };
    }
    const length = at(i + 2) * 256 + at(i + 3);
    const end = i + 2 + length;
    if (marker < 0xc0 || at(i + 3) < 0 || length < 2 || end > file.length) return null;
    if (FRAMES.has(marker)) {
      if (size || length < 8) return null;
      const height = at(i + 5) * 256 + at(i + 6);
      const width = at(i + 7) * 256 + at(i + 8);
      if (Math.min(width, height) < PHOTO_MIN_SIDE || Math.max(width, height) > PHOTO_MAX_SIDE) return null;
      size = { width, height };
      kept.push(file.subarray(i, end));
    } else if (TABLES.has(marker)) {
      kept.push(file.subarray(i, end));
    } else if (marker === SOS) {
      if (!size) return null;
      // The scan runs to the next marker that is neither a stuffed zero nor a restart.
      let j = end;
      while (j < file.length && !(at(j) === 0xff && at(j + 1) !== 0 && at(j + 1) !== 0xff && !isRestart(at(j + 1)))) j++;
      kept.push(file.subarray(i, j));
      scans++;
      i = j;
      continue;
    } else if (marker < 0xe0 || (marker > 0xef && marker !== 0xfe)) {
      return null; // not application data or a comment, and not a part this can vouch for
    }
    i = end;
  }
  return null; // cut off before its end
}

function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
