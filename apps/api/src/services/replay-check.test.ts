// The replay check (docs/TESTING.md §5.1): random, seeded command sequences run through the real
// rules (@quad/core `decidePlacement`, `decideShield`, `decideSecondWind`) and the real replay fold
// (`foldLog`/`boardAt`, what reconstructAt, cell history and rollbacks read), and through an
// independent reference model written from docs/GAMEPLAY.md. Both must agree on every verdict, the
// final image, every cell's history and the derived counts, and replaying the stored log twice must
// give the same bytes. A failing sequence is shrunk to a minimal one and printed with its seed.
// The pattern is quant-systems-lab's differential oracle and deterministic shrinker (its ADRs 0002, 0004).
//
// Unit tests run REPLAY_RUNS (default 300) seeds from REPLAY_SEED (default 1); `pnpm check:replay`, which CI runs, does 20000.
import { describe, expect, it } from 'vitest';
import { gameplay } from '@quad/core';

// ---- The setting: a small canvas, so placements collide, overwrite and meet shields -------------

const W = 16;
const H = 16;
const NOON = Date.parse('2026-12-03T17:00:00.000Z');
const MIN = 60_000;
const COOLDOWNS = [5 * MIN, 10 * MIN, 20 * MIN] as const;
const PLAYERS = 3;
const patched = gameplay.applyRulesPatch(gameplay.DEFAULT_RULES, {
  // 6.25% of 16x16 is exactly one 4x4 shield, so the area limit is met exactly and then passed.
  powerups: { every: 5, shield: { size: 4, durationSec: 60, relockSec: 600, maxAreaPct: 6.25 } },
});
if (!patched.ok) throw new Error(patched.errors.join('; '));
const RULES = patched.rules;

type Cmd =
  | { readonly t: 'place' | 'burst'; readonly p: number; readonly x: number; readonly y: number; readonly color: number; readonly dt: number; readonly cd: number; readonly roll: number }
  | { readonly t: 'shield'; readonly p: number; readonly x: number; readonly y: number; readonly dt: number; readonly cd: number }
  | { readonly t: 'wind'; readonly p: number; readonly dt: number; readonly cd: number }
  | { readonly t: 'rollback'; readonly x: number; readonly y: number; readonly dt: number };

interface Logged {
  readonly type: 'PixelPlaced' | 'PixelRolledBack';
  readonly seq: number;
  readonly x: number;
  readonly y: number;
  readonly newColor: number | null;
  readonly actor: number;
  readonly burstOf: number | null;
}

/** What a run produces. Both sides fill the same shape; the check compares them field by field. */
interface Outcome {
  readonly verdicts: string[];
  readonly image: Uint8Array;
  /** The public replay halfway through the log: moderated placements stay hidden at every point. */
  readonly midway: Uint8Array;
  /** `x,y` → the surviving placements, oldest first, as `seq:color:actor`. */
  readonly history: Record<string, string[]>;
  /** Per player: plays (commands, a Burst is one), counted placements, held power-ups, charges at the end. */
  readonly players: string[];
  /** Cells each player holds on the final board. */
  readonly holdings: number[];
  readonly seq: number;
}

const EMPTY = 255;
const imageOf = (cells: Iterable<{ x: number; y: number; color: number }>): Uint8Array => {
  const img = new Uint8Array(W * H).fill(EMPTY);
  for (const c of cells) img[c.y * W + c.x] = c.color;
  return img;
};

// ---- The engine side: the real rules, a projection kept the way the repository keeps it --------

interface EngineOptions {
  /** The fold under test. Swapped only by the shrinker's own test, to plant a bug. */
  readonly fold?: (log: readonly Logged[]) => Map<string, Logged[]>;
}

