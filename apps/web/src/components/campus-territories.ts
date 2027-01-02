import { cooldown } from '@quad/core';
import { ARTS, CLEAR, HOME, PALETTE, pick, type Art, type Sprite } from './campus-art';

/**
 * Quad's war, as the Arcade shows it where a campus has no war of its own to show: a simulation of the game,
 * never the campus's own board (FRONTEND.md §4a).
 *
 * Nothing is ever stamped. There are `PAINTERS`, each on one side, and each paints one pixel in one of Quad's
 * colors and then waits out Quad's cooldown. Everything seen on the board comes of that: a drawing fills in
 * pixel by pixel because many hands follow one plan, a border is ragged because both sides keep painting it,
 * and a drawing is half eaten because its neighbors took the rest. Nothing fills the ground but drawings and what
 * is left of them: there is no pattern anywhere that nobody drew.
 *
 * Every lot comes from `random` and every sum is a whole number, so the iPhone app's copy (Mural.swift) paints
 * the same board, pixel for pixel.
 */
export const WIDTH = 256;
export const HEIGHT = 160;
const N = WIDTH * HEIGHT;

/** Quad's shortest cooldown, as the game itself has it. Nobody here paints faster. */
export const COOLDOWN_MS = cooldown.COOLDOWN_MIN_MINUTES * 60_000;
export const PAINTERS = 1500;
/** The board's own time runs this much faster than the clock on the wall: two minutes to a second. */
export const SPEED = 120;
/** One painter's turn after another's: everybody has had theirs when the cooldown is over. */
const TURN_MS = COOLDOWN_MS / PAINTERS;
/** How long the war has been going when a board opens, in turns: some three hours, so the ground is old. */
export const HISTORY = 72 * PAINTERS;

/** The first hours are a scramble: everybody draws over everybody. What stands later stands on what that left. */
const WILD = 28 * PAINTERS;

const NOBODY = 255;
/** The swarm paints everything black. */
const SWARM = 1;
/** How many sides can be on the board at once. */
const SIDES = 96;
/** How many drawings the board holds before the weakest gives up. */
const CROWD = 68;
/** The kinds of drawing that are a picture and no words: the board has room for a few of each. */
const PICTURES = ['afterclass', 'gaming', 'cute'];
/** The colors a side paints its own ground in. */
const FIELDS = [2, 22, 15, 4, 28, 1, 21, 13, 26, 0, 18, 10, 23, 17, 29, 3, 19, 11, 24, 5];


/** One side. A drawing has a plan (`cells`, `inks`); the swarm has only its color. */
type Side = {
  id: number; kind: 'art' | 'swarm'; name: string; group: string;
  cells: Int32Array; inks: Uint8Array;
  /** How many hands turn up, against the others. */
  pull: number;
  /** The turn its raid, or its time on the board, is over. 0: no end to it. */
  until: number; raiding: boolean;
  x0: number; y0: number; x1: number; y1: number;
};

export type Placement = { turn: number; painter: number; at: number; color: number };
export type Mural = {
  /** The board as the screen takes it. */
  pixels: Uint32Array;
  /** The board as Quad keeps it: a palette index for every pixel. */
  board: Uint8Array;
  /** Turns gone by, and raids begun. */
  turn: number; raids: number;
  onBoard(): string[];
  /** So many turns go by. `seen` is told of every pixel. */
  play(turns: number, seen?: (p: Placement) => void): void;
  /** So many thousandths of a second go by on the wall. */
  step(dt: number): void;
};

