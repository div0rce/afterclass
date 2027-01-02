// The iPhone app draws the hall, the ground and the sky round a room itself (docs/IOS.md §1f). The halls come
// to it from the API, as they come to the page. This writes what it cannot be sent: the made-up hall and what
// the sky is made of (World.json), and the pictures and places its own drawing is held to (Checks/world.json).
// CI draws every one in Swift and compares. After changing a hall, the drawing or the sky, run
// `npx vitest run src/platform/native-world.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hallsOf } from '@quad/config/halls';
import type { hall, room } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { THUMB, thumbScene } from './room-hall';
import { LIGHTS, MARGIN, boundsOf, draw, groundColor, homeWindow, type Frame, type Picture, type Scene } from './world/draw';
import { FACES, boardSprite, busSprite, busTrip, litInk, shelterSprite, streetSpots, walkerSprite, walkersIn } from './world/life';
import { PLAIN_HALL } from './world/plain';
import { CLOUDS, FALLS, GLINT, LARGE, PAINT, PUFFS, RAYS, SEAS, SMALL, puffOf } from './world/sky';
import { HORIZON, SQUARE, fallingIn, moonRows, skyOver, skySpot, squaresFor } from './world/world';

const HALLS: readonly { readonly id: string; readonly look: hall.HallLook }[] = [{ id: 'plain', look: PLAIN_HALL }, ...hallsOf('ten_rutgers')];
const SEASONS = ['winter', 'spring', 'summer', 'fall'] as const;
const HOURS = ['dawn', 'day', 'dusk', 'night'] as const;
const WEATHERS = ['clear', 'cloud', 'rain', 'snow'] as const;

const WORLD = {
  plain: PLAIN_HALL,
  bands: Object.fromEntries(HOURS.map((h) => [h, { sky: LIGHTS[h].sky, dull: LIGHTS[h].dull }])),
  clouds: CLOUDS,
  puffs: PUFFS,
  paint: PAINT,
  stars: SMALL,
  bright: LARGE,
  glint: GLINT,
  rays: RAYS,
  seas: SEAS,
  falls: FALLS,
};

/** What moves on the block and stands by its road, each a small drawing. */
const RUNS = ['x', 'y'] as const;
const LIFE = {
  bus: Object.fromEntries(RUNS.map((run) => [run, busSprite(run)])),
  stop: Object.fromEntries(RUNS.map((run) => [run, shelterSprite(run)])),
  post: Object.fromEntries(RUNS.map((run) => [run, boardSprite(run)])),
  people: Array.from({ length: FACES }, (_, who) => [false, true].map((away) => ([0, 1] as const).map((step) => walkerSprite(who, away, step)))),
};

/** One number for a whole picture (FNV-1a over its size and its bytes), worked out the same way in Swift. */
function print(picture: Picture): number {
  let h = 0x811c9dc5;
  const take = (byte: number): void => void (h = Math.imul(h ^ byte, 0x01000193) >>> 0);
  for (const n of [picture.w & 255, picture.w >> 8, picture.h & 255, picture.h >> 8]) take(n);
  for (const byte of picture.data) take(byte);
  return h;
}

/** The frame of one square of the world, as the page cuts it. */
const square = (x: number, y: number): Frame => {
  const side = SQUARE + MARGIN * 2;
  return { w: side, h: side, ox: MARGIN - x * SQUARE, oy: MARGIN - y * SQUARE, horizon: MARGIN - HORIZON - y * SQUARE };
};

type Told = Omit<Scene, 'look' | 'homes'> & { readonly homes: readonly number[] };
interface Shot {
  readonly hall: string;
  readonly scene: Told;
  readonly frame: Frame;
  readonly print: number;
}

const shoot = (id: string, look: hall.HallLook, scene: Told, frame: Frame) => (): Shot => ({ hall: id, scene, frame, print: print(draw({ ...scene, look, homes: new Set(scene.homes) }, frame)) });

/** Every hall round a room, at an hour, in a season and in a weather that go round the list; and as the picture it is picked by. */
function everyHall(): (() => Shot)[] {
  return HALLS.flatMap(({ id, look }, i) => {
    const told = (n: number): Told => {
      const season = SEASONS[(i + n) % 4]!;
      const weather = n === 0 ? 'clear' : WEATHERS[(i + n) % 4]!;
      return { depth: n % 2 ? 112 : 80, under: Math.max(0, look.floors - 1) + (n === 2 ? 2 : 0), homes: n ? [1, 3] : [], whole: false, season, light: HOURS[(i + n * 3 + (i >> 2)) % 4]!, weather, white: season === 'winter' && i % 2 === 0 };
    };
    const thumb = thumbScene(look, SEASONS[i % 4]!);
    return [
      shoot(id, look, told(0), square(-1, 0)),
      shoot(id, look, told(1), square(0, 0)),
      shoot(id, look, told(2), square(0, -1)),
      shoot(id, look, told(3), square(1, 1)),
      shoot(id, look, { depth: thumb.depth, under: thumb.under, homes: [], whole: true, season: thumb.season, light: thumb.light, weather: thumb.weather, white: false }, THUMB),
    ];
  });
}

/** Two halls that differ in everything, in every season, hour and weather. */
function everySky(): (() => Shot)[] {
  const looks = [HALLS[0]!, HALLS.find((h) => h.look.lot.far === 'town')!];
  return SEASONS.flatMap((season, a) =>
    HOURS.flatMap((light, b) =>
      WEATHERS.map((weather, c) => {
        const { id, look } = looks[(a + b + c) % 2]!;
        return shoot(id, look, { depth: 80, under: 3, homes: [2], whole: false, season, light, weather, white: season === 'winter' && weather !== 'rain' }, { w: 220, h: 200, ox: 120, oy: 130, horizon: 34 });
      }),
    ),
  );
}

