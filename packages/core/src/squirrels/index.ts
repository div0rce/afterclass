// @quad/core — Squirrels (docs/SQUIRRELS.md): a tray of fries on the lawn, and squirrels after it.
//
// Two players, a lawn each. Squirrels pop up at the edge of your lawn and run for your tray; tap one
// before it gets there and it drops an acorn. Acorns send squirrels at the other lawn, and every few
// sends raise what you earn for the rest of the match. A tray that runs out loses.
//
// The whole match is a pure machine over a timed command log (`duel.Rules`): where every squirrel
// comes from and when is fixed by the seed and the log, so the server and both pages agree on it
// without talking. Time is whole milliseconds from the start; every number in the state is whole.
import { seeded } from '../platform/offers.js';
import { leaned, other, type Outcome, type Rules, type Seat, type Timed } from '../duel/index.js';

// ---- The squirrels ---------------------------------------------------------------------------------

export type Kind = 'gray' | 'sprinter' | 'chonk' | 'hoodie' | 'baby' | 'mustard' | 'digger';

export interface KindDef {
  /** Taps it takes. */
  readonly hp: number;
  /** How long it sits at the edge looking around before it runs. It can be tapped from the first moment. */
  readonly peekMs: number;
  readonly runMs: number;
  /** Fries it takes if it reaches the tray. */
  readonly bite: number;
  /** Acorns it drops when tapped out. */
  readonly bounty: number;
}

export const KIND: Readonly<Record<Kind, KindDef>> = {
  gray: { hp: 1, peekMs: 500, runMs: 2300, bite: 1, bounty: 1 },
  sprinter: { hp: 1, peekMs: 250, runMs: 1000, bite: 1, bounty: 2 },
  chonk: { hp: 5, peekMs: 600, runMs: 4200, bite: 4, bounty: 3 },
  // The one in a hoodie is a student. It walks to the tray, takes nothing and leaves. Tapping it costs fries.
  hoodie: { hp: 1, peekMs: 500, runMs: 3200, bite: 0, bounty: 0 },
  baby: { hp: 1, peekMs: 300, runMs: 1800, bite: 1, bounty: 1 },
  // Two taps. If it reaches the tray it also squirts mustard across the screen.
  mustard: { hp: 2, peekMs: 500, runMs: 2600, bite: 1, bounty: 2 },
  // Comes up out of a hole beside the tray: a mound, then a very short run.
  digger: { hp: 1, peekMs: 800, runMs: 500, bite: 2, bounty: 2 },
};

/** What a player can send. A gang is four babies. */
export type Send = 'sprinter' | 'chonk' | 'hoodie' | 'gang' | 'mustard' | 'digger';
export const SENDS: readonly Send[] = ['sprinter', 'chonk', 'hoodie', 'gang', 'mustard', 'digger'];

export interface SendDef {
  readonly kind: Kind;
  readonly cost: number;
  readonly count: number;
}

export const SEND: Readonly<Record<Send, SendDef>> = {
  sprinter: { kind: 'sprinter', cost: 6, count: 1 },
  chonk: { kind: 'chonk', cost: 18, count: 1 },
  hoodie: { kind: 'hoodie', cost: 6, count: 1 },
  gang: { kind: 'baby', cost: 16, count: 4 },
  mustard: { kind: 'mustard', cost: 9, count: 1 },
  digger: { kind: 'digger', cost: 8, count: 1 },
};

/** A deck: the four sends a player brings. */
export type Deck = readonly Send[];
export const DECK_SIZE = 4;
export const DEFAULT_DECK: Deck = ['sprinter', 'chonk', 'hoodie', 'gang'];

export function isDeck(raw: unknown): raw is Deck {
  return Array.isArray(raw) && raw.length === DECK_SIZE && new Set(raw).size === DECK_SIZE && raw.every((s) => typeof s === 'string' && (SENDS as readonly string[]).includes(s));
}

// ---- The match -------------------------------------------------------------------------------------