/** Lots that fall the same way every time: the same `seed`, the same board. */
export function seeded(seed: number): () => number {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

export function createMural(random: () => number = Math.random): Mural {
  const lot = (n: number) => Math.floor(random() * n);
  const board = new Uint8Array(N), pixels = new Uint32Array(N).fill(PALETTE[0]!);
  /** Whose hand was last on a pixel; whose drawing it belongs to; who is fighting them for it. */
  const hand = new Uint8Array(N).fill(NOBODY), holder = new Uint8Array(N).fill(NOBODY), raider = new Uint8Array(N).fill(NOBODY);
  const sides: (Side | undefined)[] = Array.from({ length: SIDES }, () => undefined);
  /** Whether anybody has ever painted a pixel. */
  const painted = new Uint8Array(N);
  const member = new Uint8Array(PAINTERS).fill(NOBODY);
  let pulls = 0, carry = 0;
  /** How many of the four pixels next to one were last painted by a side. */
  function beside(c: number, id: number): number {
    const x = c % WIDTH;
    return (x < WIDTH - 1 && hand[c + 1] === id ? 1 : 0) + (x > 0 && hand[c - 1] === id ? 1 : 0)
      + (c + WIDTH < N && hand[c + WIDTH] === id ? 1 : 0) + (c >= WIDTH && hand[c - WIDTH] === id ? 1 : 0);
  }

  function add(side: Omit<Side, 'id'>): Side | undefined {
    const id = sides.indexOf(undefined);
    if (id < 0) return undefined;
    pulls += side.pull;
    return (sides[id] = { ...side, id });
  }
  /** A side turns up in other numbers. */
  function rally(side: Side, pull: number) { pulls += pull - side.pull; side.pull = pull; }
  /** A side goes home. What it painted stays where it is until somebody paints over it. */
  function leave(side: Side) {
    for (let i = 0; i < N; i++) {
      if (holder[i] === side.id) { holder[i] = raider[i]!; raider[i] = NOBODY; }
      if (raider[i] === side.id) raider[i] = NOBODY;
      if (hand[i] === side.id) hand[i] = NOBODY;
    }
    for (let p = 0; p < PAINTERS; p++) if (member[p] === side.id) member[p] = NOBODY;
    pulls -= side.pull;
    sides[side.id] = undefined;
  }

  /** A drawing's plan, set down at a place: where each pixel goes and in which color. */
  function plan(art: Art, s: Sprite, x: number, y: number, pull: number, turn: number): Side | undefined {
    const cells: number[] = [], inks: number[] = [];
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) {
      const c = s.px[j * s.w + i]!;
      if (c !== CLEAR) { cells.push((y + j) * WIDTH + x + i); inks.push(c); }
    }
    const side = add({
      kind: 'art', name: art.name, group: art.group, cells: Int32Array.from(cells), inks: Uint8Array.from(inks),
      pull: cells.length * pull, until: 0, raiding: false, x0: x, y0: y, x1: x + s.w, y1: y + s.h,
    });
    if (!side) return undefined;
    for (const c of cells) {
      if (holder[c] === NOBODY) holder[c] = side.id;
      else if (raider[c] === NOBODY) { raider[c] = side.id; side.raiding = true; side.until = turn + PAINTERS * (5 + lot(5)); }
    }
    return side;
  }

  /** How much of a drawing at a place would lie on ground nobody draws on, and how much on somebody's drawing. */
  function ground(s: Sprite, x: number, y: number): readonly [free: number, taken: number, fresh: number] {
    let free = 0, taken = 0, fresh = 0;
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) if (s.px[j * s.w + i] !== CLEAR) { const c = (y + j) * WIDTH + x + i; if (holder[c] === NOBODY) { free++; if (!painted[c]) fresh++; } else taken++; }
    return [free, taken, fresh];
  }

  /**
   * A drawing with its plot about it: every side paints its own ground in one color of its own, as a crew on a
   * real board does, so two drawings meet at a line and not across bare ground. `l`, `t`, `r`, `b`: how far the
   * plot runs past the drawing on each side.
   */
  function plot(s: Sprite, field: number, l: number, t: number, r: number, b: number): Sprite {
    const w = s.w + l + r, h = s.h + t + b, px = new Uint8Array(w * h).fill(field);
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) { const c = s.px[j * s.w + i]!; if (c !== CLEAR) px[(j + t) * w + i + l] = c; }
    return { w, h, px };
  }
  /** A new side picks its ground: out of `tries` places, where it gets the most room, or the best fight. */
  function found(art: Art, tries: number, fight: boolean, turn: number): boolean {
    const bare = art.make(random);
    // Its own color for its ground: never the one most of the drawing is in.
    const counts = new Int32Array(PALETTE.length);
    for (const c of bare.px) if (c !== CLEAR) counts[c]!++;
    let field = FIELDS[lot(FIELDS.length)]!;
    while (counts[field]! * 4 > bare.w * bare.h) field = FIELDS[(FIELDS.indexOf(field) + 1) % FIELDS.length]!;
    // Half of them square their ground off; the rest draw on what is there.
    const pad = lot(2) === 0 ? 0 : 1 + lot(2);
    const s = pad ? plot(bare, field, pad, pad, pad, pad) : bare;
    if (s.w > WIDTH || s.h > HEIGHT) return false;
    let best = 0, bx = 0, by = 0;
    for (let t = 0; t < tries; t++) {
      const x = lot(WIDTH - s.w + 1), y = lot(HEIGHT - s.h + 1), [free, taken, fresh] = ground(s, x, y);
      // Ground nobody has ever painted is worth the most: the board fills up before it is fought over.
      const worth = fight ? Math.min(taken, free * 2) + 1 : free + fresh * 2 - taken * (turn < WILD ? 3 : 8);
      if (worth > best) { best = worth; bx = x; by = y; }
    }
    if (best === 0) return false;
    const side = plan(art, s, bx, by, fight ? 4 + lot(4) : 2 + lot(3), turn);
    if (!side?.raiding) return !!side;
    mural.raids++;
    // Whoever is raided calls its people in.
    for (const other of sides) if (other && other.kind === 'art' && other !== side && side.cells.some(c => holder[c] === other.id)) rally(other, Math.min(other.pull * 2, other.cells.length * (3 + lot(5))));
    return true;
  }

  /** The raid is over. The line stays where the fighting left it: a pixel goes to whoever has the most hands on and around it. */
  function settle(side: Side) {
    side.raiding = false;
    side.until = 0;
    const hurt = new Set<number>();
    const won = side.cells.filter((c, n) => raider[c] === side.id && (board[c] === side.inks[n] ? 1 : 0) + beside(c, side.id) >= 3);
    for (const c of side.cells) if (raider[c] === side.id) raider[c] = NOBODY;
    for (const c of won) { hurt.add(holder[c]!); holder[c] = side.id; }
    hurt.add(side.id);
    for (const id of [...hurt].sort((a, b) => a - b)) {
      const s = sides[id];
      if (!s || s.kind !== 'art') continue;
      let kept = 0;
      for (const c of s.cells) if (holder[c] === id) kept++;
      // Too little left to be worth a cooldown.
      if (kept * 5 < s.cells.length * 2) leave(s); else rally(s, s.cells.length * (2 + lot(3)));
    }
  }

  /** With the board crowded, whoever has the least of their drawing left gives it up. */
  function tire() {
    let weakest: Side | undefined, least = 101;
    for (const side of sides) {
      if (!side || side.kind !== 'art' || side.raiding || HOME.includes(side.name)) continue;
      let kept = 0;
      for (const c of side.cells) if (holder[c] === side.id) kept++;
      const share = Math.floor(kept * 100 / side.cells.length);
      if (share < least) { least = share; weakest = side; }
    }
    if (weakest) leave(weakest);
  }

  /** What happens between turns, some forty times in a cooldown: raids begin and end, the swarm comes and goes. */
  function news(turn: number) {
    for (const side of sides) if (side && side.until && turn >= side.until) { if (side.kind === 'swarm') leave(side); else settle(side); }
    let fights = 0, arts = 0, swarm = false;
    for (const side of sides) { if (side?.raiding) fights++; if (side?.kind === 'art') arts++; if (side?.kind === 'swarm') swarm = true; }
    if (lot(6) === 0) {
      const names = mural.onBoard(), many = (a: Art) => names.filter(name => name === a.name).length;
      const waiting = ARTS.filter(a => many(a) < (PICTURES.includes(a.group) ? 3 : 1));
      // The home side never stays away for long. Of the others, each kind has the same chance, however many it has,
      // and a picture twice that of a sign.
      const home = waiting.find(a => HOME.includes(a.name)), groups = [...new Set(waiting.map(a => a.group))];
      const group = pick([...groups, ...groups.filter(g => PICTURES.includes(g))], random), art = home ?? pick(waiting.filter(a => a.group === group), random);
      // With room left a newcomer looks for ground of its own; without, or when it finds none, it takes somebody's.
      if (!(arts < CROWD && lot(3) > 0 && found(art, 40, false, turn)) && fights < 8 && arts < SIDES - 8) found(art, 12, true, turn);
      if (arts >= CROWD - 4) tire();
    }
    if (!swarm && lot(260) === 0) {
      const c = lot(N), x = c % WIDTH, y = Math.floor(c / WIDTH);
      const side = add({
        kind: 'swarm', name: 'The swarm', group: 'swarm', cells: new Int32Array(0), inks: new Uint8Array(0),
        pull: 9000, until: turn + PAINTERS * 5, raiding: false, x0: x, y0: y, x1: x + 1, y1: y + 1,
      });
      if (side) hand[c] = side.id;
    }
  }

  /** A painter picks a side, the busier the likelier. */
  function join(): number {
    let at = lot(pulls);
    for (const side of sides) if (side && (at -= side.pull) < 0) return side.id;
    return NOBODY;
  }

  /** A drawing's painter: a pixel of the plan that is wrong, best next to one that is right, so the work grows out from what stands. */
  function draw(side: Side): number {
    let best = -1, worth = -1;
    for (let t = 0, found = 0; t < 14 && found < 4; t++) {
      const n = lot(side.cells.length), c = side.cells[n]!;
      if (board[c] === side.inks[n] || (holder[c] !== side.id && raider[c] !== side.id)) continue;
      found++;
      const by = beside(c, side.id);
      if (by > worth) { worth = by; best = n; }
    }
    return best;
  }

  /** The swarm's painter: a pixel at the edge of what it has, so it grows in fingers. Returns -1 when there is none to be had. */
  function spread(side: Side): number {
    const x0 = Math.max(0, side.x0 - 1), y0 = Math.max(0, side.y0 - 1), w = Math.min(WIDTH, side.x1 + 1) - x0, h = Math.min(HEIGHT, side.y1 + 1) - y0;
    for (let t = 0; t < 30; t++) {
      const x = x0 + lot(w), y = y0 + lot(h), c = y * WIDTH + x;
      if (hand[c] === side.id) { if (board[c] !== SWARM) return c; continue; }
      const by = beside(c, side.id);
      if (by === 1 || (by > 1 && lot(5) === 0)) return c;
    }
    return -1;
  }

  function play(turns: number, seen?: (p: Placement) => void) {
    for (let n = 0; n < turns; n++) {
      const turn = mural.turn++, painter = turn % PAINTERS;
      if (turn % 40 === 0) news(turn);
      let side = sides[member[painter]!], at = -1, color = 0;
      if (lot(90) === 0) {
        // Somebody always paints just to paint.
        [side, at, color] = [undefined, lot(N), lot(PALETTE.length)];
      }
      // Painters wander to where the fight is, and nobody hangs about a side with nothing left to paint.
      for (let t = 0; t < 4 && at < 0; t++) {
        if (!side || t > 0 || lot(10) === 0) { const id = join(); member[painter] = id; side = sides[id]; }
        if (!side) break;
        if (side.kind === 'art') {
          const n = draw(side);
          if (n >= 0) { at = side.cells[n]!; color = side.inks[n]!; }
        } else {
          at = spread(side);
          color = SWARM;
        }
      }
      if (at < 0) continue;
      board[at] = color;
      painted[at] = 1;
      pixels[at] = PALETTE[color]!;
      hand[at] = side ? side.id : NOBODY;
      if (side && side.kind !== 'art') {
        const x = at % WIDTH, y = Math.floor(at / WIDTH);
        side.x0 = Math.min(side.x0, x); side.y0 = Math.min(side.y0, y); side.x1 = Math.max(side.x1, x + 1); side.y1 = Math.max(side.y1, y + 1);
      }
      seen?.({ turn, painter, at, color });
    }
  }

  const mural: Mural = {
    pixels, board, turn: 0, raids: 0, play,
    onBoard: () => sides.flatMap(side => (side ? [side.name] : [])),
    step(dt) {
      // Time spent away is not caught up on: the war goes on from where it was.
      carry += Math.min(dt, 100) * SPEED;
      const turns = Math.floor(carry / TURN_MS);
      carry -= turns * TURN_MS;
      play(turns);
    },
  };

  return mural;
}
