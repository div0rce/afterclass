// The world round a room (docs/ROOM.md §2b): the drawing is the same however it is cut into squares,
// changes with what it is told and only that, and the sky's bodies stand where they should.
import { afterEach, describe, expect, it } from 'vitest';
import { hallsOf } from '@quad/config/halls';
import { hall, type room } from '@quad/core';
import { THUMB, byZone, thumbScene } from '../room-hall';
import { STORY } from '../room-outside';
import { MARGIN, boundsOf, draw, groundColor, homeWindow, nearWing, type Scene } from './draw';
import { PLAIN_HALL } from './plain';
import { HORIZON, SQUARE, fallingIn, moonRows, skyOver, skySpot, squaresFor } from './world';

const HALLS = hallsOf('ten_rutgers');
const look = (id: string): hall.HallLook => HALLS.find((h) => h.id === id)!.look;
const scene = (over: Partial<Scene> = {}): Scene => ({ look: PLAIN_HALL, depth: 80, under: 3, homes: new Set<number>(), season: 'summer', light: 'day', weather: 'clear', white: false, ...over });
const frame = { w: 160, h: 120, ox: 60, oy: 20, horizon: -76 };
const print = (s: Scene, f = frame): string => Buffer.from(draw(s, f).data.buffer).toString('base64');

// A breath between two tests: the runner counts a minute without a word from its worker as an error, and on GitHub's machine these take one together.
afterEach(() => new Promise<void>((go) => setImmediate(go)));

describe('the drawing of a hall and its block', () => {
  it('is the same every time', () => {
    expect(print(scene())).toBe(print(scene()));
  });

  it('meets itself where two squares meet, so the picture has no seams', () => {
    for (const s of [scene({ look: look('tinsley') }), scene({ look: look('honors-college'), light: 'night' }), scene({ look: look('verve'), weather: 'snow', white: true })]) {
      const whole = draw(s, { w: 200 + MARGIN * 2, h: 140 + MARGIN * 2, ox: 60 + MARGIN, oy: 60 + MARGIN, horizon: 60 + MARGIN - HORIZON });
      const x0 = 90;
      const y0 = 50;
      const part = draw(s, { w: 100 + MARGIN * 2, h: 80 + MARGIN * 2, ox: 60 + MARGIN - x0, oy: 60 + MARGIN - y0, horizon: 60 + MARGIN - HORIZON - y0 });
      let off = 0;
      for (let y = 0; y < 80; y++) for (let x = 0; x < 100; x++) {
        const a = ((y + y0 + MARGIN) * (200 + MARGIN * 2) + x + x0 + MARGIN) * 4;
        const b = ((y + MARGIN) * (100 + MARGIN * 2) + x + MARGIN) * 4;
        for (let c = 0; c < 4; c++) if (whole.data[a + c] !== part.data[b + c]) { off++; break; }
      }
      expect(off).toBe(0);
    }
  });

  it('is another picture for every season, hour and weather', () => {
    const prints = [
      ...(['winter', 'spring', 'summer', 'fall'] as const).map((season) => print(scene({ season }), { ...frame, oy: -120, horizon: -300 })),
      ...(['dawn', 'dusk', 'night'] as const).map((light) => print(scene({ light }), { ...frame, oy: -120, horizon: -300 })),
      print(scene({ weather: 'rain' }), { ...frame, oy: -120, horizon: -300 }),
      print(scene({ weather: 'snow', white: true }), { ...frame, oy: -120, horizon: -300 }),
    ];
    expect(new Set(prints).size).toBe(prints.length);
  });

  it('tells every hall from every other in the picture it is picked by', () => {
    const prints = new Map<string, string>();
    for (const h of HALLS) {
      const key = print(thumbScene(h.look, 'fall'), THUMB);
      expect(prints.get(key), h.id).toBeUndefined();
      prints.set(key, h.id);
    }
  }, 60_000);

  it('is drawn over ground of its own color, so a square not there yet is not a hole', () => {
    for (const over of [{}, { season: 'fall', light: 'dusk' }, { light: 'night' }, { weather: 'rain' }, { season: 'winter', weather: 'cloud', white: true }] as const) {
      const s = scene(over);
      const { data } = draw(s, { w: 160, h: 120, ox: 700, oy: -300, horizon: -500 });
      const mean = [0, 1, 2].map((c) => data.reduce((n, v, i) => (i % 4 === c ? n + v : n), 0) / (data.length / 4));
      const plain = groundColor(s).match(/\d+/g)!.map(Number);
      for (const c of [0, 1, 2]) expect(Math.abs(plain[c]! - mean[c]!), JSON.stringify(over)).toBeLessThan(28);
    }
  });

  it('leaves the sky clear over the horizon and covers everything under it', () => {
    const { data } = draw(scene({ under: 2 }), { w: 300, h: 300, ox: 150, oy: 260, horizon: 260 - HORIZON });
    let sky = 0;
    for (let y = 0; y < 300; y++) for (let x = 0; x < 300; x++) {
      const alpha = data[(y * 300 + x) * 4 + 3]!;
      if (alpha === 0) sky++;
      else if (alpha !== 255) expect.fail(`see-through at ${x},${y}`);
      if (alpha === 0 && y >= 260 - HORIZON) expect.fail(`a hole at ${x},${y}`);
    }
    expect(sky).toBeGreaterThan(300 * 40);
  });

  it('knows how much of the screen a whole hall takes', () => {
    for (const h of HALLS) {
      const box = boundsOf(h.look, 80, h.look.floors - 1);
      expect(box.x1 - box.x0, h.id).toBeGreaterThan(200);
      expect(box.y0, h.id).toBeLessThan(0);
      // The near corner on the ground: the room's front corner, and the storeys under it.
      expect(box.y1, h.id).toBeGreaterThanOrEqual(104 + (h.look.floors - 1) * STORY);
    }
    const low = boundsOf(PLAIN_HALL, 80, 3);
    expect(boundsOf(PLAIN_HALL, 80, 5).y1 - low.y1).toBe(2 * STORY);
  });
});