export const FRIES = 20;
export const REGULATION_MS = 90_000;
/** The rush: from here the acorns that come on their own double. */
export const RUSH_MS = 60_000;
/** Level at the end of regulation, play goes on until one tray is ahead; at this time it is a draw. */
export const CAP_MS = 120_000;
/** A sent squirrel takes this long to cross the walk before it is on the other lawn. */
export const CROSS_MS = 1_800;
export const GANG_GAP_MS = 170;
export const SEND_GAP_MS = 300;
export const INCOME_MS = 3_000;
export const FIRST_WAVE_MS = 1_200;
/** A squirrel that comes on its own shows up to this long after its wave is called. */
export const WAVE_JITTER_MS = 350;
/** Every this many sends, the acorns that come on their own go up by one, up to `MAX_INCOME`. */
export const SENDS_PER_INCOME = 3;
export const MAX_INCOME = 4;
export const HOODIE_COST = 2;
export const SMEAR_MS = 5_000;
/** Every this many tapped out in a row without losing a fry pays extra: one acorn, then two, then three. */
export const COMBO_EVERY = 5;
export const MAX_COMBO_BONUS = 3;
/** The extra acorns for the tap that made the streak `combo` long. */
export const comboBonus = (combo: number): number => (combo > 0 && combo % COMBO_EVERY === 0 ? Math.min(MAX_COMBO_BONUS, combo / COMBO_EVERY) : 0);
/** A squirrel that is out stays in the state this long, so a page can show it go. */
export const KEEP_MS = 1_500;

/** A lawn, in its own player's eyes: x from -100 (left) to 100, y from 0 (the walk) to 100 (the near edge). */
export interface Point {
  readonly x: number;
  readonly y: number;
}
export const TRAY: Point = { x: 0, y: 56 };
/** Where squirrels come onto a lawn. The first three are on the walk: sent squirrels cross there. */
export const SPOTS: readonly Point[] = [
  { x: -60, y: 0 },
  { x: 0, y: 0 },
  { x: 60, y: 0 },
  { x: -100, y: 24 },
  { x: -100, y: 58 },
  { x: -100, y: 90 },
  { x: 100, y: 24 },
  { x: 100, y: 58 },
  { x: 100, y: 90 },
  { x: -52, y: 100 },
  { x: 52, y: 100 },
];
const WALK_SPOTS = 3;
/** Where a digger comes up. */
export const HOLES: readonly Point[] = [
  { x: -36, y: 38 },
  { x: 36, y: 38 },
  { x: -32, y: 78 },
  { x: 32, y: 78 },
];

export interface Squirrel {
  readonly id: number;
  /** Whose lawn it is on. */
  readonly field: Seat;
  readonly kind: Kind;
  /** Who sent it; null for one that came on its own. */
  readonly from: Seat | null;
  /** An index into `SPOTS`, or into `HOLES` for a digger. */
  readonly spot: number;
  /** When it was sent; it is crossing the walk until `bornAt`. Null for one that came on its own. */
  readonly sentAt: number | null;
  /** On the lawn and tappable from here. */
  readonly bornAt: number;
  /** Starts its run. */
  readonly goAt: number;
  /** Reaches the tray. */
  readonly hitAt: number;
  hp: number;
  /** How it ended: tapped out, got to the tray, or (a hoodie) walked off. */
  out: 'tapped' | 'bit' | 'left' | null;
  outAt: number;
}

export interface Side {
  readonly deck: Deck;
  fries: number;
  acorns: number;
  /** Send commands accepted. */
  sends: number;
  lastSendAt: number;
  lastTapAt: number;
  /** Tapped out in a row since the last fry lost. */
  combo: number;
  bestCombo: number;
  tapped: number;
  /** Mustard on this player's screen until then. */
  smearUntil: number;
}

export interface State {
  readonly seed: number;
  at: number;
  readonly sides: [Side, Side];
  /** Crossing, on a lawn, or out within the last `KEEP_MS`. */
  squirrels: Squirrel[];
  wave: number;
  nextWaveAt: number;
  nextIncomeAt: number;
  outcome: Outcome | null;
}

export type Cmd =
  | (Timed & { readonly t: 'tap'; readonly id: number })
  | (Timed & { readonly t: 'send'; readonly send: Send })
  | (Timed & { readonly t: 'forfeit' });

const lerp = (a: number, b: number, t: number): number => a + (b - a) * Math.max(0, Math.min(1, t));
/** A repeatable draw in [0, 1) for one numbered thing in one match. */
const rand = (seed: number, n: number): number => seeded((seed ^ Math.imul(n + 0x9e37, 0x85ebca6b)) >>> 0)();

