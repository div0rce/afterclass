import { ARTS, flag, pick, PLACE, rgb, type Art, type Sprite } from './campus-art';

export const WIDTH = 448;
export const HEIGHT = 240;
const N = WIDTH * HEIGHT;
const WHITE = rgb('#ffffff');

export type Piece = { art: Art; s: Sprite; x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };
/** A crew placing pixels: `colors` (or the settled board when absent) go down in `order`, in bursts. */
type Job = {
  order: Int32Array; colors?: Uint32Array | undefined; i: number; stop: number; wait: number; rate: number;
  carry: number; tempo: number; beat: number; defend: number; held: number; done?: (() => void) | undefined;
};
export type Mural = { pixels: Uint32Array; pieces: Piece[]; raids: number; onBoard(): string[]; step(dt: number): void; settle(): void };

function shuffled<T>(items: T[], random: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}
const boxOf = (p: Piece): Box => ({ x0: p.x, y0: p.y, x1: p.x + p.s.w, y1: p.y + p.s.h });
const meet = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const inkAt = (p: Piece, x: number, y: number) => {
  const lx = x - p.x, ly = y - p.y;
  return lx >= 0 && ly >= 0 && lx < p.s.w && ly < p.s.h ? p.s.px[ly * p.s.w + lx]! : 0;
};
const sortBy = (idx: ArrayLike<number>, key: (i: number) => number) => {
  const keys = Float64Array.from(idx, key);
  return Int32Array.from(Array.from(keys.keys()).sort((a, b) => keys[a]! - keys[b]!), k => idx[k]!);
};