const lines = (value: object): string => `{\n${Object.entries(value).map(([key, part]) => `${JSON.stringify(key)}:${Array.isArray(part) && typeof part[0] === 'object' ? `[\n${part.map((p) => JSON.stringify(p)).join(',\n')}\n]` : JSON.stringify(part)}`).join(',\n')}\n}\n`;

const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../../${path}`, import.meta.url)), 'utf8');

describe('the world round a room in the iPhone app', () => {
  it('is drawn and compared in CI, not only compiled', () => {
    expect(read('.github/workflows/ci.yml')).toContain('swiftc -O apps/ios/Afterclass/Rules/*.swift apps/ios/Checks/*.swift');
    expect(read('apps/ios/Checks/main.swift')).toMatch(/^worldChecks\(\)$/m);
  });

  // Dec 26: UserDefaults gave the app no text for words in braces, so all ten pictures were of the feed and the run called them good.
  it('is photographed at halls there are, and a picture of another screen fails the run', () => {
    const run = read('scripts/ios/pictures.mjs');
    const named = [...run.matchAll(/hall: '([^']+)'/g)].map((m) => m[1]!);
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((id) => !HALLS.some((one) => one.id === id))).toEqual([]);
    expect(run).toMatch(/\{ asks: 'GET \/api\/v1\/room\/halls' \}, '-rehearse-world'/);
    expect(read('apps/ios/Afterclass/Rehearsal.swift')).not.toContain('forKey: "rehearse-world"');
  });

  it('has the site\'s made-up hall, clouds, stars and weather', async () => {
    await expect(lines(WORLD)).toMatchFileSnapshot('../../../ios/Afterclass/World.json');
  });

  it('has the site\'s bus, its stop, the campus board and the people on the walks', async () => {
    await expect(`${JSON.stringify(LIFE)}\n`).toMatchFileSnapshot('../../../ios/Afterclass/Life.json');
  });

  it('is held to the site\'s own pictures of every hall and every sky', async () => {
    // A breath between two pictures: the runner counts a minute without a word from its worker as an error.
    const shots: Shot[] = [];
    for (const take of [...everyHall(), ...everySky()]) {
      shots.push(take());
      await new Promise((go) => setImmediate(go));
    }
    // Snow and plain cloud light the ground alike, and one lawn is much like another: the rest all differ.
    expect(new Set(shots.map((s) => s.print)).size).toBeGreaterThan(300);
    const seen = [
      { x0: -120, y0: -260, x1: 90, y1: 210 },
      { x0: -700, y0: -900, x1: 640, y1: 700 },
      { x0: 300.5, y0: 40.25, x1: 520, y1: 480 },
    ];
    const checks = {
      halls: HALLS.map(({ id, look }) => ({ id, look })),
      shots,
      homes: HALLS.flatMap(({ id, look }) => [look.floors - 1, look.floors + 2].flatMap((under) => [1, 2, under].map((down) => ({ hall: id, under, down, ...homeWindow(look, under, down) })))),
      street: HALLS.flatMap(({ id, look }, i) => {
        const [depth, under, light, weather] = [i % 2 ? 112 : 80, look.floors, HOURS[i % 4]!, WEATHERS[(i >> 2) % 4]!];
        return {
          hall: id, depth, under, light, weather,
          ...(look.lot.bus ? { spots: streetSpots(look.lot, depth, under), bus: busTrip(look.lot.bus, depth, under) } : {}),
          walkers: walkersIn(look.lot, { light, weather }, depth, under),
        };
      }),
      inks: HOURS.flatMap((light) => WEATHERS.map((weather) => ({ light, weather, bus: busSprite('x').layers.map((l) => litInk(l, light, weather)) }))),
      bounds: HALLS.map(({ id, look }) => ({ hall: id, depth: 80, under: look.floors, ...boundsOf(look, 80, look.floors) })),
      grounds: SEASONS.flatMap((season) => HOURS.flatMap((light) => WEATHERS.map((weather) => {
        const sky: room.Sky = { season, light, weather, white: season === 'winter' };
        const [r = 0, g = 0, b = 0] = (groundColor({ season, light, weather, white: season === 'winter' }).match(/\d+/g) ?? []).map(Number);
        return { sky, ground: r * 65536 + g * 256 + b, puff: puffOf(light, weather), falling: fallingIn(sky) };
      }))),
      views: seen.map((s) => ({
        seen: s,
        // The page asks for the squares of a view grown to whole ones, a little past its edges.
        squares: squaresFor({ x0: Math.floor((s.x0 - 40) / SQUARE) * SQUARE, y0: Math.floor((s.y0 - 40) / SQUARE) * SQUARE, x1: Math.ceil((s.x1 + 40) / SQUARE) * SQUARE, y1: Math.ceil((s.y1 + 40) / SQUARE) * SQUARE })
          .map(([x, y]) => [x, y])
          .sort((a, b) => a[1]! - b[1]! || a[0]! - b[0]!),
        over: skyOver(s),
        spots: [0, 0.2, 0.5, 0.83, 1].map((at) => ({ at, x: skySpot(at, skyOver(s).span).x, y: skySpot(at, skyOver(s).span).y + HORIZON })),
      })),
      moons: [0.03, 0.25, 0.4, 0.5, 0.6, 0.75, 0.97].map((phase) => ({ phase, rows: moonRows(phase, 9) })),
    };
    await expect(lines(checks)).toMatchFileSnapshot('../../../ios/Checks/world.json');
  }, 120_000);
});
