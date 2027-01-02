// @quad/core — Common Ground's clearing (docs/GROUND.md §3): twenty seconds of running around for wood
// and food. Pure. The page plays it and the server plays it again from the headings the page sent, so
// everything here is whole numbers: the same seed and the same headings give the same haul anywhere.
//
// There are four places to gather, and each asks something else of the same thumb: the woods, a river that
// carries you off while the fish swim in it, a bear asleep on the best of it, and woods too dark to see into.

/** One step of the clearing. */
export const TICK_MS = 50;
/** Ticks from the first step until dark: 20 seconds. */
export const DARK_TICKS = 400;
/** The clearing, in its own units. A phone shows all of it. */
export const FIELD = { w: 3200, h: 4200 } as const;
/** The fire, and how close counts as back at it. */
export const FIRE = { x: 1600, y: 2200, reach: 340 } as const;
/** Steps in one tick with nothing in hand. */
export const SPEED = 44;
/** How much slower a full load makes you, in percent. */
export const LOAD_SLOWS = 60;
/** How close a pile has to be to be picked up. */
export const GRAB = 230;
/** How much room the player needs to pass a tree. */
const GIRTH = 90;
/** The heading that means standing still. Headings 0 to 15 go round from east, clockwise down the page. */
export const STILL = 16;
/** Sixteen headings a thousand long. Written out, so no device works them out its own way. */
const HEADINGS: readonly (readonly [number, number])[] = [
  [1000, 0], [924, 383], [707, 707], [383, 924], [0, 1000], [-383, 924], [-707, 707], [-924, 383],
  [-1000, 0], [-924, -383], [-707, -707], [-383, -924], [0, -1000], [383, -924], [707, -707], [924, -383], [0, 0],
];

export type Good = 'wood' | 'food';
export interface Stores {
  readonly wood: number;
  readonly food: number;
}
export interface Pile {
  readonly x: number;
  readonly y: number;
  readonly good: Good;
  readonly n: number;
  /** A fish: it goes up and down the river between two banks, from this far along, this much a tick. */
  readonly swims?: { readonly from: number; readonly to: number; readonly at: number; readonly by: number };
}
export interface Tree {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}
export interface Clearing {
  readonly piles: readonly Pile[];
  readonly trees: readonly Tree[];
  /** What a full load is here: carrying this much slows you by `LOAD_SLOWS` percent. */
  readonly full: number;
  readonly place?: Place;
  /** Ticks until dark, when it is not the usual `DARK_TICKS`. */
  readonly dark?: number;
  /** How far the wind pushes in a tick, along the clearing. */
  readonly wind?: number;
  /** A sled: a load slows you by `SLED_SLOWS` percent and no more. */
  readonly sled?: boolean;
}

export const PLACES = ['woods', 'river', 'den', 'deep'] as const;
export type Place = (typeof PLACES)[number];
/** What the sky is doing over the camp. Wind pushes, a cold night burns more; fog only hides what is there. */
export type Sky = 'clear' | 'fog' | 'wind' | 'frost' | 'plenty';
/** What lies in each place for one person to bring back, in percent of the woods. */
export const PLACE_PERCENT: Readonly<Record<Place, number>> = { woods: 100, river: 105, den: 140, deep: 115 };

/** The river runs across the clearing between these two, and pushes whoever is in it along it. */
export const RIVER = { top: 900, bottom: 1560, pushes: 16, slows: 35 } as const;
/** Where the bear sleeps, how close to it a pile wakes it, how fast it comes, and how close is caught. */
export const BEAR = { x: 1600, y: 480, wakes: 1250, speed: 30, catches: 210 } as const;
/** How far the wind blows somebody in a tick. */
export const WIND = 9;
export const SLED_SLOWS = 30;
/** More ticks of light once the path home is lit. */
export const PATH_TICKS = 80;

/** What the clearing is laid out from. None of it is a secret once the twenty seconds have begun. */
export interface ClearingSpec {
  readonly seed: number;
  /** What one person can expect to bring back. */
  readonly par: number;
  /** Of every hundred things lying there, how many are wood. */
  readonly woodIn100: number;
  /** The woods, when it is not said. */
  readonly place?: Place;
  readonly dark?: number;
  readonly wind?: number;
  readonly sled?: boolean;
}
export const darkOf = (at: { readonly dark?: number }): number => at.dark ?? DARK_TICKS;

/** Where a pile is at this tick. Everything but a fish stays where it lies. */
export function pileAt(pile: Pile, tick: number): { readonly x: number; readonly y: number } {
  if (!pile.swims) return pile;
  const { from, to, at, by } = pile.swims;
  const span = to - from;
  const along = (at + by * tick) % (2 * span);
  return { x: from + (along < span ? along : 2 * span - along), y: pile.y };
}

