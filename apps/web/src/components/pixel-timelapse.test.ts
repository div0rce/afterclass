import { cooldown } from '@quad/core';
import { DEFAULT_PALETTE } from '@quad/config';
import { describe, expect, it } from 'vitest';
import { ARTS, CLEAR, PALETTE } from './campus-art';
import { COOLDOWN_MS, createMural, HEIGHT, HISTORY, PAINTERS, seeded, SPEED, WIDTH, type Placement } from './campus-territories';
import { catchUp, opened } from './pixel-timelapse';

const N = WIDTH * HEIGHT;
/** Compared as bytes: a board's pixels one by one take seconds on a busy machine. */
const bytes = (board: Uint8Array | Uint32Array) => Buffer.from(board.slice().buffer);

describe("Quad's war", () => {
  it('puts up nothing whole: a pixel a turn, and no painter faster than the cooldown allows', () => {
    const mural = createMural(seeded(7)), was = mural.board.slice();
    const last = new Map<number, number>();
    let soonest = Infinity, wrong = 0, turn = -1;
    const turnMs = COOLDOWN_MS / PAINTERS;
    mural.play(HISTORY + 20_000, (p: Placement) => {
      if (p.turn <= turn) wrong++;
      turn = p.turn;
      const before = last.get(p.painter);
      if (before !== undefined) soonest = Math.min(soonest, (p.turn - before) * turnMs);
      last.set(p.painter, p.turn);
      was[p.at] = p.color;
    });
    expect(wrong).toBe(0);
    expect(COOLDOWN_MS).toBe(cooldown.COOLDOWN_MIN_MINUTES * 60_000);
    expect(soonest).toBeGreaterThanOrEqual(COOLDOWN_MS);
    expect(last.size).toBe(PAINTERS);
    // Every pixel on the board is one somebody was seen to paint.
    expect(bytes(mural.board).equals(bytes(was))).toBe(true);
  });

  it('never runs ahead of its own clock, whatever the frames are like', () => {
    const mural = opened();
    for (let n = 0; n < 600; n++) mural.step(n % 7 === 0 ? 40 : 15);
    const wall = Math.ceil(600 / 7) * 40 + (600 - Math.ceil(600 / 7)) * 15;
    expect((mural.turn - HISTORY) * COOLDOWN_MS / PAINTERS).toBeLessThanOrEqual(wall * SPEED);
    const before = mural.turn;
    mural.step(3_600_000);
    expect(mural.turn - before).toBeLessThan(100);
  });

  it('opens on a full board in many colors, with the home side on it, whatever the lots', () => {
    for (const seed of [1, 2, 3, 14, 99, 2026]) {
      const mural = createMural(seeded(seed)), painted = new Uint8Array(N);
      mural.play(HISTORY, (p) => { painted[p.at] = 1; });
      const count = new Map<number, number>();
      for (const c of mural.board) count.set(c, (count.get(c) ?? 0) + 1);
      // The rest was white to begin with, and much of it a drawing wanted white: nobody spends a cooldown on that.
      expect(painted.reduce((n, p) => n + p, 0) / N, `painted, seed ${seed}`).toBeGreaterThan(0.82);
      expect(Math.max(...count.values()) / N, `one color, seed ${seed}`).toBeLessThan(0.27);
      // Nobody is on the board but drawings and the swarm: no side fills ground with a pattern nobody drew.
      const names = new Set([...ARTS.map((art) => art.name), 'The swarm']);
      expect(mural.onBoard().filter((name) => !names.has(name)), `sides, seed ${seed}`).toEqual([]);
      expect(count.size).toBeGreaterThan(28);
      expect(mural.onBoard()).toEqual(expect.arrayContaining(['RU', 'RUTGERS']));
      // No window of it is an empty stretch of one color: the "fake pngs" stood on ground like that.
      let flat = 0;
      for (let y = 0; y + 20 <= HEIGHT; y += 20) for (let x = 0; x + 32 <= WIDTH; x += 32) {
        const seen = new Set<number>();
        for (let j = 0; j < 20; j++) for (let i = 0; i < 32; i++) seen.add(mural.board[(y + j) * WIDTH + x + i]!);
        if (seen.size < 3) flat++;
      }
      expect(flat, `flat stretches, seed ${seed}`).toBe(0);
    }
  });

  it('is never over: raids go on, drawings are lost to them, and the board stays as full of sides', () => {
    const mural = opened(11), then = mural.onBoard(), raids = mural.raids, was = mural.board.slice();
    for (let t = 0; t < 180_000; t += 16) mural.step(16);
    expect(mural.raids - raids).toBeGreaterThan(20);
    const now = mural.onBoard();
    expect(then.filter((name) => !now.includes(name)).length).toBeGreaterThan(5);
    expect(now.length).toBeGreaterThan(40);
    const changed = mural.board.reduce((n, c, i) => n + (c !== was[i] ? 1 : 0), 0) / N;
    expect(changed).toBeGreaterThan(0.25);
  });

  it('moves enough to be seen at a glance, and not so much that it is noise', () => {
    const mural = opened(5), was = mural.board.slice();
    for (let t = 0; t < 1000; t += 16) mural.step(16);
    const changed = mural.board.reduce((n, c, i) => n + (c !== was[i] ? 1 : 0), 0);
    expect(changed).toBeGreaterThan(150);
    expect(changed).toBeLessThan(1000);
  });

  it('shows the same board to everybody who asked for less motion', () => {
    const still = opened();
    expect(bytes(still.pixels).equals(bytes(opened().pixels))).toBe(true);
    expect(still.pixels.every((p, i) => p === PALETTE[still.board[i]!])).toBe(true);
  });

  it('plays its history in pieces to the same board as in one go', () => {
    const mural = createMural(seeded(14));
    let frames = 1;
    while (!catchUp(mural, () => true)) frames++;
    expect(frames).toBeGreaterThan(10);
    expect(bytes(mural.board).equals(bytes(opened().board))).toBe(true);
  });
});

