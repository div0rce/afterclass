// The clip Messages plays in place of the homepage's card. It is a baked file, so these are the
// checks that keep it true to the card: its last frame is the card, the file a phone downloads is a
// small plain MP4 of the card's size that can start playing before it has all arrived, and the head
// names it on the platform root only. OG_CLIP_DIR=<folder> writes the frames the file is baked from
// (scripts/build-preview-clip.mjs).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { CARD, cardResponse, homeCard } from './cards';
import { CLIP, CLIP_FPS, CLIP_HELD, CLIP_MOVING, clipMoments } from './clip';

async function frame(at: number): Promise<Buffer> {
  return Buffer.from(await (await cardResponse(await homeCard({ at }))).arrayBuffer());
}

/** The boxes at the top of an MP4, in order, and the picture size its video track declares. */
function mp4(bytes: Buffer): { boxes: string[]; width: number; height: number; seconds: number } {
  const boxes: string[] = [];
  for (let at = 0; at + 8 <= bytes.length; ) {
    const size = bytes.readUInt32BE(at);
    boxes.push(bytes.toString('latin1', at + 4, at + 8));
    if (size < 8) break;
    at += size;
  }
  const tkhd = bytes.indexOf('tkhd', 0, 'latin1');
  const version = bytes[tkhd + 4] ?? 0;
  const end = tkhd + 4 + (version === 1 ? 96 : 84);
  const mvhd = bytes.indexOf('mvhd', 0, 'latin1');
  const scale = bytes.readUInt32BE(mvhd + 16);
  const duration = bytes.readUInt32BE(mvhd + 20);
  return { boxes, width: bytes.readUInt32BE(end - 8) >>> 16, height: bytes.readUInt32BE(end - 4) >>> 16, seconds: duration / scale };
}

describe('the homepage clip', () => {
  it('ends on exactly the still card, and starts on the bare night', async () => {
    const still = await frame(1);
    expect(still.equals(Buffer.from(await (await cardResponse(await homeCard())).arrayBuffer()))).toBe(true);
    expect((await frame(0)).equals(still)).toBe(false);
    expect(clipMoments()).toHaveLength(CLIP_MOVING + 1);
    expect(clipMoments().at(-1)).toBe(1);
  });

  it('is a small MP4 of the card, playable before it has all arrived', () => {
    const bytes = readFileSync(join(process.cwd(), 'public', CLIP.url));
    const { boxes, width, height, seconds } = mp4(bytes);
    expect(boxes[0]).toBe('ftyp');
    // The index (moov) comes before the pictures (mdat), so a phone plays it as it downloads.
    expect(boxes.indexOf('moov')).toBeGreaterThan(0);
    expect(boxes.indexOf('moov')).toBeLessThan(boxes.indexOf('mdat'));
    expect({ width, height }).toEqual(CARD);
    expect(seconds).toBeCloseTo((CLIP_MOVING + CLIP_HELD) / CLIP_FPS, 1);
    // Messages gives a link 10 MB for everything it loads; a clip on cellular should be far under it.
    expect(bytes.length).toBeLessThan(1_000_000);
  });

  it('was baked from the card as it is drawn now', async () => {
    // The first, a middle and the last frame, hashed: redrawing the card or its entrance changes them,
    // and this fails until `node scripts/build-preview-clip.mjs` has baked the clip again.
    const hash = createHash('sha256');
    for (const at of [0, 0.5, 1]) hash.update(await frame(at));
    expect(hash.digest('hex')).toBe(readFileSync(join(process.cwd(), 'public/og/afterclass.sha256'), 'utf8').trim());
  });

  it('is named in the head, by its whole address, on the platform root and not on a game host', async () => {
    vi.stubEnv('AFTERCLASS_PLATFORM_HOST', 'afterclass.lol');
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    try {
      const { siteMetadata } = await import('./site-metadata');
      // Absolute, like the picture: a message app does not resolve a relative address.
      expect(siteMetadata('afterclass.lol', 'http').openGraph).toMatchObject({ videos: [{ url: `https://afterclass.lol${CLIP.url}`, type: 'video/mp4', width: 1200, height: 630 }] });
      // A forged Host header never becomes the address of a file a phone downloads.
      expect(siteMetadata('evil.example', 'https').openGraph).not.toHaveProperty('videos');
      expect(siteMetadata('quad.afterclass.lol', 'https').openGraph).not.toHaveProperty('videos');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  const dir = process.env['OG_CLIP_DIR'];
  it.skipIf(!dir)('writes its frames', async () => {
    mkdirSync(dir!, { recursive: true });
    const moments = clipMoments();
    for (const [i, at] of moments.entries()) writeFileSync(join(dir!, `f${String(i).padStart(3, '0')}.png`), await frame(at));
    const hash = createHash('sha256');
    for (const at of [0, 0.5, 1]) hash.update(await frame(at));
    writeFileSync(join(dir!, 'frames.sha256'), `${hash.digest('hex')}\n`);
  }, 120_000);
});