/** A stream of whole numbers from a seed (mulberry32). `next(n)` is 0 to n - 1. */
export function stream(seed: number): (n: number) => number {
  let a = seed | 0;
  return (n) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
}

const MOST_PILES = 9;
/** What lies in the clearing for each hundred of par: an evening well walked brings back nearly all of it. */
const LAID = 125;

/** How far up from its foot a tree covers what is behind it, and how far to each side. */
export const TREE_HIDES = { up: 700, across: 400 } as const;

export function layOut(spec: ClearingSpec): Clearing {
  const next = stream(spec.seed);
  const place = spec.place ?? 'woods';
  const far = (x: number, y: number, at: readonly { readonly x: number; readonly y: number }[], gap: number): boolean => at.every((p) => (p.x - x) ** 2 + (p.y - y) ** 2 >= gap * gap);
  const fire = [{ x: FIRE.x, y: FIRE.y }];
  const spot = (taken: readonly { readonly x: number; readonly y: number }[], gap: number, fromFire: number, top = 260, bottom = FIELD.h - 260): { x: number; y: number } => {
    let at = { x: 0, y: 0 };
    // The gap eases as tries run out, so a crowded clearing still fills.
    for (let i = 0; i < 60; i++) {
      at = { x: 260 + next(FIELD.w - 520), y: top + next(bottom - top) };
      if (far(at.x, at.y, taken, Math.trunc((gap * (60 - i)) / 60)) && far(at.x, at.y, fire, fromFire)) return at;
    }
    return at.y < FIRE.y ? { x: at.x, y: top } : { x: at.x, y: bottom };
  };

  const total = Math.max(4, Math.ceil((spec.par * LAID) / 100));
  const count = Math.min(MOST_PILES, total);
  const wood = Math.min(total - 1, Math.max(1, Math.round((total * spec.woodIn100) / 100)));
  // Woodpiles for the wood and bushes for the food, as even as they go.
  const woodPiles = Math.min(wood, count - 1, Math.max(1, Math.round((count * wood) / total)));
  const foodPiles = Math.min(total - wood, count - woodPiles);
  const piles: Pile[] = [];
  const lay = (good: Good, units: number, over: number): void => {
    for (let i = 0; i < over; i++) {
      const n = Math.trunc(units / over) + (i < units % over ? 1 : 0);
      if (place === 'river' && good === 'food' && i % 3 < 2) {
        // Two in three of the food is fish, one to a lane, so no two swim through each other.
        const y = RIVER.top + 130 + (i % 3) * 200 + Math.trunc(i / 3) * 100;
        piles.push({ x: 0, y, good, n, swims: { from: 320, to: FIELD.w - 320, at: next(2 * (FIELD.w - 640)), by: 12 + next(10) } });
      } else if (place === 'river') {
        // Half the wood is on the far bank, and what is left of it lies on this side.
        piles.push({ ...(i % 2 === 0 && good === 'wood' ? spot(piles, 620, 700, 260, RIVER.top - 240) : spot(piles, 700, 700, RIVER.bottom + 260)), good, n });
      } else if (place === 'den' && i % 3 < 2) piles.push({ ...spot([...piles, BEAR], 560, 700, 260, 1500), good, n });
      else piles.push({ ...spot(piles, 760, 700), good, n });
    }
  };
  lay('wood', wood, woodPiles);
  lay('food', total - wood, foodPiles);

  const trees: Tree[] = [];
  // None stands in the river, or where the bear has to get through, or in front of either.
  const dry = (y: number, r: number): boolean => (place === 'river' ? y + r + 2 * GIRTH < RIVER.top || y - TREE_HIDES.up > RIVER.bottom : place === 'den' ? y > FIRE.y + 300 : true);
  for (let i = 0; i < (place === 'deep' ? 11 : place === 'den' ? 4 : 7); i++) {
    const r = 150 + next(70);
    for (let tried = 0; tried < 40; tried++) {
      const at = { x: 120 + next(FIELD.w - 240), y: 120 + next(FIELD.h - 240) };
      // Never in the way of a pile or the fire, always room to walk between two, and nothing lying out of
      // sight behind one: a tree is drawn up from its foot.
      if (piles.every((p) => p.y > at.y || at.y - p.y > TREE_HIDES.up || Math.abs(p.x - at.x) > TREE_HIDES.across) && far(at.x, at.y, piles, r + GRAB + 60) && far(at.x, at.y, fire, r + 640) && far(at.x, at.y, trees, 2 * r + 4 * GIRTH) && dry(at.y, r)) {
        trees.push({ ...at, r });
        break;
      }
    }
  }
  return {
    piles, trees, full: Math.max(4, spec.par), ...(place === 'woods' ? {} : { place }), ...(spec.dark ? { dark: spec.dark } : {}),
    ...(spec.wind ? { wind: spec.wind } : {}), ...(spec.sled ? { sled: true } : {}),
  };
}