describe('what the sides draw', () => {
  it("is in Quad's own colors", () => {
    expect(PALETTE).toHaveLength(DEFAULT_PALETTE.colors.length);
    for (const { name, make } of ARTS) for (const seed of [1, 2, 3, 4, 5]) {
      const s = make(seeded(seed));
      expect(s.px.every((c) => c === CLEAR || c < PALETTE.length), name).toBe(true);
      expect(s.w <= WIDTH && s.h <= HEIGHT, name).toBe(true);
    }
  });

  it('is drawn, not filled in: no large drawing is speckle or dither', () => {
    // A sky that was dithered and stands that were noise read as placeholder textures. Of a large drawing's
    // pixels, few stand alone with no neighbor of their color, and few sit in a two-color checker.
    for (const { name, make } of ARTS) for (const seed of [1, 2, 3]) {
      const s = make(seeded(seed)), at = (x: number, y: number) => (x < 0 || y < 0 || x >= s.w || y >= s.h ? CLEAR : s.px[y * s.w + x]!);
      let inked = 0, alone = 0, windows = 0, checker = 0;
      for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
        const c = at(x, y);
        if (c === CLEAR) continue;
        inked++;
        if (at(x + 1, y) !== c && at(x - 1, y) !== c && at(x, y + 1) !== c && at(x, y - 1) !== c) alone++;
        if (x + 1 < s.w && y + 1 < s.h) { windows++; if (at(x + 1, y + 1) === c && at(x + 1, y) === at(x, y + 1) && at(x + 1, y) !== c) checker++; }
      }
      if (inked < 600) continue;
      expect(alone / inked, `${name}: pixels alone`).toBeLessThan(0.135);
      expect(checker / windows, `${name}: checker`).toBeLessThan(0.15);
    }
  });

  it("is at the board's own grain: no drawing is blown up into blocks", () => {
    for (const { name, make } of ARTS) for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const s = make(seeded(seed));
      let blocks = s.w % 2 === 0 && s.h % 2 === 0;
      for (let y = 0; y < s.h && blocks; y += 2) for (let x = 0; x < s.w; x += 2) {
        const c = s.px[y * s.w + x];
        if (s.px[y * s.w + x + 1] !== c || s.px[(y + 1) * s.w + x] !== c || s.px[(y + 1) * s.w + x + 1] !== c) { blocks = false; break; }
      }
      expect(blocks, name).toBe(false);
    }
  });
});
