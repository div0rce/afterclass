// @quad/core — Squirrels (docs/SQUIRRELS.md): a tray of fries on the lawn, and squirrels after it.
//
// Two players, a lawn each. Squirrels run for your tray; tap one before it gets there and it drops an
// acorn. Every acorn is a choice: bury some and earn faster, put a guard on your lawn, or send squirrels
// at the other one. A tray that runs out loses.
//
// The whole match is a pure machine over a timed command log (`duel.Rules`): where every squirrel
// comes from and when is fixed by the seed and the log, so the server and both pages agree on it
// without talking. Time is whole milliseconds from the start; every number in the state is whole.
import { seeded } from '../platform/offers.js';
import { leaned, other, type Outcome, type Rules, type Seat, type Timed } from '../duel/index.js';

// ---- The squirrels ---------------------------------------------------------------------------------

export type Kind = 'gray' | 'sprinter' | 'chonk' | 'hoodie' | 'baby' | 'mustard' | 'digger' | 'balloon' | 'coat' | 'goose';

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
  // Comes up out of a hole beside the tray: a mound, then a very short run. It goes for buried acorns first.
  digger: { hp: 1, peekMs: 800, runMs: 500, bite: 2, bounty: 2 },
  // Over every guard's head. One tap pops it.
  balloon: { hp: 1, peekMs: 400, runMs: 3600, bite: 2, bounty: 2 },
  // Three babies in a trench coat: tap it and out they come, from where it stood.
  coat: { hp: 1, peekMs: 500, runMs: 3000, bite: 3, bounty: 1 },
  // Not a squirrel. Left standing at the edge, it honks and the nearest guard runs off.
  goose: { hp: 3, peekMs: 1300, runMs: 3000, bite: 1, bounty: 3 },
};

/** What a player can send. A gang is four babies. */
export type Send = 'sprinter' | 'chonk' | 'hoodie' | 'gang' | 'mustard' | 'digger' | 'balloon' | 'coat' | 'goose';
/** What a player can put on their own lawn. */
export type GuardKind = 'beagle' | 'sprinkler' | 'bagel';
export type Card = Send | GuardKind;
export const SENDS: readonly Send[] = ['sprinter', 'chonk', 'hoodie', 'gang', 'mustard', 'digger', 'balloon', 'coat', 'goose'];
export const GUARDS: readonly GuardKind[] = ['beagle', 'bagel', 'sprinkler'];
export const isGuard = (card: Card): card is GuardKind => (GUARDS as readonly Card[]).includes(card);

export interface SendDef {
  readonly kind: Kind;
  readonly cost: number;
  readonly count: number;
}

export const SEND: Readonly<Record<Send, SendDef>> = {
  sprinter: { kind: 'sprinter', cost: 4, count: 1 },
  chonk: { kind: 'chonk', cost: 22, count: 1 },
  hoodie: { kind: 'hoodie', cost: 6, count: 1 },
  gang: { kind: 'baby', cost: 15, count: 4 },
  mustard: { kind: 'mustard', cost: 9, count: 1 },
  digger: { kind: 'digger', cost: 6, count: 1 },
  balloon: { kind: 'balloon', cost: 6, count: 1 },
  coat: { kind: 'coat', cost: 12, count: 1 },
  goose: { kind: 'goose', cost: 12, count: 1 },
};

export interface GuardDef {
  readonly cost: number;
  /** How long it stays. */
  readonly stayMs: number;
  /** How far it reaches, in tenths of a pace (`apart`). */
  readonly reach: number;
  /** After it does something, how long until it can again. */
  readonly restMs: number;
}

export const GUARD: Readonly<Record<GuardKind, GuardDef>> = {
  // Chases one squirrel off at a time. A chased squirrel keeps its acorns.
  beagle: { cost: 12, stayMs: 20_000, reach: 300, restMs: 1_600 },
  // Every squirrel it wets stops to shake itself dry, once.
  sprinkler: { cost: 7, stayMs: 25_000, reach: 330, restMs: 0 },
  // Squirrels that pass it eat it in place of your fries, until it is gone.
  bagel: { cost: 8, stayMs: 40_000, reach: 220, restMs: 0 },
};
export const WET_MS = 1_500;
/** Fries' worth of bites in a bagel. */
export const BAGEL_BITES = 4;