/** Lots that fall the same way every time: the same `seed`, the same board. */
export function seeded(seed: number): () => number {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

/**
 * An r/place-style board for Rutgers: flags underneath, crews' art piled on top and overlapping, painted in
 * by players who each start, pause and finish on their own clock. Then rivals raid pixel by pixel, forever.
 */
export function createMural(random = Math.random, settled = false): Mural {
  // Flags first, so every gap between artworks is still somebody's territory.
  const base = new Uint32Array(N), flagOf = new Int16Array(N);
  let flags = 0;
  (function split(x: number, y: number, w: number, h: number) {
    if (w > 96 || h > 64 || (w > 40 && h > 28 && random() < .55)) {
      if (w / h > 1.4 || (w / h > .8 && random() < .5)) {
        const s = Math.round(w * (.3 + random() * .4));
        split(x, y, s, h); split(x + s, y, w - s, h);
      } else {
        const s = Math.round(h * (.3 + random() * .4));
        split(x, y, w, s); split(x, y + s, w, h - s);
      }
      return;
    }
    const px = flag(w, h, random), n = flags++;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { base[(y + j) * WIDTH + x + i] = px[j * w + i]!; flagOf[(y + j) * WIDTH + x + i] = n; }
  })(0, 0, WIDTH, HEIGHT);

  // Undisputed scarlet sits right of centre, clear of the hero copy; everything else piles on wherever it fits.
  const pieces: Piece[] = [], tops: Piece[] = [], claimed = new Uint8Array(N);
  const claim = (p: Piece, mark: number) => {
    for (let y = 0; y < p.s.h; y++) for (let x = 0; x < p.s.w; x++) if (p.s.px[y * p.s.w + x]) claimed[(p.y + y) * WIDTH + p.x + x] = mark;
  };
  for (const art of ARTS.filter(a => a.top)) {
    const s = art.make(random);
    for (let tries = 0; tries < 200; tries++) {
      const p = { art, s, x: Math.max(0, Math.floor(WIDTH * .5 + random() * (WIDTH * .5 - s.w))), y: Math.floor(random() * (HEIGHT - s.h)) };
      if (tops.some(t => meet(boxOf(t), { x0: p.x - 4, y0: p.y - 4, x1: p.x + s.w + 4, y1: p.y + s.h + 4 }))) continue;
      tops.push(p); claim(p, 2); break;
    }
  }
  const pool = shuffled(ARTS.filter(a => !a.top), random).sort((a, b) => Number(!!b.fixed) - Number(!!a.fixed));
  let covered = 0;
  for (const art of pool) {
    if (covered > N * .74 || pieces.length >= pool.length - 14) break;
    const s = art.make(random);
    if (s.w > WIDTH || s.h > HEIGHT) continue;
    let best: Piece | undefined, gain = 0;
    for (let tries = 0; tries < 30; tries++) {
      const p = { art, s, x: Math.floor(random() * (WIDTH - s.w + 1)), y: Math.floor(random() * (HEIGHT - s.h + 1)) };
      let fresh = 0, over = 0, area = 0;
      for (let y = 0; y < s.h && over >= 0; y++) for (let x = 0; x < s.w; x++) {
        if (!s.px[y * s.w + x]) continue;
        const c = claimed[(p.y + y) * WIDTH + p.x + x];
        area++;
        if (c === 2) { over = -1; break; }
        if (c) over++; else fresh++;
      }
      // Overlap is fine (that's the collage), as long as most of the piece still shows.
      if (over >= 0 && over <= area * .3 && fresh > gain) { best = p; gain = fresh; }
    }
    if (!best) continue;
    pieces.push(best); claim(best, 1); covered += gain;
  }
  pieces.push(...tops);

  const target = new Uint32Array(N), owner = new Int16Array(N).fill(-1);
  const compose = (b: Box) => {
    const hits = pieces.filter(p => meet(boxOf(p), b));
    for (let y = Math.max(0, b.y0); y < Math.min(HEIGHT, b.y1); y++) for (let x = Math.max(0, b.x0); x < Math.min(WIDTH, b.x1); x++) {
      let c = base[y * WIDTH + x]!;
      for (const p of hits) c = inkAt(p, x, y) || c;
      target[y * WIDTH + x] = c;
    }
  };
  compose({ x0: 0, y0: 0, x1: WIDTH, y1: HEIGHT });
  const guard = new Uint8Array(N);
  pieces.forEach((p, n) => {
    for (let y = 0; y < p.s.h; y++) for (let x = 0; x < p.s.w; x++) if (p.s.px[y * p.s.w + x]) {
      owner[(p.y + y) * WIDTH + p.x + x] = n;
      if (tops.includes(p)) guard[(p.y + y) * WIDTH + p.x + x] = 1;
    }
  });

  const pixels = settled ? target.slice() : new Uint32Array(N).fill(WHITE);
  const jobs: Job[] = [], busy: Box[] = [], pending = new Set<Piece>();
  const raids: { challenger: string; box: Box }[] = [];
  // The losing crew's name stays taken until its last pixels are painted over, so it can't reappear elsewhere meanwhile.
  const leaving: string[] = [];
  const job = (order: Int32Array, rate: number, wait: number, more: Partial<Job> = {}): Job => {
    const j = { order, i: 0, stop: order.length, wait, rate, carry: 0, tempo: 1, beat: 0, defend: 0, held: 0, ...more };
    jobs.push(j);
    return j;
  };

  /** Each crew paints its own way: scanlines, outline first, one colour at a time, or spreading from a spot. */
  function opening(idx: number[], piece: Piece | undefined) {
    const counts = new Map<number, number>();
    for (const i of idx) counts.set(target[i]!, (counts.get(target[i]!) ?? 0) + 1);
    const seed = idx[Math.floor(random() * idx.length)]!, sx = seed % WIDTH, sy = Math.floor(seed / WIDTH);
    const flip = random() < .75 ? 1 : -1, style = Math.floor(random() * (piece ? 5 : 3));
    const edge = (i: number) => [1, -1, WIDTH, -WIDTH].some(d => target[i + d] !== undefined && target[i + d] !== target[i]);
    const order = sortBy(idx, i => {
      const x = i % WIDTH, y = Math.floor(i / WIDTH);
      switch (style) {
        case 0: return y * flip + random() * 2.5;
        case 1: return x * flip + random() * 2.5;
        case 2: return Math.hypot(x - sx, y - sy) + random() * 6;
        case 3: return (edge(i) ? 0 : 1000) + y + random() * 4;
        default: return counts.get(target[i]!)! * 1000 + y + random() * 8;
      }
    });
    const wait = piece ? 600 + random() ** 1.5 * 10_000 : random() ** 1.3 * 7000;
    const duration = (1500 + random() * 5500) * Math.sqrt(idx.length / 900 + .3);
    if (piece) pending.add(piece);
    job(order, idx.length / duration, wait, { done: () => { if (piece) pending.delete(piece); } });
  }
  if (!settled) {
    const units = new Map<number, number[]>();
    for (let i = 0; i < N; i++) {
      const key = owner[i]! >= 0 ? owner[i]! : 10_000 + flagOf[i]!;
      (units.get(key) ?? units.set(key, []).get(key)!).push(i);
    }
    units.forEach((idx, key) => opening(idx, key < 10_000 ? pieces[key] : undefined));
  }

  let clock = 0, untilRaid = 8000, vandals = 0;
  const strays: { at: number; index: number; was: number; color: number }[] = [];
  const mural: Mural = {
    pixels, pieces, raids: 0, step, settle,
    onBoard: () => [...pieces.map(p => p.art.name), ...raids.map(r => r.challenger), ...leaving],
  };

  function invade() {
    const names = new Set(mural.onBoard()), free = (b: Box) => !busy.some(o => meet(o, b));
    const open = ARTS.filter(a => !a.top && !a.fixed && !names.has(a.name));
    for (const t of shuffled(pieces.filter(p => !p.art.top && !p.art.fixed && !pending.has(p) && free(boxOf(p))), random)) {
      const rivals = open.filter(a => a.group === t.art.group);
      const art = pick(rivals.length && random() < .8 ? rivals : open, random);
      if (!art) return;
      const s = art.make(random);
      const place = (at: number, size: number, room: number) => Math.max(0, Math.min(room - size, Math.round(at - size / 2 + (random() - .5) * size * .5)));
      const p: Piece = { art, s, x: place(t.x + t.s.w / 2, s.w, WIDTH), y: place(t.y + t.s.h / 2, s.h, HEIGHT) };
      const a = boxOf(t), b = boxOf(p);
      const box = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.min(WIDTH, Math.max(a.x1, b.x1)), y1: Math.min(HEIGHT, Math.max(a.y1, b.y1)) };
      if (!free(box)) continue;
      const idx: number[] = [], ink: number[] = [];
      for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
        const c = s.px[y * s.w + x]!, g = (p.y + y) * WIDTH + p.x + x;
        if (c && p.x + x < WIDTH && p.y + y < HEIGHT && !guard[g]) { idx.push(g); ink.push(c); }
      }
      if (!idx.length) continue;
      // The raid comes in from one side, ragged; defenders keep repainting behind the front.
      const side = Math.floor(random() * 4);
      const keys = idx.map(i => [i / WIDTH, -i / WIDTH, i % WIDTH, -(i % WIDTH)][side]! + random() * 9);
      const ranked = Array.from(keys.keys()).sort((m, n) => keys[m]! - keys[n]!);
      const holds = random() < .3;
      const raid = { challenger: art.name, box };
      raids.push(raid); busy.push(box); mural.raids++;
      job(Int32Array.from(ranked, k => idx[k]!), .08 + random() * .22, 0, {
        colors: Uint32Array.from(ranked, k => ink[k]!), defend: .02 + random() * .08,
        stop: holds ? Math.floor(idx.length * (.35 + random() * .35)) : idx.length,
        done: () => {
          raids.splice(raids.indexOf(raid), 1);
          const loser = holds ? art.name : t.art.name;
          leaving.push(loser);
          if (!holds) { pieces.splice(pieces.indexOf(t), 1); pieces.splice(pieces.length - tops.length, 0, p); compose(box); }
          // Whatever lost now pixels out: the loser's leftovers (or the failed raid) get painted over, bit by bit.
          const dirty: number[] = [];
          for (let y = box.y0; y < box.y1; y++) for (let x = box.x0; x < box.x1; x++) if (pixels[y * WIDTH + x] !== target[y * WIDTH + x]) dirty.push(y * WIDTH + x);
          const cx = p.x + s.w * random(), cy = p.y + s.h * random();
          job(sortBy(dirty, i => Math.hypot(i % WIDTH - cx, Math.floor(i / WIDTH) - cy) + random() * 12), .1 + random() * .25, 300 + random() * 900, {
            done: () => { busy.splice(busy.indexOf(box), 1); leaving.splice(leaving.indexOf(loser), 1); },
          });
        },
      });
      return;
    }
  }

  function run(j: Job, dt: number) {
    if ((j.wait -= dt) > 0) return false;
    // Players come and go, so every crew paints in bursts and lulls rather than at a machine's steady rate.
    if ((j.beat -= dt) <= 0) { j.beat = 200 + random() * 500; j.tempo = random() < .15 ? 0 : .4 + random() * 1.3; }
    for (j.carry += j.rate * j.tempo * dt; j.carry >= 1 && j.i < j.stop; j.carry--, j.i++) {
      const at = j.order[j.i]!;
      pixels[at] = j.colors ? j.colors[j.i]! : target[at]!;
    }
    for (j.held += j.defend * dt; j.held >= 1 && j.i; j.held--) {
      const at = j.order[Math.floor(random() * j.i)]!;
      pixels[at] = target[at]!;
    }
    return j.i >= j.stop;
  }

  function step(dt: number) {
    dt = Math.min(dt, 100);
    clock += dt;
    for (const j of [...jobs]) if (run(j, dt)) { jobs.splice(jobs.indexOf(j), 1); j.done?.(); }
    if ((untilRaid -= dt) <= 0) {
      if (raids.length < 4) invade();
      untilRaid = 1200 + random() * 2200;
    }
    for (vandals += .015 * dt; vandals >= 1; vandals--) {
      const index = Math.floor(random() * N), color = pick(PLACE, random);
      if (guard[index]) continue;
      strays.push({ at: clock + 500 + random() * 2500, index, was: pixels[index]!, color });
      pixels[index] = color;
    }
    while (strays.length && strays[0]!.at <= clock) {
      const { index, was, color } = strays.shift()!;
      if (pixels[index] === color) pixels[index] = was;
    }
  }
  /** Jump straight to the finished board (reduced motion): every pending stroke lands, strays are cleaned. */
  function settle() {
    while (jobs.length) {
      const j = jobs.shift()!;
      for (; j.i < j.stop; j.i++) pixels[j.order[j.i]!] = j.colors ? j.colors[j.i]! : target[j.order[j.i]!]!;
      j.done?.();
    }
    strays.length = 0;
    pixels.set(target);
  }
  return mural;
}
