import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TENANTS } from '@quad/config';
import { RIDE_ART, RIDE_SIZE, RideScene, canShow, farRoad, rideShape, rideSky, signPath, type RideShape, type RideSide, type RideSky } from './ride-scene';

const SKIES: readonly RideSky[] = ['day', 'dusk', 'night'];
const SHAPES: readonly RideShape[] = ['phone', 'wide'];
const SIDES: readonly RideSide[] = ['left', 'right'];
const file = (name: string): string => path.join(path.dirname(fileURLToPath(import.meta.url)), 'ride', `${name}.png`);

/** An indexed PNG, read with the decoder Next brings along. */
const require = createRequire(import.meta.url);
const sharp = createRequire(require.resolve('next/package.json'))('sharp') as (file: string) => { ensureAlpha(): { raw(): { toBuffer(options: { resolveWithObject: true }): Promise<{ data: Buffer; info: { width: number; height: number } }> } } };
const pixels = (name: string) => sharp(file(name)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });

describe('the sky over the ride', () => {
  const at = (iso: string): RideSky => rideSky(new Date(iso), TENANTS.find((t) => t.place)!);

  it('is the one campus has right now', () => {
    expect(at('2027-02-02T17:00:00Z')).toBe('day'); // noon
    expect(at('2027-02-03T04:00:00Z')).toBe('night'); // eleven at night
    expect(at('2027-02-02T12:10:00Z')).toBe('dusk'); // ten past seven: sunrise is drawn as sunset is
  });

  it('turns from day to sunset to night in that order, every season', () => {
    for (const day of ['2027-01-15', '2027-04-15', '2027-07-15', '2027-10-15']) {
      const seen: RideSky[] = [];
      for (let hour = 12; hour < 24; hour += 1) {
        const sky = rideSky(new Date(`${day}T${hour}:30:00Z`), {});
        if (seen.at(-1) !== sky) seen.push(sky);
      }
      expect(seen, day).toEqual(['day', 'dusk', 'night']);
    }
  });
});

describe('the drawings of the ride', () => {
  it('are there for every sky, screen and side, at the size the page lays them out at', async () => {
    for (const sky of SKIES)
      for (const shape of SHAPES) {
        expect(Object.keys(RIDE_ART[sky][shape]).sort()).toEqual(['left', 'right', 'street']);
        for (const name of [`${sky}-${shape}`, ...SIDES.map((side) => `${sky}-${shape}-${side}`)]) {
          const { info } = await pixels(name);
          expect([info.width, info.height], name).toEqual([RIDE_SIZE[shape].w, RIDE_SIZE[shape].h]);
        }
      }
  });

  it('are light enough to be there on the tap: three pictures, under 160 KB', () => {
    for (const sky of SKIES)
      for (const shape of SHAPES) {
        const bytes = [`${sky}-${shape}`, ...SIDES.map((side) => `${sky}-${shape}-${side}`)].reduce((sum, name) => sum + statSync(file(name)).size, 0);
        expect(bytes / 1024, `${sky} ${shape}`).toBeLessThan(160);
      }
  });

  it('leave the street in view round the bus, and show a red bus', async () => {
    for (const sky of SKIES)
      for (const side of SIDES) {
        const { data } = await pixels(`${sky}-phone-${side}`);
        let clear = 0;
        let red = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] === 0) clear += 1;
          else if (data[i]! > 150 && data[i + 1]! < 70 && data[i + 2]! < 90) red += 1;
        }
        expect(clear / (data.length / 4), `${sky} ${side}`).toBeGreaterThan(0.3);
        expect(red, `${sky} ${side}`).toBeGreaterThan(5000);
      }
  });

  it('take the wide drawing on anything larger than a phone', () => {
    for (const [w, h] of [[375, 667], [390, 844], [440, 956]] as const) expect(rideShape(w, h), `${w}`).toBe('phone');
    for (const [w, h] of [[768, 1024], [844, 390], [1440, 900]] as const) expect(rideShape(w, h), `${w}`).toBe('wide');
  });
});

describe('the sign on the bus', () => {
  it('has lamps for every route a campus lists', () => {
    for (const t of TENANTS) for (const sign of t.transit ? [t.transit.weekday, t.transit.weekend, ...t.transit.homes.flatMap((h) => [h.weekday, h.weekend])] : []) expect(canShow(sign), sign).toBe(true);
    expect(canShow('LX!')).toBe(false);
  });

  it('is lit inside the dark box over the windscreen, whichever way the bus drives', async () => {
    for (const shape of SHAPES)
      for (const side of SIDES) {
        const { data, info } = await pixels(`night-${shape}-${side}`);
        for (const sign of ['LX', 'WKND 1']) {
          const points = [...signPath(sign, shape, side).matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
          expect(points.length).toBeGreaterThan(40);
          for (const [x, y] of points) {
            const at = (Math.floor(y) * info.width + Math.floor(x)) * 4;
            const brightest = Math.max(data[at]!, data[at + 1]!, data[at + 2]!);
            expect(data[at + 3]! > 0 && brightest < 90, `${sign} ${shape} ${side} at ${x},${y}: ${data[at]},${data[at + 1]},${data[at + 2]}`).toBe(true);
          }
        }
      }
  });

  it('reads left to right on both sides of the bus', () => {
    // The first lamp of an L is its whole left edge: it starts left of every lamp of the X.
    for (const side of SIDES) {
      const xs = [...signPath('LX', 'phone', side).matchAll(/M(-?[\d.]+)/g)].map((m) => Number(m[1]));
      expect(xs[0]!, side).toBeLessThan(Math.max(...xs));
      expect(Math.min(...xs), side).toBeCloseTo(xs[0]!, -1);
    }
  });
});

describe('the scene', () => {
  it('draws its own street and bus and names its sign', () => {
    const html = renderToStaticMarkup(<RideScene sky="dusk" shape="phone" side="left" sign="LX" />);
    expect(html).toContain('data-sign="LX"');
    expect(html.match(/<img /g)).toHaveLength(2);
  });

  it('hangs each picture under its own name', () => {
    for (const sky of SKIES)
      for (const shape of SHAPES) {
        // Here an imported picture is its address; in the built app it is `{ src, width, height }`.
        const { street, left, right } = RIDE_ART[sky][shape];
        expect([street, left, right].map((art) => /([\w-]+)\.png/.exec(String(art))?.[1])).toEqual([`${sky}-${shape}`, `${sky}-${shape}-left`, `${sky}-${shape}-right`]);
      }
  });

  it('brings the bus out of the point its road runs to, so it never leaves its lane', () => {
    const css = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'motion.css'), 'utf8');
    const origins = [...css.matchAll(/transform-origin: calc\(50% - var\(--mo-way\) \* ([\d.]+)%\) ([\d.]+)%/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(origins).toHaveLength(2);
    SHAPES.forEach((shape, i) => {
      // Far down the road (minus x is behind the bus), every line along it meets in one point.
      const [x, y] = farRoad(shape);
      expect(50 - origins[i]![0]!, shape).toBeCloseTo((x / RIDE_SIZE[shape].w) * 100, 0);
      expect(origins[i]![1]!, shape).toBeCloseTo((y / RIDE_SIZE[shape].h) * 100, 0);
    });
  });

  it('moves nothing but transforms, so a ride never makes the page lay out again', () => {
    const css = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'motion.css'), 'utf8');
    for (const [, body] of css.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)) for (const [, property] of (body ?? '').matchAll(/^\s+([a-z-]+):/gm)) expect(property).toBe('transform');
  });
});
