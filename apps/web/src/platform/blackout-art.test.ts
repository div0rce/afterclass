// Blackout's pictures (docs/BLACKOUT.md §5): what is committed is what the drawing code draws now, every
// window is where the list says it is, and a campus's config agrees with the drawing it names.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { TENANTS } from '@quad/config';
import list from './blackout-halls.json';
import { drawnHall, litPanes, paneOf } from './blackout-hall';
// @ts-expect-error -- a script, with no types of its own
import { CARD, DRAWN, bakeCard, bakeHall, hashOf, png } from '../../../../scripts/blackout/bake.mjs';

const halls = list as unknown as Record<string, { drawn: Record<string, string>; w: number; h: number; windows: number[][]; rest: number[][] }>;

/** A PNG's own pixels and palette. The packed bytes differ between versions of zlib; these do not. */
function inside(bytes: Buffer): string {
  const parts: string[] = [];
  for (let at = 8; at < bytes.length; ) {
    const size = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const body = bytes.subarray(at + 8, at + 8 + size);
    if (type !== 'IEND') parts.push(`${type}:${(hashOf as (b: Uint8Array) => string)(type === 'IDAT' ? inflateSync(body) : body)}`);
    at += size + 12;
  }
  return parts.join(' ');
}

describe("Blackout's halls", () => {
  it.each((DRAWN as { art: string }[]).map((d) => [d.art, d] as const))('%s is committed as the code draws it', (art, each) => {
    const baked = bakeHall(each);
    const pictures = { ...baked.pictures, ...(art === CARD ? { 'card.png': bakeCard(each) } : {}) } as Record<string, { data: Uint8Array }>;
    const again = 'drawn differently now: run node --experimental-strip-types scripts/build-blackout-art.mjs';
    expect(halls[art]!.windows, again).toEqual(baked.windows);
    expect(halls[art]!.rest, again).toEqual(baked.rest);
    expect(Object.keys(halls[art]!.drawn).sort()).toEqual(Object.keys(pictures).sort());
    for (const [file, picture] of Object.entries(pictures)) {
      expect((hashOf as (b: Uint8Array) => string)(picture.data), `${file} is ${again}`).toBe(halls[art]!.drawn[file]);
      expect(inside(readFileSync(path.join(process.cwd(), 'public/blackout', file))), `${file} is ${again}`).toBe(inside((png as (p: unknown) => Buffer)(picture)));
    }
  }, 30_000);

  it('are the halls the config names, with as many windows as were drawn', () => {
    const named = TENANTS.flatMap((t) => t.launch?.blackout ?? []);
    expect(named.length).toBeGreaterThan(0);
    for (const h of named) expect(drawnHall(h.art)?.windows.length, h.art).toBe(h.windows);
  });

  it('have every window on the picture, and no two on top of each other', () => {
    for (const [art, it] of Object.entries(halls)) {
      const centers = new Set(it.windows.map(([x, y, w, h]) => `${x! + w! / 2}:${y! + h! / 2}`));
      expect(centers.size, art).toBe(it.windows.length);
      for (const [x, y, w, h] of [...it.windows, ...it.rest]) expect(x! >= 0 && y! >= 0 && x! + w! <= it.w && y! + h! <= it.h, art).toBe(true);
    }
  });
});

describe('the lit windows of a night', () => {
  const livi = drawnHall('livi')!;
  it('only ever grow as more people come, and are in another order the next night', () => {
    const five = litPanes(livi, 'livi', '2027-01-20', 5);
    expect(five).toHaveLength(5);
    expect(litPanes(livi, 'livi', '2027-01-20', 9).slice(0, 5)).toEqual(five);
    expect(litPanes(livi, 'livi', '2027-01-21', 5)).not.toEqual(five);
    expect(litPanes(livi, 'livi', '2027-01-20', 0)).toEqual([]);
  });

  it('mark the window the server says is yours, which is one of the lit ones', () => {
    expect(paneOf(livi, 'livi', '2027-01-20', 4)).toEqual(litPanes(livi, 'livi', '2027-01-20', 5)[4]);
    expect(paneOf(livi, 'livi', '2027-01-20', 500)).toBeNull();
  });

  it('take the door and the slivers with them once the hall is full', () => {
    expect(litPanes(livi, 'livi', '2027-01-20', livi.windows.length)).toHaveLength(livi.windows.length + livi.rest.length);
  });
});