export const costOf = (card: Card): number => (isGuard(card) ? GUARD[card].cost : SEND[card].cost);

// ---- The deck --------------------------------------------------------------------------------------

/** Every card, in the order a player gets them. */
export const CARDS: readonly Card[] = ['sprinter', 'chonk', 'hoodie', 'gang', 'mustard', 'digger', 'beagle', 'bagel', 'sprinkler', 'balloon', 'coat', 'goose'];
/** How many finished matches a card takes, won or lost. The rest are there from the start (ADR-0060). */
export const UNLOCK: Readonly<Partial<Record<Card, number>>> = { sprinkler: 2, balloon: 5, coat: 9, goose: 14 };
export const unlocked = (card: Card, played: number): boolean => played >= (UNLOCK[card] ?? 0);
/** The next card to come and how many more matches it takes, or null with all of them in hand. */
export function nextCard(played: number): { readonly card: Card; readonly away: number } | null {
  const card = CARDS.find((c) => !unlocked(c, played));
  return card ? { card, away: (UNLOCK[card] ?? 0) - played } : null;
}

/** A deck: the six cards a player brings. Four are in hand; one that is played goes to the back. */
export type Deck = readonly Card[];
export const DECK_SIZE = 6;
export const HAND_SIZE = 4;
export const DEFAULT_DECK: Deck = ['sprinter', 'chonk', 'hoodie', 'gang', 'beagle', 'bagel'];

const isCard = (raw: unknown): raw is Card => typeof raw === 'string' && (CARDS as readonly string[]).includes(raw);
export function isDeck(raw: unknown, played = Infinity): raw is Deck {
  return Array.isArray(raw) && raw.length === DECK_SIZE && new Set(raw).size === DECK_SIZE && raw.every((c) => isCard(c) && unlocked(c, played));
}

// ---- The match -------------------------------------------------------------------------------------

export const FRIES = 20;
export const FIRST_ACORNS = 5;
export const REGULATION_MS = 90_000;
/** The rush: from here a tapped squirrel drops double, and they come thicker and faster. */
export const RUSH_MS = 60_000;
/** Level at the end of regulation, play goes on until one tray is ahead; at this time it is a draw. */
export const CAP_MS = 120_000;
/** A sent squirrel takes this long to cross the walk before it is on the other lawn. */
export const CROSS_MS = 1_800;
export const GANG_GAP_MS = 170;
/** Between two plays by one player. */
export const PLAY_GAP_MS = 300;
export const INCOME_MS = 3_000;
export const FIRST_WAVE_MS = 1_200;
/** A squirrel that comes on its own shows up to this long after its wave is called. */
export const WAVE_JITTER_MS = 350;
/** What each acorn stash costs to bury. Each pays one acorn more every `INCOME_MS`, for the rest of the match. */
export const BURY_COSTS: readonly number[] = [12, 18, 24];
/** Every this many sends also raise what comes in by one, up to `MAX_RAISE`: attacking pays, slower than burying does. */
export const SENDS_PER_RAISE = 2;
export const MAX_RAISE = 3;
export const MAX_STASH = BURY_COSTS.length;
export const HOODIE_COST = 2;
export const SMEAR_MS = 5_000;
/** What a sent squirrel brings home to whoever sent it: this many acorns for each fry, or for a stash it dug up. */
export const LOOT_FRY = 2;
export const LOOT_STASH = 6;
/** Every this many tapped out in a row without losing a fry pays extra: one acorn, then two, then three. */
export const COMBO_EVERY = 5;
export const MAX_COMBO_BONUS = 3;
/** The extra acorns for the tap that made the streak `combo` long. */
export const comboBonus = (combo: number, every = COMBO_EVERY): number => (combo > 0 && combo % every === 0 ? Math.min(MAX_COMBO_BONUS, combo / every) : 0);
/** A squirrel that is out stays in the state this long, so a page can show it go. */
export const KEEP_MS = 1_500;

// ---- Today's twist ---------------------------------------------------------------------------------
// One rule is different each day, the same for both players. The match's seed carries it, so a log
// still replays to the same match years later.