function runEngine(cmds: readonly Cmd[], opts: EngineOptions = {}): Outcome & { readonly log: Logged[] } {
  const fold = opts.fold ?? ((log: readonly Logged[]) => gameplay.foldLog(log));
  const states: Array<gameplay.PlayerState | null> = Array.from({ length: PLAYERS }, () => null);
  const shields: gameplay.Shield[] = [];
  const log: Logged[] = [];
  const projection = new Map<string, { color: number; owner: number }>();
  const verdicts: string[] = [];
  let now = NOON;
  let seq = 0;
  const facts = (p: number, cd: number): gameplay.PlayFacts => ({ now, state: states[p] ?? null, rally: null, cooldownMs: cd, canvas: { width: W, height: H }, events: [], shields });

  for (const c of cmds) {
    now += c.dt;
    if (c.t === 'place' || c.t === 'burst') {
      const v = gameplay.decidePlacement(RULES, facts(c.p, c.cd), { at: { x: c.x, y: c.y }, burst: c.t === 'burst', rolls: [c.roll, 0] });
      if (!v.ok) {
        verdicts.push(v.reason === 'cooldown' ? `cooldown ${v.retryAfterMs}` : v.reason === 'shielded' ? `shielded ${v.until}` : v.reason);
        continue;
      }
      // As gameplay-repository `place`: one PixelPlaced per cell, consecutive seqs, the Burst's others marked.
      const first = seq + 1;
      for (const cell of v.cells) {
        seq += 1;
        log.push({ type: 'PixelPlaced', seq, x: cell.x, y: cell.y, newColor: c.color, actor: c.p, burstOf: seq === first ? null : first });
        projection.set(`${cell.x},${cell.y}`, { color: c.color, owner: c.p });
      }
      states[c.p] = v.state;
      verdicts.push(`ok ${v.cells.length}`);
    } else if (c.t === 'shield') {
      const v = gameplay.decideShield(RULES, facts(c.p, c.cd), { x: c.x, y: c.y });
      if (!v.ok) {
        verdicts.push(v.reason);
        continue;
      }
      shields.push({ id: `s${shields.length}`, ...v.rect, startsAt: now, endsAt: v.endsAt });
      states[c.p] = v.state;
      verdicts.push(`ok ${v.rect.x},${v.rect.y}`);
    } else if (c.t === 'wind') {
      const v = gameplay.decideSecondWind(RULES, facts(c.p, c.cd));
      if (!v.ok) {
        verdicts.push(v.reason);
        continue;
      }
      states[c.p] = v.state;
      verdicts.push('ok');
    } else {
      // As placement-repository `rollbackPixel`: nothing visible, nothing to do; else back to the survivor below.
      const key = `${c.x},${c.y}`;
      if (!projection.has(key)) {
        verdicts.push('absent');
        continue;
      }
      const revertTo = gameplay.cellSurvivors(log.filter((e) => e.x === c.x && e.y === c.y)).at(-2) ?? null;
      seq += 1;
      log.push({ type: 'PixelRolledBack', seq, x: c.x, y: c.y, newColor: revertTo?.newColor ?? null, actor: -1, burstOf: null });
      if (revertTo) projection.set(key, { color: revertTo.newColor, owner: revertTo.actor });
      else projection.delete(key);
      verdicts.push('ok');
    }
  }

  // Replay: the canvas as the stored log says, read back as storage hands it over.
  const stored = JSON.parse(JSON.stringify(log)) as Logged[];
  const survivors = fold(stored);
  const replayed = imageOf(gameplay.boardAt(survivors, seq));
  const live = imageOf([...projection].map(([k, v]) => ({ x: Number(k.split(',')[0]), y: Number(k.split(',')[1]), color: v.color })));
  if (!Buffer.from(live).equals(Buffer.from(replayed))) verdicts.push(`DIVERGED live projection != replay of the log`);

  const history: Record<string, string[]> = {};
  for (const [key, stack] of [...survivors].sort(([a], [b]) => (a < b ? -1 : 1))) if (stack.length > 0) history[key] = stack.map((e) => `${e.seq}:${e.newColor}:${e.actor}`);
  const holdings = Array.from({ length: PLAYERS }, (_, p) => [...survivors.values()].filter((s) => s.at(-1)?.actor === p).length);
  const players = states.map((s, p) => {
    const plays = log.filter((e) => e.type === 'PixelPlaced' && e.actor === p && e.burstOf === null).length;
    const charges = gameplay.settleBattery(s ?? { refills: [], spentAt: null }, now, RULES.battery.cap).charges;
    return `plays ${plays} counted ${s?.placements ?? 0} held ${[...(s?.powerups ?? [])].join('+')} charges ${charges}`;
  });
  const midway = imageOf(gameplay.boardAt(survivors, Math.floor(seq / 2)));
  return { verdicts, image: replayed, midway, history, players, holdings, seq, log };
}

// ---- The reference model: docs/GAMEPLAY.md §2 and §4 and the moderation stack, written plainly ----
// It shares no code with the engine: no @quad/core call, its own battery, shields and history.