/** The player in the clearing at one tick. Changed in place by `step`. */
export interface Run {
  tick: number;
  x: number;
  y: number;
  heading: number;
  carrying: { wood: number; food: number };
  /** Put down by the fire: safe whatever happens next. */
  safe: { wood: number; food: number };
  /** Piles already taken, by their place in the clearing. */
  taken: number[];
  /** The bear, once it is up: where it is, and whether it is after the player or on its way back to bed. */
  bear: { x: number; y: number; up: boolean };
  /** What it got out of the player's hands. */
  dropped: number;
}

/** They set out from just in front of the fire, where both can be seen. */
export const begin = (): Run => ({ tick: 0, x: FIRE.x, y: FIRE.y + 180, heading: STILL, carrying: { wood: 0, food: 0 }, safe: { wood: 0, food: 0 }, taken: [], bear: { x: BEAR.x, y: BEAR.y, up: false }, dropped: 0 });

const near = (x: number, y: number, at: { readonly x: number; readonly y: number }, reach: number): boolean => (x - at.x) ** 2 + (y - at.y) ** 2 <= reach * reach;
export const atFire = (run: Pick<Run, 'x' | 'y'>): boolean => near(run.x, run.y, FIRE, FIRE.reach);

/** Steps in a tick with this much in hand. */
export function pace(carried: number, full: number, sled = false): number {
  const most = sled ? SLED_SLOWS : LOAD_SLOWS;
  return Math.trunc((SPEED * (100 - Math.min(most, Math.trunc((most * carried) / full)))) / 100);
}
export const inRiver = (clearing: Pick<Clearing, 'place'>, y: number): boolean => clearing.place === 'river' && y > RIVER.top && y < RIVER.bottom;

/** One tick: walk, slide round a tree, pick up what is underfoot, put it down at the fire. */
export function step(clearing: Clearing, run: Run): void {
  const [dx, dy] = HEADINGS[run.heading] ?? HEADINGS[STILL]!;
  const wet = inRiver(clearing, run.y);
  const dry = pace(run.carrying.wood + run.carrying.food, clearing.full, clearing.sled);
  const by = wet ? Math.trunc((dry * (100 - RIVER.slows)) / 100) : dry;
  const clear = (x: number, y: number): boolean => clearing.trees.every((t) => !near(x, y, t, t.r + GIRTH));
  const x = Math.min(FIELD.w - GIRTH, Math.max(GIRTH, run.x + Math.trunc((dx * by) / 1000)));
  const y = Math.min(FIELD.h - GIRTH, Math.max(GIRTH, run.y + Math.trunc((dy * by) / 1000)));
  if (clear(x, y)) {
    run.x = x;
    run.y = y;
  } else {
    // Straight into a tree: try each side of the heading, so a thumb held still walks round it.
    for (const turn of [1, 15, 2, 14, 3, 13, 4, 12]) {
      const [sx, sy] = HEADINGS[(run.heading + turn) % 16]!;
      const nx = Math.min(FIELD.w - GIRTH, Math.max(GIRTH, run.x + Math.trunc((sx * by) / 1000)));
      const ny = Math.min(FIELD.h - GIRTH, Math.max(GIRTH, run.y + Math.trunc((sy * by) / 1000)));
      if (run.heading !== STILL && clear(nx, ny)) {
        run.x = nx;
        run.y = ny;
        break;
      }
    }
  }
  // The river carries whoever is in it, and the wind whoever is not by the fire.
  const pushed = (wet ? RIVER.pushes : 0) + (atFire(run) ? 0 : (clearing.wind ?? 0));
  const px = Math.min(FIELD.w - GIRTH, Math.max(GIRTH, run.x + pushed));
  if (pushed !== 0 && clear(px, run.y)) run.x = px;
  clearing.piles.forEach((pile, i) => {
    if (run.taken.includes(i) || !near(run.x, run.y, pileAt(pile, run.tick), GRAB)) return;
    run.taken.push(i);
    run.carrying[pile.good] += pile.n;
    if (clearing.place === 'den' && near(pile.x, pile.y, BEAR, BEAR.wakes)) run.bear.up = true;
  });
  if (clearing.place === 'den') prowl(run);
  if (atFire(run)) {
    run.safe.wood += run.carrying.wood;
    run.safe.food += run.carrying.food;
    run.carrying = { wood: 0, food: 0 };
  }
  run.tick += 1;
}