export type Twist = 'early' | 'gangs' | 'chonks' | 'dogs' | 'soft' | 'hot' | 'rush';
export const TWISTS: readonly Twist[] = ['early', 'gangs', 'chonks', 'dogs', 'soft', 'hot', 'rush'];
const TWIST_SLOTS = TWISTS.length + 1;
/** The twist a match is played under, or null for the plain game. */
export const twistOf = (seed: number): Twist | null => TWISTS[(seed % TWIST_SLOTS) - 1] ?? null;
/** The twist for a day, counted in whole days. */
export const twistOn = (day: number): Twist => TWISTS[((day % TWISTS.length) + TWISTS.length) % TWISTS.length] as Twist;
/** `random` moved to the nearest seed below it that plays under `twist`. */
export const seedWith = (random: number, twist: Twist | null): number => random - (random % TWIST_SLOTS) + (twist === null ? 0 : TWISTS.indexOf(twist) + 1);

export const EARLY_ACORNS = 15;
export const GANG_DAY = 6;
export const HOT_EVERY = 3;
export const EARLY_RUSH_MS = 45_000;
export const rushAt = (twist: Twist | null): number => (twist === 'rush' ? EARLY_RUSH_MS : RUSH_MS);
export const comboEvery = (twist: Twist | null): number => (twist === 'hot' ? HOT_EVERY : COMBO_EVERY);
/** How many come when a card is sent. */
export const countOf = (send: Send, twist: Twist | null): number => (send === 'gang' && twist === 'gangs' ? GANG_DAY : SEND[send].count);
/** What the next stash costs, or null with all of them buried. */
export function buryCost(stash: number, twist: Twist | null): number | null {
  const cost = BURY_COSTS[stash];
  return cost === undefined ? null : twist === 'soft' ? cost / 2 : cost;
}

/** What each twist is called, and what it changes. */
export const TWIST_WORDS: Readonly<Record<Twist, readonly [name: string, line: string]>> = {
  early: ['Head start', `Start with ${EARLY_ACORNS} acorns.`],
  gangs: ['Big litter', 'Gangs come in sixes.'],
  chonks: ['Chonk day', 'Wild chonks all match.'],
  dogs: ['Dog days', 'Guards stay twice as long.'],
  soft: ['Soft ground', 'Burying costs half.'],
  hot: ['Hot hands', 'Every third tap in a row pays extra.'],
  rush: ['Early rush', `Double acorns from ${EARLY_RUSH_MS / 1000} seconds.`],
};

// ---- The lawn --------------------------------------------------------------------------------------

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
/** Where a guard can stand. */
export const PADS: readonly Point[] = [
  { x: 0, y: 24 },
  { x: -62, y: 36 },
  { x: 62, y: 36 },
  { x: -62, y: 82 },
  { x: 62, y: 82 },
];
/** How far apart two points are on the ground, in hundredths of a pace: a lawn is ten paces by eight and a half. */
export const apart = (a: Point, b: Point): number => Math.hypot((a.x - b.x) * 5, (a.y - b.y) * 8.5);

export interface Squirrel {
  readonly id: number;
  /** Whose lawn it is on. */
  readonly field: Seat;
  readonly kind: Kind;
  /** Who sent it; null for one that came on its own. */
  readonly from: Seat | null;
  /** Where its run starts. */
  readonly start: Point;
  /** When it was sent; it is crossing the walk until `bornAt`. Null for one that came on its own. */
  readonly sentAt: number | null;
  /** On the lawn and tappable from here. */
  readonly bornAt: number;
  /** Starts its run. */
  readonly goAt: number;
  /** Reaches the tray. A wetting puts it back. */
  hitAt: number;
  /** When a sprinkler caught it: it stands still for `WET_MS`. */
  wetAt: number | null;
  hp: number;
  /** How it ended: tapped out, chased off by a guard, fed on a bagel, got to the tray, or (a hoodie) walked off. */
  out: 'tapped' | 'chased' | 'fed' | 'bit' | 'left' | null;
  outAt: number;
}