function runOracle(cmds: readonly Cmd[]): Outcome {
  const cap = 3;
  const every = 5;
  const holdMax = 2;
  const shieldSize = 4;
  const shieldMs = 60_000;
  const relockMs = 600_000;
  const maxShielded = (W * H * 6.25) / 100;
  const players = Array.from({ length: PLAYERS }, () => ({ returns: [] as number[], counted: 0, held: [] as string[], plays: 0 }));
  const shields: Array<{ x: number; y: number; w: number; h: number; from: number; to: number }> = [];
  const cells = new Map<string, Array<{ seq: number; color: number; actor: number }>>();
  const verdicts: string[] = [];
  let now = NOON;
  let seq = 0;

  const pending = (p: (typeof players)[number]): number[] => p.returns.filter((t) => t > now).sort((a, b) => a - b);
  const charges = (p: (typeof players)[number]): number => Math.max(0, cap - pending(p).length);
  const nextCharge = (p: (typeof players)[number]): number => {
    const waiting = pending(p);
    return waiting[waiting.length - cap] as number;
  };
  const live = (s: (typeof shields)[number]): boolean => s.from <= now && now < s.to;
  const shieldOver = (x: number, y: number) => shields.find((s) => live(s) && x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h);
  const drop = (hand: string[], kind: string): void => void hand.splice(hand.indexOf(kind), 1);
  const paint = (x: number, y: number, color: number, actor: number): void => {
    seq += 1;
    const key = `${x},${y}`;
    cells.set(key, [...(cells.get(key) ?? []), { seq, color, actor }]);
  };

  for (const c of cmds) {
    now += c.dt;
    if (c.t === 'rollback') {
      const stack = cells.get(`${c.x},${c.y}`) ?? [];
      if (stack.length === 0) {
        verdicts.push('absent');
        continue;
      }
      stack.pop();
      seq += 1;
      verdicts.push('ok');
      continue;
    }
    const pl = players[c.p]!;
    if (c.t === 'wind') {
      if (!pl.held.includes('second_wind')) verdicts.push('no_powerup');
      else if (pending(pl).length === 0) verdicts.push('full');
      else {
        // The return time furthest off goes; the ones already past go with the stored row.
        pl.returns = pending(pl).slice(0, -1);
        drop(pl.held, 'second_wind');
        verdicts.push('ok');
      }
      continue;
    }
    if (c.t === 'shield') {
      if (!pl.held.includes('shield')) {
        verdicts.push('no_powerup');
        continue;
      }
      const x = Math.max(0, Math.min(c.x - shieldSize / 2, W - shieldSize));
      const y = Math.max(0, Math.min(c.y - shieldSize / 2, H - shieldSize));
      const overlaps = (s: (typeof shields)[number]): boolean => x < s.x + s.w && s.x < x + shieldSize && y < s.y + s.h && s.y < y + shieldSize;
      let refusal: string | null = null;
      for (const s of shields) {
        if (!overlaps(s)) continue;
        if (live(s)) refusal = 'overlap';
        else if (s.to <= now && now < s.to + relockMs) refusal = 'relock';
        if (refusal) break;
      }
      const covered = shieldSize * shieldSize + shields.filter(live).reduce((sum, s) => sum + s.w * s.h, 0);
      refusal ??= covered > maxShielded ? 'area' : null;
      if (refusal) {
        verdicts.push(refusal);
        continue;
      }
      shields.push({ x, y, w: shieldSize, h: shieldSize, from: now, to: now + shieldMs });
      drop(pl.held, 'shield');
      verdicts.push(`ok ${x},${y}`);
      continue;
    }
    // A placement or a Burst.
    let painted: Array<[number, number]>;
    if (c.t === 'burst') {
      if (!pl.held.includes('burst')) {
        verdicts.push('no_powerup');
        continue;
      }
      painted = [];
      for (let y = c.y - 1; y <= c.y + 1; y += 1) for (let x = c.x - 1; x <= c.x + 1; x += 1) if (x >= 0 && y >= 0 && x < W && y < H && !shieldOver(x, y)) painted.push([x, y]);
      if (painted.length === 0) {
        verdicts.push('nothing_to_paint');
        continue;
      }
    } else {
      const over = shieldOver(c.x, c.y);
      if (over) {
        verdicts.push(`shielded ${over.to}`);
        continue;
      }
      painted = [[c.x, c.y]];
    }
    if (charges(pl) < 1) {
      verdicts.push(`cooldown ${Math.max(1, nextCharge(pl) - now)}`);
      continue;
    }
    if (c.t === 'burst') drop(pl.held, 'burst');
    pl.returns = [...pending(pl), now + c.cd];
    pl.counted += 1;
    pl.plays += 1;
    if (pl.counted % every === 0) {
      const at = c.roll * 100;
      const kind = at < 50 ? 'second_wind' : at < 80 ? 'burst' : 'shield';
      if (pl.held.length < holdMax) pl.held.push(kind);
    }
    for (const [x, y] of painted) paint(x, y, c.color, c.p);
    verdicts.push(`ok ${painted.length}`);
  }

  const history: Record<string, string[]> = {};
  for (const [key, stack] of [...cells].sort(([a], [b]) => (a < b ? -1 : 1))) if (stack.length > 0) history[key] = stack.map((e) => `${e.seq}:${e.color}:${e.actor}`);
  const top = [...cells].flatMap(([key, stack]) => {
    const last = stack.at(-1);
    return last ? [{ x: Number(key.split(',')[0]), y: Number(key.split(',')[1]), color: last.color, actor: last.actor }] : [];
  });
  const half = Math.floor(seq / 2);
  const midway = [...cells].flatMap(([key, stack]) => {
    const shown = stack.filter((e) => e.seq <= half).at(-1);
    return shown ? [{ x: Number(key.split(',')[0]), y: Number(key.split(',')[1]), color: shown.color }] : [];
  });
  return {
    verdicts,
    image: imageOf(top),
    midway: imageOf(midway),
    history,
    players: players.map((p) => `plays ${p.plays} counted ${p.counted} held ${p.held.join('+')} charges ${charges(p)}`),
    holdings: Array.from({ length: PLAYERS }, (_, p) => top.filter((t) => t.actor === p).length),
    seq,
  };
}

