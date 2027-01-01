// apps/web — what a run looks like at a moment (docs/HOUSE.md). Pure: the page draws what these say. The
// server settles a spot and sends the next one in the same answer, so the page shows how the last one went
// for a beat before it moves on, and never shows more than it was sent.
import { house as rules } from '@quad/core';

/** How long the page stays on a settled spot. */
export const SHOW_MS = 1500;
/** A live run against a member is asked about this often; the door, this often. */
export const LIVE_MS = 700;
export const DOOR_POLL_MS = 2000;

type View = Pick<rules.WalkerView, 'phase' | 'spot' | 'open' | 'items' | 'trail' | 'score' | 'result' | 'hint' | 'left'>;

export interface Scene {
  /** The spot drawn. */
  readonly spot: number;
  /** How it went, while that is being shown. */
  readonly settled: rules.Settled | null;
  /** The run is over and its last spot has been shown. */
  readonly over: boolean;
}

/** What to draw once `shown` spots have had their moment. */
export function sceneOf(run: View, shown: number): Scene {
  const next = run.trail[shown];
  if (next) return { spot: shown, settled: next, over: run.result !== null && shown === run.trail.length - 1 };
  // Stood too long: there is no answer to show, only the end.
  return { spot: run.spot, settled: run.result === null ? null : (run.trail[run.spot] ?? null), over: run.result !== null };
}

/** How a settled spot reads, to the visitor and to the door. */
export function settledLine(spot: number, s: rules.Settled, side: 'visitor' | 'door'): string {
  const caught = s.pick === s.guard && !s.saved;
  if (caught) return side === 'visitor' ? 'They had that one.' : 'Got them.';
  if (s.saved === 'friend') return side === 'visitor' ? 'Your friend vouched for you.' : 'A friend vouched for them.';
  if (s.saved) return `Waved the ${s.saved} through.`;
  if (spot === rules.SPOTS.length - 1) return side === 'visitor' ? "You're in." : 'They got in.';
  return side === 'visitor' ? 'Past them.' : 'They got past.';
}

/** The one line beside the ways, for the visitor. */
export function visitorLine(run: View): string {
  if (run.phase === 'door') return 'Knocking.';
  if (run.phase === 'post') return 'They are picking a way to watch.';
  if (run.phase === 'move') return 'Hold on. They heard something.';
  if (run.spot === 0) return 'Pick a way they aren’t watching. Eyes are right 2 times in 3.';
  const pass = rules.SPOTS[run.spot]?.pass;
  if (pass && run.items.includes(pass)) return PASS[pass];
  return run.items.some((i) => i !== 'friend') && run.open.length < 3 ? 'No climbing with your hands full.' : 'Pick a way they aren’t watching.';
}
const PASS: Readonly<Record<rules.Item, string>> = {
  speaker: 'Nobody stops the speaker. Once.',
  pizza: 'Nobody stops the pizza. Once.',
  friend: 'Your friend will vouch for you. Once.',
};

/** And for whoever has the door. */
export function doorLine(run: Pick<rules.HouseView, 'phase' | 'canMove'>): string {
  if (run.phase === 'post') return 'Pick a way to watch.';
  if (run.phase === 'move') return 'You heard something. Move once, or stay.';
  return run.canMove ? 'They’re picking.' : 'They’re picking. You can’t move again.';
}

export const triesLine = (tries: number): string => (tries === 1 ? '1 try' : `${tries.toLocaleString('en-US')} tries`);
/** The sign on a house: what it did to everybody this week. */
export const keptLine = (kept: number): string => (kept === 0 ? 'Nobody kept out yet this week' : `Kept out ${kept.toLocaleString('en-US')} this week`);