export interface Guard {
  readonly kind: GuardKind;
  /** An index into `PADS`. */
  readonly pad: number;
  readonly bornAt: number;
  goneAt: number;
  /** When it next looks for something to do. */
  nextAt: number;
  /** When it last did something. */
  actedAt: number;
  /** Bites left in a bagel. */
  left: number;
}

/** What a player can say: four lines, no typing (NG-CHAT). */
export type Taunt = 'nom' | 'skill' | 'wow' | 'gg';
export const TAUNTS: readonly Taunt[] = ['nom', 'skill', 'wow', 'gg'];
export const TAUNT_GAP_MS = 3_000;
export const TAUNT_MS = 2_200;

export interface Side {
  /** The deck as it lies: the first `HAND_SIZE` are in hand, the next one comes up after a play. */
  readonly cards: Card[];
  /** On this lawn, in order of their pads. */
  guards: Guard[];
  fries: number;
  acorns: number;
  /** Acorn stashes in the ground. */
  stash: number;
  /** When one was last dug up by the other player's digger. */
  robbedAt: number;
  /** Cards played. */
  plays: number;
  /** Of those, the ones sent at the other lawn. */
  sends: number;
  lastPlayAt: number;
  lastTapAt: number;
  /** Tapped out in a row since the last fry lost. */
  combo: number;
  bestCombo: number;
  tapped: number;
  /** Mustard on this player's screen until then. */
  smearUntil: number;
  taunt: { readonly say: Taunt; readonly at: number } | null;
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
  /** `pad` is where a guard goes, and null for a send. */
  | (Timed & { readonly t: 'play'; readonly card: Card; readonly pad: number | null })
  | (Timed & { readonly t: 'bury' })
  | (Timed & { readonly t: 'taunt'; readonly say: Taunt })
  | (Timed & { readonly t: 'forfeit' });

const lerp = (a: number, b: number, t: number): number => a + (b - a) * Math.max(0, Math.min(1, t));
/** A repeatable draw in [0, 1) for one numbered thing in one match. */
const rand = (seed: number, n: number): number => seeded((seed ^ Math.imul(n + 0x9e37, 0x85ebca6b)) >>> 0)();
/** A deck's cards in an order fixed by the match. */
const shuffled = (deck: Deck, seed: number, salt: number): Card[] =>
  deck.map((card) => ({ card, r: rand(seed, salt + CARDS.indexOf(card)) })).sort((a, b) => a.r - b.r).map((d) => d.card);

const RUSH_GAP = 0.85;
const RUSH_PACE = 0.9;
/** Time between squirrels that come on their own: slower at the start, quick by the end. */
export function waveGap(at: number, twist: Twist | null = null): number {
  const gap = at < REGULATION_MS ? lerp(1500, 620, at / REGULATION_MS) : lerp(620, 440, (at - REGULATION_MS) / (CAP_MS - REGULATION_MS));
  return Math.round(at >= rushAt(twist) ? gap * RUSH_GAP : gap);
}
/** They also run faster as the match goes on, and faster again in the rush. */
const pace = (at: number, twist: Twist | null): number => lerp(1, 0.8, at / REGULATION_MS) * (at >= rushAt(twist) ? RUSH_PACE : 1);

function waveKind(seed: number, wave: number, at: number): Kind {
  const r = rand(seed, wave * 4 + 1);
  if (twistOf(seed) === 'chonks' ? at >= 8_000 && r < 0.14 : at >= 55_000 && r < 0.07) return 'chonk';
  if (at >= 22_000 && r < 0.25) return 'sprinter';
  return 'gray';
}

/** Acorns a side gets every `INCOME_MS`. The rush adds one. */
export const income = (side: Pick<Side, 'stash' | 'sends'>): number => 1 + side.stash + Math.min(MAX_RAISE, Math.floor(side.sends / SENDS_PER_RAISE));
/** What an acorn counts for at this moment. */
export const worth = (state: Pick<State, 'seed' | 'at'>): 1 | 2 => (state.at >= rushAt(twistOf(state.seed)) ? 2 : 1);
export const handOf = (side: Pick<Side, 'cards'>): readonly Card[] => side.cards.slice(0, HAND_SIZE);

const SENT_ID = 100_000;
/** Ids kept for each play: six babies at most, or a coat and the three in it. */
const IDS_PER_PLAY = 8;

function born(id: number, field: Seat, kind: Kind, from: Seat | null, start: Point, sentAt: number | null, bornAt: number, runScale: number): Squirrel {
  const def = KIND[kind];
  const goAt = bornAt + def.peekMs;
  return { id, field, kind, from, start, sentAt, bornAt, goAt, hitAt: goAt + Math.round(def.runMs * runScale), wetAt: null, hp: def.hp, out: null, outAt: 0 };
}

export function start(seed: number, decks: readonly [Deck, Deck]): State {
  const acorns = twistOf(seed) === 'early' ? EARLY_ACORNS : FIRST_ACORNS;
  const side = (deck: Deck, seat: Seat): Side => ({
    cards: shuffled(deck, seed, 0xca4d + seat * 64), guards: [], fries: FRIES, acorns, stash: 0, robbedAt: -10_000, plays: 0, sends: 0, lastPlayAt: -PLAY_GAP_MS, lastTapAt: -10_000,
    combo: 0, bestCombo: 0, tapped: 0, smearUntil: 0, taunt: null,
  });
  return { seed, at: 0, sides: [side(decks[0], 0), side(decks[1], 1)], squirrels: [], wave: 0, nextWaveAt: FIRST_WAVE_MS, nextIncomeAt: INCOME_MS, outcome: null };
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

/** A squirrel reaches the tray. */
function bite(state: State, q: Squirrel): void {
  const side = state.sides[q.field];
  q.outAt = state.at;
  if (q.kind === 'hoodie') {
    q.out = 'left';
    return;
  }
  q.out = 'bit';
  if (q.kind === 'digger' && side.stash > 0) {
    // It came for the acorns. The fries are safe this time.
    side.stash -= 1;
    side.robbedAt = state.at;
    if (q.from !== null) state.sides[q.from].acorns += LOOT_STASH * worth(state);
    return;
  }
  lose(side, KIND[q.kind].bite);
  if (q.from !== null) state.sides[q.from].acorns += KIND[q.kind].bite * LOOT_FRY * worth(state);
  if (q.kind === 'mustard') side.smearUntil = state.at + SMEAR_MS;
}

/** How long babies out of a coat stand there looking surprised. */
const SPILL_MS = 260;
/** A squirrel has had its last tap, or the dog got to it. A coat falls open. */
function drop(state: State, q: Squirrel, out: 'tapped' | 'chased'): void {
  const where = place(q, state.at);
  q.out = out;
  q.outAt = state.at;
  if (q.kind !== 'coat') return;
  const part = Math.max(0.35, 1 - ran(q, state.at));
  for (let i = 0; i < 3; i += 1) {
    const start = { x: Math.round(where.x) + (i - 1) * 9, y: Math.round(where.y) + (i === 1 ? -5 : 3) };
    const goAt = state.at + SPILL_MS + i * 90;
    state.squirrels.push({ id: q.id + 1 + i, field: q.field, kind: 'baby', from: q.from, start, sentAt: null, bornAt: state.at, goAt, hitAt: goAt + Math.round(KIND.baby.runMs * part), wetAt: null, hp: 1, out: null, outAt: 0 });
  }
}

/** Who a guard could go for: on the lawn and running, and nothing a guard leaves alone. */
const ALONE: readonly Kind[] = ['hoodie', 'balloon', 'goose'];
function within(state: State, field: Seat, guard: Guard): Squirrel[] {
  const pad = PADS[guard.pad] as Point;
  return state.squirrels
    .filter((q) => q.field === field && !q.out && q.goAt <= state.at && !ALONE.includes(q.kind) && apart(place(q, state.at), pad) <= GUARD[guard.kind].reach)
    .sort((a, b) => a.hitAt - b.hitAt || a.id - b.id);
}

/** A guard looks this often. */
const LOOK_MS = 100;
function work(state: State, field: Seat, guard: Guard): void {
  guard.nextAt = state.at + LOOK_MS;
  const near = within(state, field, guard);
  if (guard.kind === 'sprinkler') {
    for (const q of near) {
      if (q.wetAt !== null) continue;
      q.wetAt = state.at;
      q.hitAt += WET_MS;
      guard.actedAt = state.at;
    }
    return;
  }
  const q = near[0];
  if (!q) return;
  guard.actedAt = state.at;
  if (guard.kind === 'beagle') {
    guard.nextAt = state.at + GUARD.beagle.restMs;
    q.hp -= 1;
    if (q.hp <= 0) drop(state, q, 'chased');
    return;
  }
  for (const eater of near) {
    if (guard.left <= 0) break;
    eater.out = 'fed';
    eater.outAt = state.at;
    guard.left -= KIND[eater.kind].bite;
  }
  if (guard.left <= 0) guard.goneAt = state.at;
}

/** A goose left alone at the edge honks, and the guard nearest to it is off. */
function honk(state: State, goose: Squirrel): void {
  const side = state.sides[goose.field];
  const nearest = [...side.guards].sort((a, b) => apart(PADS[a.pad] as Point, goose.start) - apart(PADS[b.pad] as Point, goose.start) || a.pad - b.pad)[0];
  if (nearest) nearest.goneAt = state.at;
}

/** When something next happens by itself. */
function due(state: State): number {
  let next = Math.min(state.nextWaveAt, state.nextIncomeAt, state.at < REGULATION_MS ? REGULATION_MS : CAP_MS);
  for (const q of state.squirrels) {
    if (q.out) continue;
    if (q.hitAt < next) next = q.hitAt;
    if (q.kind === 'goose' && q.goAt > state.at && q.goAt < next) next = q.goAt;
  }
  for (const side of state.sides) for (const g of side.guards) next = Math.min(next, g.nextAt, g.goneAt);
  return next;
}

export function advance(state: State, to: number): void {
  const twist = twistOf(state.seed);
  while (!state.outcome) {
    const next = due(state);
    if (next > to) break;
    const first = next > state.at;
    state.at = next;
    for (const q of state.squirrels) if (!q.out && q.hitAt === next) bite(state, q);
    if (first) for (const q of state.squirrels) if (!q.out && q.kind === 'goose' && q.goAt === next) honk(state, q);
    for (const field of [0, 1] as const) {
      const side = state.sides[field];
      if (!side.guards.length) continue;
      for (const g of side.guards) if (g.nextAt <= next && g.goneAt > next) work(state, field, g);
      side.guards = side.guards.filter((g) => g.goneAt > next);
    }
    if (state.nextIncomeAt === next) {
      for (const side of state.sides) side.acorns += income(side) + (worth(state) - 1);
      state.nextIncomeAt = next + INCOME_MS;
    }
    if (state.nextWaveAt === next) {
      const kind = waveKind(state.seed, state.wave, next);
      const spot = SPOTS[WALK_SPOTS + Math.floor(rand(state.seed, state.wave * 4 + 2) * (SPOTS.length - WALK_SPOTS))] as Point;
      // The same squirrel, from the same side, on both lawns: nobody's wave is easier. Each lawn's shows
      // a moment apart, so the two trays are not bitten in the same instant all match.
      for (const field of [0, 1] as const) {
        const late = Math.floor(rand(state.seed, state.wave * 4 + 3 + field) * WAVE_JITTER_MS);
        state.squirrels.push(born(state.wave * 2 + field, field, kind, null, spot, null, next + late, pace(next, twist)));
      }
      state.wave += 1;
      state.nextWaveAt = next + waveGap(next, twist);
    }
    settle(state);
  }
  if (!state.outcome && to > state.at) state.at = to;
  if (state.squirrels.some((q) => q.out && state.at - q.outAt > KEEP_MS)) state.squirrels = state.squirrels.filter((q) => !q.out || state.at - q.outAt <= KEEP_MS);
}

/** Play a card from the hand: a guard onto a free pad, or a send at the other lawn. */
function playCard(state: State, cmd: Extract<Cmd, { t: 'play' }>): boolean {
  const side = state.sides[cmd.seat];
  const slot = side.cards.indexOf(cmd.card);
  if (slot < 0 || slot >= HAND_SIZE) return false;
  const cost = costOf(cmd.card);
  if (side.acorns < cost || state.at - side.lastPlayAt < PLAY_GAP_MS) return false;
  const twist = twistOf(state.seed);
  if (isGuard(cmd.card)) {
    const pad = cmd.pad;
    if (pad === null || !PADS[pad] || side.guards.some((g) => g.pad === pad)) return false;
    const def = GUARD[cmd.card];
    const guard: Guard = { kind: cmd.card, pad, bornAt: state.at, goneAt: state.at + def.stayMs * (twist === 'dogs' ? 2 : 1), nextAt: state.at + LOOK_MS, actedAt: -10_000, left: cmd.card === 'bagel' ? BAGEL_BITES : 0 };
    side.guards = [...side.guards, guard].sort((a, b) => a.pad - b.pad);
  } else {
    if (cmd.pad !== null) return false;
    const def = SEND[cmd.card];
    const field = other(cmd.seat);
    for (let i = 0; i < countOf(cmd.card, twist); i += 1) {
      // The id comes from who sent it and their count, never from the order commands arrived in, so a
      // page that has not heard of the other player's last send still names every squirrel the same.
      const id = SENT_ID * (1 + cmd.seat) + side.plays * IDS_PER_PLAY + i;
      const spots = def.kind === 'digger' ? HOLES : SPOTS.slice(0, WALK_SPOTS);
      const spot = spots[Math.floor(rand(state.seed, id) * spots.length)] as Point;
      state.squirrels.push(born(id, field, def.kind, cmd.seat, spot, state.at, state.at + CROSS_MS + i * GANG_GAP_MS, pace(state.at, twist)));
    }
    side.sends += 1;
  }
  side.acorns -= cost;
  side.lastPlayAt = state.at;
  side.plays += 1;
  // The next card comes up where this one lay, and this one goes to the back.
  side.cards[slot] = side.cards[HAND_SIZE] as Card;
  side.cards.splice(HAND_SIZE, 1);
  side.cards.push(cmd.card);
  return true;
}

export function apply(state: State, cmd: Cmd): boolean {
  advance(state, cmd.at);
  if (state.outcome) return false;
  const side = state.sides[cmd.seat];
  if (cmd.t === 'forfeit') {
    state.outcome = { winner: other(cmd.seat), reason: 'forfeit', at: state.at };
    return true;
  }
  if (cmd.t === 'taunt') {
    if (side.taunt && state.at - side.taunt.at < TAUNT_GAP_MS) return false;
    side.taunt = { say: cmd.say, at: state.at };
    return true;
  }
  if (cmd.t === 'bury') {
    const cost = buryCost(side.stash, twistOf(state.seed));
    if (cost === null || side.acorns < cost) return false;
    side.acorns -= cost;
    side.stash += 1;
    return true;
  }
  if (cmd.t === 'play') return playCard(state, cmd);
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
  drop(state, q, 'tapped');
  side.tapped += 1;
  side.combo += 1;
  side.bestCombo = Math.max(side.bestCombo, side.combo);
  side.acorns += (KIND[q.kind].bounty + comboBonus(side.combo, comboEvery(twistOf(state.seed)))) * worth(state);
  return true;
}

/** How much of its run a squirrel has behind it at `at`, from 0 to 1. Time spent shaking itself dry is not running. */
function ran(q: Squirrel, at: number): number {
  const wet = q.wetAt === null ? 0 : WET_MS;
  const stood = q.wetAt === null ? 0 : Math.max(0, Math.min(WET_MS, at - q.wetAt));
  return Math.max(0, Math.min(1, (at - q.goAt - stood) / Math.max(1, q.hitAt - q.goAt - wet)));
}

/** Where a squirrel is on its lawn at `at`, and what it is doing. */
export function place(q: Squirrel, at: number): Point & { readonly stage: 'crossing' | 'peeking' | 'running' | 'wet' | 'out' } {
  const from = q.start;
  if (at < q.bornAt) {
    // Over the walk from the other lawn. A digger is already under its hole.
    const t = q.sentAt === null ? 1 : (at - q.sentAt) / Math.max(1, q.bornAt - q.sentAt);
    return { x: from.x, y: q.kind === 'digger' ? from.y : lerp(-70, from.y, t), stage: 'crossing' };
  }
  const t = ran(q, q.out ? q.outAt : at);
  const stage = q.out ? 'out' : at < q.goAt ? 'peeking' : q.wetAt !== null && at - q.wetAt < WET_MS ? 'wet' : 'running';
  return { x: lerp(from.x, TRAY.x, t), y: lerp(from.y, TRAY.y, t), stage };
}

// ---- The computer ----------------------------------------------------------------------------------

/** How often the computer thinks about spending. */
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
  /** How likely it is to spend, each time it thinks about it with the acorns in hand. */
  eager: [0.05, 0.9],
  /** How often it would rather bury than play a card, before the last half minute. */
  greedy: [0.1, 0.55],
  smeared: 1.4,
} as const;

/** What it saves up for: a stash or one card in its hand, picked when the last thing went. */
function wish(state: State, seat: Seat, s: number): { readonly bury: true } | { readonly card: Card; readonly pad: number | null } | null {
  const mine = state.sides[seat];
  const done = mine.plays * 8 + mine.stash;
  const draw = (n: number): number => rand(state.seed, 7919 * (seat + 1) + done * 16 + n);
  if (mine.stash < MAX_STASH && state.at < RUSH_MS - 15_000 && draw(0) < lerp(BOT.greedy[0], BOT.greedy[1], s)) return { bury: true };
  const free = PADS.map((_, i) => i).filter((i) => !mine.guards.some((g) => g.pad === i));
  const hand = handOf(mine).filter((c) => (isGuard(c) ? mine.guards.length < 3 : c !== 'goose' || state.sides[other(seat)].guards.length > 0));
  const card = hand[Math.floor(draw(1) * hand.length)];
  if (!card) return null;
  return { card, pad: isGuard(card) ? (free[Math.floor(draw(2) * free.length)] as number) : null };
}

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
    if (rand(state.seed, think + seat) >= lerp(BOT.eager[0], BOT.eager[1], s)) continue;
    const want = wish(state, seat, s);
    if (!want) continue;
    if ('bury' in want) {
      if (mine.acorns >= (buryCost(mine.stash, twistOf(state.seed)) ?? Infinity)) out.push({ t: 'bury', seat, at: think });
    } else if (mine.acorns >= costOf(want.card)) out.push({ t: 'play', seat, ...want, at: think });
    break;
  }
  return out.sort((a, b) => a.at - b.at);
}

