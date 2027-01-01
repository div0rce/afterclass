// apps/web — the first play of Squirrels (docs/SQUIRRELS.md §9): a practice round on the game's real
// rules against a scripted Computer that never taps. It waits at each new thing until the player has
// done it, counts nowhere, and cannot be lost.
import { duel, squirrels as sq } from '@quad/core';
import type { Lesson, Step } from './first-play';

/** A match, and how far the Computer is through its script. */
export type Drilled = sq.State & { readonly done: Set<'student' | 'purse'>; extra: number };

/** The hand the lesson is taught with. Nothing is shuffled: the card it asks for is always there. */
const HAND: sq.Deck = ['sprinter', 'beagle', 'hoodie', 'chonk', 'gang', 'bagel'];
/** A seed that plays the plain game. */
const SEED = sq.seedWith(8, null);
const STEP_MS = 50;
/** The lawn stops here, well before the bell, for a player who leaves the last key waiting. */
const REST_MS = 80_000;
/** What the guard and the stash cost together, and a little over. */
const PURSE = 30;
/** No squirrel comes by itself: every one in the lesson is in the script. */
const NEVER = Number.MAX_SAFE_INTEGER;

const visit = (state: Drilled, id: number, bornAt: number, start: sq.Point, runMs: number): void => {
  state.squirrels.push({ id, field: 0, kind: 'gray', from: null, start, sentAt: null, bornAt, goAt: bornAt + 500, hitAt: bornAt + 500 + runMs, wetAt: null, hp: 1, out: null, outAt: 0 });
};

export function startDrill(): Drilled {
  const state: Drilled = Object.assign(sq.start(SEED, [HAND, sq.DEFAULT_DECK]), { done: new Set<'student' | 'purse'>(), extra: 0 });
  state.nextWaveAt = NEVER;
  for (const side of state.sides) side.cards.splice(0, sq.DECK_SIZE, ...HAND);
  visit(state, 2, 500, { x: 100, y: 24 }, 3200);
  return state;
}

const student = (state: Drilled): sq.Squirrel | undefined => state.squirrels.find((q) => q.kind === 'hoodie');

/** The Computer's part, and what the lesson hands the player to go on with. */
function script(state: Drilled): void {
  const [me, them] = state.sides;
  // Their fries have been taken once: now it is the student's turn to walk over.
  if (!state.done.has('student') && them.fries < sq.FRIES) {
    them.acorns = Math.max(them.acorns, sq.SEND.hoodie.cost);
    if (sq.apply(state, { t: 'play', seat: 1, at: state.at, card: 'hoodie', pad: null })) state.done.add('student');
  }
  if (!state.done.has('purse') && student(state)?.out) {
    state.done.add('purse');
    me.acorns = Math.max(me.acorns, PURSE);
  }
  // Something for the beagle to do.
  if (me.guards.length && state.extra < 12 && !state.squirrels.some((q) => q.field === 0 && !q.out)) {
    state.extra += 1;
    visit(state, 2 + state.extra * 2, state.at + 300, state.extra % 2 ? { x: -100, y: 24 } : { x: -100, y: 58 }, 2600);
  }
}

/** Move the round on by `ms`. */
export function stepDrill(state: Drilled, ms: number): void {
  const to = Math.min(REST_MS, state.at + ms);
  while (state.at < to) {
    sq.advance(state, Math.min(to, state.at + STEP_MS));
    script(state);
  }
}

const steps: readonly Step<Drilled>[] = [
  { id: 'tap', say: 'Tap it before it eats your fries', point: 'target', when: (s) => s.at >= 1500, until: (s) => s.sides[0].tapped > 0 },
  { id: 'send', say: 'Acorns. Send a squirrel at theirs', point: 'card-sprinter', until: (s) => s.sides[0].sends > 0 },
  { id: 'steal', say: 'Go on. Eat their fries', live: true, until: (s) => s.done.has('student') },
  { id: 'student', say: 'That one is a student. Hands off', point: 'target', live: true, until: (s) => s.done.has('purse') },
  { id: 'guard', say: 'Tap the beagle, then a gold ring', point: 'guard', until: (s) => s.sides[0].guards.length > 0 },
  { id: 'bury', say: 'Bury acorns and more keep coming', point: 'bury', until: (s) => s.sides[0].stash > 0 },
];

export const LESSON: Lesson<Drilled> = { game: 'squirrels', version: 2, steps };

/** How the shared test plays it (apps/web/src/platform/first-play.test.ts). */
export const DRILL = {
  start: startDrill,
  step: stepDrill,
  answer: (state: Drilled, step: Step<Drilled>): void => {
    const at = state.at;
    if (step.id === 'tap') {
      const q = state.squirrels.find((e) => e.field === 0 && !e.out && e.bornAt <= at);
      if (q) sq.apply(state, { t: 'tap', seat: 0, at, id: q.id });
    } else if (step.id === 'send') sq.apply(state, { t: 'play', seat: 0, at, card: 'sprinter', pad: null });
    else if (step.id === 'guard') sq.apply(state, { t: 'play', seat: 0, at, card: 'beagle', pad: 1 });
    else if (step.id === 'bury') sq.apply(state, { t: 'bury', seat: 0, at });
  },
  over: (state: Drilled): boolean => state.outcome !== null,
};

/**
 * Only the moves the lesson has come to. Another card would spend the acorns the next step asks for, with the
 * clock held and no more coming. The coach's own key leaves the lesson, and a taunt has nobody to hear it.
 */
function allowed(state: Drilled, cmd: sq.Cmd): boolean {
  const me = state.sides[0];
  if (cmd.t === 'tap') return true;
  if (cmd.t === 'bury') return me.guards.length > 0;
  return cmd.t === 'play' && cmd.card === (me.sends === 0 ? 'sprinter' : 'beagle') && (cmd.card === 'sprinter' || state.done.has('purse'));
}

/** The round as the page plays it: the same surface as a live match (`Duel`), with the clock held while the coach waits. */
export class Drill {
  readonly phase = 'playing';
  readonly queued = null;
  readonly state = startDrill();
  readonly match = {
    id: 'first-play',
    seat: 0 as duel.Seat,
    seed: SEED,
    loadouts: [HAND, sq.DEFAULT_DECK] as readonly [sq.Deck, sq.Deck],
    sides: [
      { card: null, computer: false, rating: duel.START_RATING, tier: duel.tierOf(duel.START_RATING).id, casual: true },
      { card: null, computer: true, rating: duel.START_RATING, tier: duel.tierOf(duel.START_RATING).id, casual: true },
    ] as readonly [duel.DuelSide, duel.DuelSide],
    wins: duel.NO_WINS,
    startsAt: 0,
    practice: true,
  };
  private last: number | null = null;

  /** `holding`: whether the coach is waiting for the player. */
  constructor(
    private readonly holding: () => boolean,
    private readonly now: () => number = () => performance.now(),
  ) {}

  at(): number {
    return this.state.at;
  }

  frame(): Drilled {
    const now = this.now();
    // A page that was away comes back to where the lesson was, not to half a minute of it gone by.
    const ms = Math.min(250, now - (this.last ?? now));
    this.last = now;
    if (!this.holding()) stepDrill(this.state, ms);
    return this.state;
  }

  act(raw: unknown): boolean {
    const cmd = sq.RULES.command(raw, 0, this.state.at);
    return cmd !== null && allowed(this.state, cmd) && sq.apply(this.state, cmd);
  }
}