/** The bear's tick: after whoever took from it until they are at the fire or it has them, then back to bed. */
function prowl(run: Run): void {
  const { bear } = run;
  if (bear.up && atFire(run)) bear.up = false;
  const to = bear.up ? run : BEAR;
  const [dx, dy] = [to.x - bear.x, to.y - bear.y];
  if (dx * dx + dy * dy <= BEAR.speed * BEAR.speed) [bear.x, bear.y] = [to.x, to.y];
  else {
    const [hx, hy] = HEADINGS[headingTo(dx, dy)]!;
    bear.x += Math.trunc((hx * BEAR.speed) / 1000);
    bear.y += Math.trunc((hy * BEAR.speed) / 1000);
  }
  if (!bear.up || !near(run.x, run.y, bear, BEAR.catches)) return;
  run.dropped += run.carrying.wood + run.carrying.food;
  run.carrying = { wood: 0, food: 0 };
  bear.up = false;
}

/** What the player has when the twenty seconds end, or when they stop: what is at the fire, and half of what they still hold. */
export function haulOf(run: Run): Stores & { readonly back: boolean } {
  const held = run.carrying.wood + run.carrying.food;
  return { wood: run.safe.wood + Math.trunc(run.carrying.wood / 2), food: run.safe.food + Math.trunc(run.carrying.food / 2), back: held === 0 };
}

/** What the page sends: each change of heading with the tick it happened on, and the tick it stopped at. */
export interface Trail {
  readonly turns: readonly (readonly [tick: number, heading: number])[];
  readonly end: number;
}

/** A trail somebody could have walked: in order, one heading a tick, inside the time there was. */
export function isTrail(raw: unknown, dark: number = DARK_TICKS): raw is Trail {
  if (typeof raw !== 'object' || raw === null) return false;
  const { turns, end } = raw as { turns?: unknown; end?: unknown };
  if (!Array.isArray(turns) || turns.length > dark || typeof end !== 'number' || !Number.isInteger(end) || end < 1 || end > dark) return false;
  let last = -1;
  return turns.every((t: unknown) => {
    if (!Array.isArray(t) || t.length !== 2) return false;
    const [tick, heading] = t as [unknown, unknown];
    if (typeof tick !== 'number' || typeof heading !== 'number' || !Number.isInteger(tick) || !Number.isInteger(heading) || tick <= last || tick >= end || heading < 0 || heading > STILL) return false;
    last = tick;
    return true;
  });
}

/** Play a trail from the start. The server's haul, and the page's, come from here. */
export function walk(clearing: Clearing, trail: Trail): Run {
  const run = begin();
  let i = 0;
  while (run.tick < trail.end) {
    const turn = trail.turns[i];
    if (turn && turn[0] === run.tick) {
      run.heading = turn[1];
      i += 1;
    }
    step(clearing, run);
  }
  return run;
}

/** The heading that points nearest to (dx, dy). */
export function headingTo(dx: number, dy: number): number {
  if (dx === 0 && dy === 0) return STILL;
  let best = 0;
  let most = -Infinity;
  for (let h = 0; h < 16; h++) {
    const [x, y] = HEADINGS[h]!;
    const along = x * dx + y * dy;
    if (along > most) {
      most = along;
      best = h;
    }
  }
  return best;
}

/**
 * How the computer gathers, by the same rules: the nearest pile it can still get home from, home when its
 * hands are full or the light is going. `care` is how many ticks it likes to have to spare.
 */
export function stroll(clearing: Clearing, care = 20): Trail {
  const run = begin();
  const turns: [number, number][] = [];
  const dist = (a: { readonly x: number; readonly y: number }, b: { readonly x: number; readonly y: number }): number => Math.round(Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2));
  const dark = darkOf(clearing);
  // Water is slow, and a bear is quicker than somebody with full arms.
  const slack = clearing.place === 'river' ? care + 30 : care;
  const enough = clearing.full / (clearing.place === 'den' ? 4 : 2);
  while (run.tick < dark) {
    const held = run.carrying.wood + run.carrying.food;
    const left = dark - run.tick - slack;
    const open = clearing.piles.flatMap((p, i) => {
      if (run.taken.includes(i)) return [];
      const at = pileAt(p, run.tick);
      return [{ p: { ...at, n: p.n }, way: dist(run, at), home: dist(at, FIRE) }];
    })
      .filter(({ p, way, home }) => way / pace(held, clearing.full, clearing.sled) + home / pace(held + p.n, clearing.full, clearing.sled) < left)
      .sort((a, b) => a.way - b.way || a.home - b.home);
    const target = held >= enough || !open[0] ? (held > 0 ? FIRE : null) : open[0].p;
    if (!target) break;
    const heading = headingTo(target.x - run.x, target.y - run.y);
    if (heading !== run.heading) {
      turns.push([run.tick, heading]);
      run.heading = heading;
    }
    step(clearing, run);
  }
  return { turns, end: Math.max(1, run.tick) };
}