describe('a friend’s window', () => {
  const every = [...HALLS, { id: 'plain', look: PLAIN_HALL }];
  const differ = (look: hall.HallLook, light: Scene['light'], down: number): { readonly all: number; readonly own: number } => {
    const frame = { w: 260, h: 180, ox: 100, oy: 10, horizon: 0 }; // the friend's storey and what is round it: every hall is drawn four times
    const under = look.floors - 1;
    const [bare, lived] = [new Set<number>(), new Set([down])].map((homes) => draw(scene({ look, under, light, homes }), frame));
    const pane = homeWindow(look, under, down);
    let all = 0;
    let own = 0;
    for (let i = 0; i < frame.w * frame.h; i++) {
      if ([0, 1, 2].every((c) => bare!.data[i * 4 + c] === lived!.data[i * 4 + c])) continue;
      all++;
      // Back from the screen to the long wall: along it from its far end, and down from this storey's ceiling.
      const u = (i % frame.w) - frame.ox + 80;
      const v = Math.floor(i / frame.w) - frame.oy - 40 - u / 2 - (down - 1) * STORY;
      if (u >= 128 - pane.at - pane.w && u < 128 - pane.at && v >= pane.top - 1 && v <= pane.top + pane.h + 1) own++;
    }
    return { all, own };
  };

  it('is one of the hall’s own: the same size, whole, on every storey but a street floor of shop glass', () => {
    for (const { id, look: l } of every) {
      const wing = l.wings[nearWing(l)]!;
      for (const under of [l.floors - 1, 23]) for (let down = 1; down <= under; down++) {
        const pane = homeWindow(l, under, down);
        const own = hall.skinOf(l, wing, under - down, wing.floors ?? under + 1 + (wing.rise ?? 0))?.windows;
        expect(pane.at >= 0 && pane.at + pane.w <= 128, `${id} ${down} down`).toBe(true);
        expect(pane.top >= 0 && pane.top + pane.h <= STORY, `${id} ${down} down`).toBe(true);
        if (!own) expect(under - down, id).toBe(0);
        else expect([pane.w, pane.h, hall.windowsAlong(own, under - down, 128).includes(pane.at)], `${id} ${down} down`).toEqual([own.w, own.h, true]);
      }
    }
  });

  // Jan 1, 2027: a friend's floor had large white-framed windows of its own, unlike every other on the building.
  // A hall at a time: all of them in one test ran past its time on GitHub's machine.
  describe.each(['day', 'night'] as const)('by %s', (light) => {
    it.each(every)('differs from the floor without a friend in nothing but the light behind its glass: $id', ({ look: l }) => {
      const { all, own } = differ(l, light, 1);
      expect(all).toBe(own);
      // By day glass is never warm, so all of it changes; by night it may have been lit already.
      if (light === 'day') expect(own).toBeGreaterThan(80);
    });
  });
});