// ---- As a duel -------------------------------------------------------------------------------------

function command(raw: unknown, seat: Seat, at: number): Cmd | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const pad = c['pad'] ?? null;
  if (c['t'] === 'tap' && Number.isSafeInteger(c['id'])) return { t: 'tap', seat, at, id: c['id'] as number };
  if (c['t'] === 'play' && isCard(c['card']) && (pad === null || Number.isSafeInteger(pad))) return { t: 'play', seat, at, card: c['card'], pad: pad as number | null };
  if (c['t'] === 'bury') return { t: 'bury', seat, at };
  if (c['t'] === 'taunt' && typeof c['say'] === 'string' && (TAUNTS as readonly string[]).includes(c['say'])) return { t: 'taunt', seat, at, say: c['say'] as Taunt };
  if (c['t'] === 'forfeit') return { t: 'forfeit', seat, at };
  return null;
}

/**
 * What the computer brings: a different deck each match, fixed by the match's seed, from the cards
 * its player has met. Always at least one guard, so nobody meets their first dog by surprise later on.
 */
export function computerDeck(seed: number, played = Infinity): Deck {
  const known = shuffled(CARDS.filter((c) => unlocked(c, played)), seed, 0x5eed);
  const guard = known.find(isGuard) as Card;
  const drawn = [guard, ...known.filter((c) => c !== guard)].slice(0, DECK_SIZE);
  return CARDS.filter((c) => drawn.includes(c));
}

export const RULES: Rules<State, Cmd, Deck> = {
  id: 'squirrels',
  defaultLoadout: DEFAULT_DECK,
  loadout: (raw, played) => (isDeck(raw, played) ? raw : null),
  computerLoadout: computerDeck,
  seed: (random, day, played) => seedWith(random, played === 0 ? null : twistOn(day)),
  today: twistOn,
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