/** Time between squirrels that come on their own: slower at the start, quick by the end. */
export function waveGap(at: number): number {
  return Math.round(at < REGULATION_MS ? lerp(1500, 560, at / REGULATION_MS) : lerp(560, 400, (at - REGULATION_MS) / (CAP_MS - REGULATION_MS)));
}
/** They also run faster as the match goes on. */
const pace = (at: number): number => lerp(1, 0.74, at / REGULATION_MS);

function waveKind(seed: number, wave: number, at: number): Kind {
  const r = rand(seed, wave * 4 + 1);
  if (at >= 55_000 && r < 0.07) return 'chonk';
  if (at >= 22_000 && r < 0.25) return 'sprinter';
  return 'gray';
}

/** Acorns a side gets every `INCOME_MS`, before the rush doubles it. */
export const income = (side: Pick<Side, 'sends'>): number => Math.min(MAX_INCOME, 1 + Math.floor(side.sends / SENDS_PER_INCOME));

const SENT_ID = 100_000;

function born(id: number, field: Seat, kind: Kind, from: Seat | null, spot: number, sentAt: number | null, bornAt: number, runScale: number): Squirrel {
  const def = KIND[kind];
  const goAt = bornAt + def.peekMs;
  return { id, field, kind, from, spot, sentAt, bornAt, goAt, hitAt: goAt + Math.round(def.runMs * runScale), hp: def.hp, out: null, outAt: 0 };
}

export function start(seed: number, decks: readonly [Deck, Deck]): State {
  const side = (deck: Deck): Side => ({ deck, fries: FRIES, acorns: 0, sends: 0, lastSendAt: -SEND_GAP_MS, lastTapAt: -10_000, combo: 0, bestCombo: 0, tapped: 0, smearUntil: 0 });
  return { seed, at: 0, sides: [side(decks[0]), side(decks[1])], squirrels: [], wave: 0, nextWaveAt: FIRST_WAVE_MS, nextIncomeAt: INCOME_MS, outcome: null };
}

/** Whether the match is decided at this instant. Called after everything that happens at it. */
function settle(state: State): void {
  if (state.outcome) return;
  const [a, b] = [state.sides[0].fries, state.sides[1].fries];
  const end = (winner: Seat | null, reason: string): void => {
    state.outcome = { winner, reason, at: state.at };
  };
  if (a <= 0 && b <= 0) end(null, 'empty');
  else if (a <= 0) end(1, 'empty');
  else if (b <= 0) end(0, 'empty');
  else if (state.at >= REGULATION_MS && a !== b) end(a > b ? 0 : 1, state.at === REGULATION_MS ? 'time' : 'overtime');
  else if (state.at >= CAP_MS) end(null, 'draw');
}

function lose(side: Side, fries: number): void {
  side.fries = Math.max(0, side.fries - fries);
  side.combo = 0;
}

export function advance(state: State, to: number): void {
  while (!state.outcome) {
    let next = Math.min(state.nextWaveAt, state.nextIncomeAt, state.at < REGULATION_MS ? REGULATION_MS : CAP_MS);
    for (const q of state.squirrels) if (!q.out && q.hitAt < next) next = q.hitAt;
    if (next > to) break;
    state.at = next;
    for (const q of state.squirrels) {
      if (q.out || q.hitAt !== next) continue;
      q.outAt = next;
      const side = state.sides[q.field];
      if (q.kind === 'hoodie') {
        q.out = 'left';
        continue;
      }
      q.out = 'bit';
      lose(side, KIND[q.kind].bite);
      if (q.kind === 'mustard') side.smearUntil = next + SMEAR_MS;
    }
    if (state.nextIncomeAt === next) {
      for (const side of state.sides) side.acorns += income(side) * (next >= RUSH_MS ? 2 : 1);
      state.nextIncomeAt = next + INCOME_MS;
    }
    if (state.nextWaveAt === next) {
      const kind = waveKind(state.seed, state.wave, next);
      const spot = WALK_SPOTS + Math.floor(rand(state.seed, state.wave * 4 + 2) * (SPOTS.length - WALK_SPOTS));
      // The same squirrel, from the same side, on both lawns: nobody's wave is easier. Each lawn's shows
      // a moment apart, so the two trays are not bitten in the same instant all match.
      for (const field of [0, 1] as const) {
        const late = Math.floor(rand(state.seed, state.wave * 4 + 3 + field) * WAVE_JITTER_MS);
        state.squirrels.push(born(state.wave * 2 + field, field, kind, null, spot, null, next + late, pace(next)));
      }
      state.wave += 1;
      state.nextWaveAt = next + waveGap(next);
    }
    settle(state);
  }
  if (!state.outcome && to > state.at) state.at = to;
  if (state.squirrels.some((q) => q.out && state.at - q.outAt > KEEP_MS)) state.squirrels = state.squirrels.filter((q) => !q.out || state.at - q.outAt <= KEEP_MS);
}