// ---- The generator: seeded, so a seed is a reproduction ----------------------------------------

function rng(seed: number): () => number {
  let a = seed >>> 0; // mulberry32
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generate(seed: number): Cmd[] {
  const r = rng(seed);
  const int = (n: number): number => Math.floor(r() * n);
  // Most commands land in one 6x6 patch mid-canvas, so cells are fought over; the rest anywhere, edges included.
  const coord = (): [number, number] => (r() < 0.7 ? [5 + int(6), 5 + int(6)] : [int(W), int(H)]);
  // Some gaps are exactly a cooldown, a shield's life or its relock, so the rules meet their edges to the ms.
  const EDGES = [...COOLDOWNS, 60_000, 600_000, 660_000, 1] as const;
  const dt = (): number => {
    const k = r();
    return k < 0.35 ? 0 : k < 0.55 ? (EDGES[int(EDGES.length)] as number) : int(20 * MIN);
  };
  const cd = (): number => COOLDOWNS[int(COOLDOWNS.length)] as number;
  return Array.from({ length: 10 + int(140) }, (): Cmd => {
    const kind = r();
    const p = int(PLAYERS);
    const [x, y] = coord();
    if (kind < 0.55) return { t: 'place', p, x, y, color: int(32), dt: dt(), cd: cd(), roll: r() };
    if (kind < 0.67) return { t: 'burst', p, x, y, color: int(32), dt: dt(), cd: cd(), roll: r() };
    if (kind < 0.77) return { t: 'shield', p, x, y, dt: dt(), cd: cd() };
    if (kind < 0.85) return { t: 'wind', p, dt: dt(), cd: cd() };
    return { t: 'rollback', x, y, dt: dt() };
  });
}

// ---- The property and the shrinker --------------------------------------------------------------

/** Null when engine and model agree and the log replays to the same bytes twice; else what differs. */
function check(cmds: readonly Cmd[], opts: EngineOptions = {}): string | null {
  const engine = runEngine(cmds, opts);
  const model = runOracle(cmds);
  for (let i = 0; i < Math.max(engine.verdicts.length, model.verdicts.length); i += 1) {
    if (engine.verdicts[i] !== model.verdicts[i]) return `verdict #${i}: engine "${engine.verdicts[i]}" model "${model.verdicts[i]}"`;
  }
  if (engine.seq !== model.seq) return `last seq: engine ${engine.seq} model ${model.seq}`;
  if (!Buffer.from(engine.image).equals(Buffer.from(model.image))) return 'final image differs';
  if (!Buffer.from(engine.midway).equals(Buffer.from(model.midway))) return 'replay at the halfway seq differs';
  if (JSON.stringify(engine.history) !== JSON.stringify(model.history)) return 'cell history differs';
  if (JSON.stringify(engine.players) !== JSON.stringify(model.players)) return `player counts: engine ${JSON.stringify(engine.players)} model ${JSON.stringify(model.players)}`;
  if (JSON.stringify(engine.holdings) !== JSON.stringify(model.holdings)) return 'cells held per player differ';
  const again = runEngine(cmds, opts);
  if (!Buffer.from(again.image).equals(Buffer.from(engine.image)) || !Buffer.from(again.midway).equals(Buffer.from(engine.midway)) || JSON.stringify(again.log) !== JSON.stringify(engine.log)) return 'a second replay of the log is not byte-identical';
  return null;
}

/**
 * Greedy and deterministic, to a fixed point: drop chunks (halves down to single commands), then
 * pull each field toward its simplest value. Every step keeps the failure, so the result still fails
 * and no single command can be removed from it.
 */
function shrink(cmds: readonly Cmd[], fails: (c: readonly Cmd[]) => boolean): Cmd[] {
  let best = [...cmds];
  let changed = true;
  while (changed) {
    changed = false;
    for (let size = Math.max(1, Math.floor(best.length / 2)); size >= 1; size = size === 1 ? 0 : Math.max(1, Math.floor(size / 2))) {
      for (let i = 0; i + size <= best.length; ) {
        const next = [...best.slice(0, i), ...best.slice(i + size)];
        if (fails(next)) {
          best = next;
          changed = true;
        } else i += 1;
      }
    }
    for (let i = 0; i < best.length; i += 1) {
      const simpler: Array<Partial<Record<string, number>>> = [{ dt: 0 }, { p: 0 }, { x: 0 }, { y: 0 }, { color: 0 }, { cd: COOLDOWNS[0] }, { roll: 0 }];
      for (const patch of simpler) {
        const cur = best[i] as unknown as Record<string, unknown>;
        const [field, value] = Object.entries(patch)[0] as [string, number];
        if (!(field in cur) || cur[field] === value) continue;
        const next = [...best];
        next[i] = { ...cur, [field]: value } as unknown as Cmd;
        if (fails(next)) {
          best = next;
          changed = true;
        }
      }
    }
  }
  return best;
}

function report(seed: number, original: readonly Cmd[], minimal: readonly Cmd[], why: string): string {
  return [
    `replay check failed: ${why}`,
    `seed ${seed} (reproduce: REPLAY_SEED=${seed} REPLAY_RUNS=1 pnpm check:replay)`,
    `original length ${original.length}, minimal length ${minimal.length}:`,
    ...minimal.map((c) => `  ${JSON.stringify(c)}`),
  ].join('\n');
}

const RUNS = Number(process.env['REPLAY_RUNS'] ?? 300);
const FROM = Number(process.env['REPLAY_SEED'] ?? 1);

describe('canvas replay check', () => {
  it(
    'replays every generated command sequence exactly as the reference model plays it, byte for byte',
    () => {
      for (let seed = FROM; seed < FROM + RUNS; seed += 1) {
        const cmds = generate(seed);
        const why = check(cmds);
        if (why === null) continue;
        const minimal = shrink(cmds, (c) => check(c) !== null);
        expect.fail(report(seed, cmds, minimal, check(minimal) ?? why));
      }
    },
    600_000,
  );

  it('exercises what it claims to: overwrites, Bursts, shields, Second Winds, rollbacks and refusals', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 300; seed += 1) {
      const cmds = generate(seed);
      const { verdicts, log } = runEngine(cmds);
      cmds.forEach((c, i) => seen.add(`${c.t} ${verdicts[i]?.split(' ')[0]}`));
      const cells = new Set<string>();
      for (const e of log) {
        if (e.type === 'PixelPlaced' && cells.has(`${e.x},${e.y}`)) seen.add('overwrite');
        cells.add(`${e.x},${e.y}`);
      }
    }
    for (const want of ['overwrite', 'place ok', 'place cooldown', 'place shielded', 'burst ok', 'burst no_powerup', 'shield ok', 'shield overlap', 'shield relock', 'shield area', 'wind ok', 'wind full', 'rollback ok', 'rollback absent']) {
      expect(seen, want).toContain(want);
    }
  });

  it('shrinks a planted replay bug to a minimal reproduction and names its seed', () => {
    // The planted bug: a fold that ignores moderation, so a rolled-back placement comes back on replay.
    const leaky = { fold: (log: readonly Logged[]) => gameplay.foldLog(log.filter((e) => e.type !== 'PixelRolledBack')) };
    const seed = Array.from({ length: 50 }, (_, i) => i + 1).find((s) => check(generate(s), leaky) !== null);
    expect(seed).toBeDefined();
    const original = generate(seed as number);
    const minimal = shrink(original, (c) => check(c, leaky) !== null);
    expect(check(minimal, leaky)).not.toBeNull();
    expect(check(minimal)).toBeNull();
    // A placement and its rollback are all it takes.
    expect(minimal.map((c) => c.t)).toEqual(['place', 'rollback']);
    expect(report(seed as number, original, minimal, 'x')).toContain(`REPLAY_SEED=${seed}`);
  });
});