describe('the squares that are drawn', () => {
  it('cover what is seen, nearest the middle first, and never the same one twice', () => {
    const seen = { x0: -130, y0: -90, x1: 260, y1: 400 };
    const squares = squaresFor(seen);
    expect(new Set(squares.map(String)).size).toBe(squares.length);
    for (const [px, py] of [[-130, -90], [259, 399], [0, 0], [-130, 399]] as const) expect(squares.some(([x, y]) => px >= x * SQUARE && px < (x + 1) * SQUARE && py >= y * SQUARE && py < (y + 1) * SQUARE)).toBe(true);
    expect(squares[0]).toEqual([0, 0]);
    expect(squares.length).toBeLessThanOrEqual(9);
  });
});

describe('the sky', () => {
  it('takes the sun up from the left, highest in the middle, and down to the right', () => {
    const [rise, noon, set] = [0, 0.5, 1].map((t) => skySpot(t, 200));
    expect(rise!.x).toBe(-set!.x);
    expect(rise!.x).toBeLessThan(noon!.x);
    expect(noon!.y).toBeLessThan(rise!.y);
    expect(rise!.y).toBe(set!.y);
  });

  it('hangs over the middle of the view wherever that is dragged, larger from across the street, within bounds', () => {
    const near = skyOver({ x0: -100, y0: -170, x1: 120, y1: 300 });
    expect(near).toMatchObject({ x: 10, scale: 1 });
    expect(skyOver({ x0: 0, y0: -170, x1: 220, y1: 300 }).x).toBe(110);
    const far = skyOver({ x0: -500, y0: -480, x1: 500, y1: 900 });
    expect(far.scale).toBeGreaterThan(2);
    expect(skyOver({ x0: -5000, y0: -9000, x1: 5000, y1: 900 }).scale).toBe(3);
    // The sun stays on the screen at both ends of its way.
    for (const seen of [{ x0: -100, y0: -170, x1: 120, y1: 300 }, { x0: -500, y0: -480, x1: 500, y1: 900 }, { x0: -240, y0: -160, x1: 240, y1: 140 }]) {
      const { span, scale } = skyOver(seen);
      expect((span / 2) * scale).toBeLessThanOrEqual((seen.x1 - seen.x0) / 2);
    }
    expect(skyOver(null)).toMatchObject({ x: 0, scale: 1 });
  });

  it('shows the moon as much as it is: none when new, half at its quarters, all when full, growing from the right', () => {
    const lit = (phase: number): number => moonRows(phase, 9).reduce((n, r) => n + r.to - r.from, 0);
    const full = lit(0.5);
    expect(lit(0)).toBe(0);
    expect(lit(0.25) / full).toBeCloseTo(0.5, 1);
    expect(lit(0.75) / full).toBeCloseTo(0.5, 1);
    expect(moonRows(0.2, 9).every((r) => r.to > 9)).toBe(true);
    expect(moonRows(0.8, 9).every((r) => r.from < 9)).toBe(true);
  });

  it('lets fall what the weather says, a few petals or leaves on a clear spring or fall day, and nothing else', () => {
    const falls = (over: Partial<room.Sky>) => fallingIn({ season: 'summer', light: 'day', ...over });
    expect(falls({ weather: 'rain' })).toBe('rain');
    expect(falls({ weather: 'snow', light: 'night' })).toBe('snow');
    expect(falls({ season: 'spring', weather: 'clear' })).toBe('petals');
    expect(falls({ season: 'fall' })).toBe('leaves');
    expect(falls({ season: 'fall', light: 'night' })).toBeNull();
    expect(falls({ season: 'fall', weather: 'cloud' })).toBeNull();
    // Winter alone is not snow: it falls when it falls there.
    expect(falls({ season: 'winter', weather: 'clear' })).toBeNull();
  });
});

describe('the list a hall is picked from', () => {
  it('has every hall once, under its part of campus, off campus last', () => {
    const zones = byZone(HALLS);
    expect(zones.flatMap((z) => z.halls.map((h) => h.id)).sort()).toEqual(HALLS.map((h) => h.id).sort());
    expect(zones.at(-1)!.zone).toBe('Off campus');
    expect(zones.map((z) => z.zone)).toEqual([...new Set(zones.map((z) => z.zone))]);
  });
});