export function apply(state: State, cmd: Cmd): boolean {
  advance(state, cmd.at);
  if (state.outcome) return false;
  const side = state.sides[cmd.seat];
  if (cmd.t === 'forfeit') {
    state.outcome = { winner: other(cmd.seat), reason: 'forfeit', at: state.at };
    return true;
  }
  if (cmd.t === 'send') {
    const def = SEND[cmd.send];
    if (!side.deck.includes(cmd.send) || side.acorns < def.cost || state.at - side.lastSendAt < SEND_GAP_MS) return false;
    side.acorns -= def.cost;
    side.lastSendAt = state.at;
    const field = other(cmd.seat);
    for (let i = 0; i < def.count; i += 1) {
      // The id comes from who sent it and their count, never from the order commands arrived in, so a
      // page that has not heard of the other player's last send still names every squirrel the same.
      const id = SENT_ID * (1 + cmd.seat) + side.sends * 8 + i;
      const digger = def.kind === 'digger';
      const spot = Math.floor(rand(state.seed, id) * (digger ? HOLES.length : WALK_SPOTS));
      state.squirrels.push(born(id, field, def.kind, cmd.seat, spot, state.at, state.at + CROSS_MS + i * GANG_GAP_MS, pace(state.at)));
    }
    side.sends += 1;
    return true;
  }
  const q = state.squirrels.find((s) => s.id === cmd.id && s.field === cmd.seat && !s.out && s.bornAt <= state.at);
  if (!q) return false;
  side.lastTapAt = state.at;
  if (q.kind === 'hoodie') {
    q.out = 'tapped';
    q.outAt = state.at;
    lose(side, HOODIE_COST);
    settle(state);
    return true;
  }
  q.hp -= 1;
  if (q.hp > 0) return true;
  q.out = 'tapped';
  q.outAt = state.at;
  side.tapped += 1;
  side.combo += 1;
  side.bestCombo = Math.max(side.bestCombo, side.combo);
  side.acorns += KIND[q.kind].bounty + comboBonus(side.combo);
  return true;
}

/** Where a squirrel is on its lawn at `at`, and what it is doing. Drawing only: no rule reads it. */
export function place(q: Squirrel, at: number): Point & { readonly stage: 'crossing' | 'peeking' | 'running' | 'out' } {
  const digger = q.kind === 'digger';
  const spot = ((digger ? HOLES : SPOTS)[q.spot] ?? TRAY) as Point;
  if (at < q.bornAt) {
    // Over the walk from the other lawn. A digger is already under its hole.
    const t = q.sentAt === null ? 1 : (at - q.sentAt) / Math.max(1, q.bornAt - q.sentAt);
    return { x: spot.x, y: digger ? spot.y : lerp(-70, spot.y, t), stage: 'crossing' };
  }
  if (q.out) {
    const end = q.out === 'tapped' ? Math.min(q.outAt, q.hitAt) : q.hitAt;
    const t = (end - q.goAt) / Math.max(1, q.hitAt - q.goAt);
    return { x: lerp(spot.x, TRAY.x, t), y: lerp(spot.y, TRAY.y, t), stage: 'out' };
  }
  if (at < q.goAt) return { x: spot.x, y: spot.y, stage: 'peeking' };
  const t = (at - q.goAt) / Math.max(1, q.hitAt - q.goAt);
  return { x: lerp(spot.x, TRAY.x, t), y: lerp(spot.y, TRAY.y, t), stage: 'running' };
}

// ---- The computer ----------------------------------------------------------------------------------

/** How often the computer thinks about sending. */
const THINK_MS = 400;
/** How the computer plays, each as [at skill 0, at skill 1]. */
const BOT = {
  /** Milliseconds from one tap to the next. */
  beat: [520, 250],
  /** Milliseconds before it notices a squirrel. */
  react: [900, 240],
  /** The share of squirrels it never goes for. */
  miss: [0.14, 0.015],
  /** The share of hoodies it taps. */
  fooled: [0.45, 0.03],
  /** How likely it is to send, each time it thinks about it with the acorns in hand. */
  eager: [0.05, 0.9],
  smeared: 1.4,
} as const;

