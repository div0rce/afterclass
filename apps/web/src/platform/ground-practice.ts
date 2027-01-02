// apps/web — the first day of Common Ground, played for practice (docs/GROUND.md §8a). The rules are the
// game's own, run on this page: nothing is sent and nothing counts. What the dice would decide is written
// down instead, so the day teaches the same thing every time, and the light stops going before it is gone.
// No page and no canvas in here: a test plays it through.
import { ground as g } from '@quad/core';

/** You have the second seat, whose partner opens by asking for wood. */
const ME = 1 as const;
const THEM = 0 as const;
/** How dark a practice evening gets, and no darker: nobody can lose what they carry while they find their feet. */
export const DUSK = 0.6;
const CLEARING: g.ClearingSpec = { seed: 12, par: 6, woodIn100: 60 };
const no = (): number => 0;

export interface Practice {
  camp: g.Camp;
  /** The evening, until the first thing is put down by the fire. */
  evening: { readonly clearing: g.Clearing; readonly run: g.Run; from: { x: number; y: number }; heading: number; readonly turns: [number, number][]; ms: number } | null;
  /** The night has passed. */
  slept: boolean;
  /** Where on the page the thing being walked to is drawn, once it has been. */
  mark: { readonly x: number; readonly y: number } | null;
}

const ok = (r: g.Result): g.Camp => {
  if (!r.ok) throw new Error(`practice: ${r.why}`);
  return r.camp;
};
const turned = (camp: g.Camp, seat: g.SeatNo, turn: Partial<g.Turn>): g.Camp => {
  const [a, b] = camp.seats.map((s, i) => (i === seat ? { ...s, turn: { ...s.turn, ...turn } } : s)) as [g.Seat, g.Seat];
  return { ...camp, seats: [a, b] };
};

export function startPractice(): Practice {
  const met = g.meet([g.NEW_PACK, g.NEW_PACK], no, 0);
  const camp = ok(g.setOut(turned(met, ME, { places: [CLEARING] }), ME, 0, 0));
  const run = g.begin();
  return { camp, evening: { clearing: g.layOut(CLEARING), run, from: { x: run.x, y: run.y }, heading: g.STILL, turns: [], ms: 0 }, slept: false, mark: null };
}

/** Which step of the day it is. */
export const stepNow = (p: Practice): g.Step => g.stepOf(p.camp.seats[ME].turn);
export const lightGone = (run: g.Run): number => Math.min(DUSK, run.tick / g.DARK_TICKS);
/** How far between the last tick and the next this moment is. */
export const partOf = (p: Practice): number => (p.evening ? Math.min(1, p.evening.ms / g.TICK_MS) : 1);

/** Time passing. Only an evening has any: every other step waits for the player. */
export function passTime(p: Practice, ms: number): void {
  const e = p.evening;
  if (!e) return;
  for (e.ms += ms; e.ms >= g.TICK_MS && p.evening; e.ms -= g.TICK_MS) {
    e.run.heading = e.heading;
    e.from = { x: e.run.x, y: e.run.y };
    g.step(e.clearing, e.run);
    if (e.run.safe.wood + e.run.safe.food > 0) comeBack(p);
  }
}
/** The first load put down ends the evening: what was picked up is in the store. */
function comeBack(p: Practice): void {
  const { safe } = p.evening!.run;
  const s = p.camp.seats[ME];
  const [a] = p.camp.seats;
  p.camp = { ...p.camp, seats: [a, { ...s, wood: s.wood + safe.wood, food: s.food + safe.food, turn: { ...s.turn, haul: { ...safe, back: true } } }] };
  p.evening = null;
}

export function steerTo(p: Practice, heading: number): void {
  if (p.evening) p.evening.heading = heading;
}

/** One of the day's own moves. A move at the wrong time does nothing. */
export function move(p: Practice, what: string, input: Readonly<Record<string, unknown>>): void {
  const before = p.camp;
  const r = what === 'answer' ? g.say(before, ME, input['answer'], no, 0) : what === 'choose' ? g.choose(before, ME, input['pick'], 0) : what === 'ask' ? g.askFor(before, ME, input['ask'], 0) : null;
  if (!r?.ok) return;
  p.camp = r.camp;
  // What was asked for can be sent: in practice the choice is about the word, not about the luck.
  if (what === 'answer') p.camp = turned(p.camp, ME, { options: [{ do: 'send', ...(p.camp.seats[THEM].ask as g.Goods) }, { do: 'rest' }], had: true });
  if (what === 'ask') sleep(p);
}

/** The computer's turn, and the night. It keeps its word, so the first morning shows what a kept one looks like. */
function sleep(p: Practice): void {
  const asked = p.camp.seats[ME].ask as g.Goods;
  const camp = turned(p.camp, THEM, { haul: { wood: 2, food: 2, back: true }, answer: 'okay', options: [{ do: 'send', ...asked }, { do: 'rest' }], had: true });
  const theirs = ok(g.askFor(ok(g.choose(camp, THEM, 0, 0)), THEM, { good: 'wood', n: 2 }, 0));
  p.camp = { ...g.nightfall(theirs, no, 0).camp, sky: 'clear' };
  p.slept = true;
}

const COMPUTER: g.Partner = { card: null, computer: true };
/** The day as the page is sent a real one. */
export function practiceView(p: Practice): g.View {
  return { open: true, now: 0, best: 0, at: 'camp', looking: null, me: g.meOf(p.camp.seats[ME], p.camp), camp: g.campView(p.camp, ME, 'practice', COMPUTER, 0), over: null };
}
/** The nearest wood still lying there, for whoever points at it: wood is what the partner is about to ask for. */
export function nearestPile(p: Practice): { readonly x: number; readonly y: number } | null {
  const e = p.evening;
  if (!e) return null;
  const away = (at: { readonly x: number; readonly y: number }): number => (at.x - e.run.x) ** 2 + (at.y - e.run.y) ** 2;
  return e.clearing.piles.filter((pile, i) => pile.good === 'wood' && !e.run.taken.includes(i)).sort((a, b) => away(a) - away(b))[0] ?? null;
}