/**
 * What the computer does in `(from, to]`. Like a person it sees a squirrel a moment after it shows,
 * taps slower when the lawn is crowded, misses some outright, and sometimes taps the hoodie. All of
 * it is drawn from the match's seed, so the same match plays the same way twice.
 */
export function bot(state: State, seat: Seat, skill: number, from: number, to: number): Cmd[] {
  if (state.outcome) return [];
  const mine = state.sides[seat];
  const s = leaned(skill, (mine.fries - state.sides[other(seat)].fries) / FRIES);
  const out: Cmd[] = [];
  // One thumb: a tap, then a beat before the next. Mustard on the screen slows it like it slows a person.
  const beat = Math.round(lerp(BOT.beat[0], BOT.beat[1], s) * (mine.smearUntil > from ? BOT.smeared : 1));
  const targets = state.squirrels
    .filter((q) => q.field === seat && !q.out && rand(state.seed, q.id * 8 + 3) >= (q.kind === 'hoodie' ? 1 - lerp(BOT.fooled[0], BOT.fooled[1], s) : lerp(BOT.miss[0], BOT.miss[1], s)))
    .map((q) => ({ q, hp: q.hp, seen: q.bornAt + Math.round(lerp(BOT.react[0], BOT.react[1], s) * (0.75 + 0.5 * rand(state.seed, q.id * 8 + 4))) }))
    .sort((a, b) => a.q.hitAt - b.q.hitAt);
  let at = Math.max(from + 1, mine.lastTapAt + beat);
  while (at <= to) {
    const live = targets.filter((t) => t.hp > 0 && at < t.q.hitAt);
    // The one nearest the tray that it has noticed; with none noticed yet, it waits for the first.
    const pick = live.find((t) => t.seen <= at);
    if (!pick) {
      const wake = Math.min(...live.map((t) => t.seen));
      if (!(wake <= to)) break;
      at = wake;
      continue;
    }
    out.push({ t: 'tap', seat, id: pick.q.id, at });
    pick.hp -= 1;
    at += beat;
  }
  for (let think = (Math.floor(from / THINK_MS) + 1) * THINK_MS; think <= to; think += THINK_MS) {
    // It saves for one send at a time, picked when the last one went.
    const want = mine.deck[Math.floor(rand(state.seed, 7919 * (seat + 1) + mine.sends) * mine.deck.length)] as Send;
    if (mine.acorns >= SEND[want].cost && rand(state.seed, think + seat) < lerp(BOT.eager[0], BOT.eager[1], s)) {
      out.push({ t: 'send', seat, send: want, at: think });
      break;
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

// ---- As a duel -------------------------------------------------------------------------------------

function command(raw: unknown, seat: Seat, at: number): Cmd | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  if (c['t'] === 'tap' && Number.isSafeInteger(c['id'])) return { t: 'tap', seat, at, id: c['id'] as number };
  if (c['t'] === 'send' && typeof c['send'] === 'string' && (SENDS as readonly string[]).includes(c['send'])) return { t: 'send', seat, at, send: c['send'] as Send };
  if (c['t'] === 'forfeit') return { t: 'forfeit', seat, at };
  return null;
}

/** The four the computer brings: a different hand each match, fixed by the match's seed. */
export function computerDeck(seed: number): Deck {
  const drawn = SENDS.map((send, i) => ({ send, r: rand(seed, 0x5eed + i) }))
    .sort((a, b) => a.r - b.r)
    .slice(0, DECK_SIZE)
    .map((d) => d.send);
  return SENDS.filter((send) => drawn.includes(send));
}

export const RULES: Rules<State, Cmd, Deck> = {
  id: 'squirrels',
  defaultLoadout: DEFAULT_DECK,
  loadout: (raw) => (isDeck(raw) ? raw : null),
  computerLoadout: computerDeck,
  start,
  command,
  advance,
  apply,
  outcome: (state) => state.outcome,
  left: (state, seat) => state.sides[seat].fries,
  forfeit: (seat, at) => ({ t: 'forfeit', seat, at }),
  bot,
  capMs: CAP_MS,
};
