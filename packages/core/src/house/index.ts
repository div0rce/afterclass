// @quad/core — Not on the List (docs/HOUSE.md, ADR-0056): one visitor, one house, five spots between the
// street and the basement. At each spot the house watches one of three ways by and the visitor takes one.
// Watched the right one: caught. This file is the whole game: pure, seeded, and the same every time.
//
// What each side may know is decided here and nowhere else. `walkerView` never holds where the house is
// watching, and `houseView` never holds the way the visitor took, until the spot is settled. The seed is
// in neither.
import { fnv1a } from '../platform/pulse.js';
import { seeded } from '../platform/offers.js';

/** What a visitor may carry through the front of the run, and the friend they may claim. */
export type Item = 'pizza' | 'speaker' | 'friend';

export interface Choice {
  readonly id: string;
  readonly label: string;
  /** Taking this way and getting by leaves the visitor holding this. */
  readonly gives?: Item;
  /** Nobody does this with their hands full. */
  readonly climb?: true;
}

export interface Spot {
  readonly id: 'street' | 'yard' | 'way' | 'stairs' | 'basement';
  /** "Caught on the stairs." */
  readonly at: string;
  readonly choices: readonly [Choice, Choice, Choice];
  /** What talks a visitor past the house here, once. */
  readonly pass?: Item;
}

export const SPOTS: readonly Spot[] = [
  { id: 'street', at: 'on the street', choices: [{ id: 'walk', label: 'Just walk up' }, { id: 'pizza', label: 'Carry a pizza', gives: 'pizza' }, { id: 'speaker', label: 'Carry a speaker', gives: 'speaker' }] },
  { id: 'yard', at: 'in the yard', choices: [{ id: 'gate', label: 'Side gate' }, { id: 'fence', label: 'Over the fence', climb: true }, { id: 'hedge', label: 'Through the hedge' }] },
  { id: 'way', at: 'at the door', pass: 'speaker', choices: [{ id: 'front', label: 'Front door' }, { id: 'kitchen', label: 'Kitchen door' }, { id: 'friend', label: '“I’m with him”', gives: 'friend' }] },
  { id: 'stairs', at: 'on the stairs', pass: 'pizza', choices: [{ id: 'middle', label: 'Down the middle' }, { id: 'rail', label: 'Hug the rail' }, { id: 'back', label: 'Back stairs' }] },
  { id: 'basement', at: 'in the basement', pass: 'friend', choices: [{ id: 'crowd', label: 'Into the crowd' }, { id: 'wall', label: 'Along the wall' }, { id: 'booth', label: 'Behind the booth' }] },
];

export interface MadeUpHouse {
  readonly id: string;
  readonly name: string;
  /** How likely its doorman is to change his mind at a spot, when what he heard says he should. */
  readonly nerve: number;
}
/** Houses that are nobody's. A real one plays only once its own officers switched it on. */
export const HOUSES: readonly MadeUpHouse[] = [
  { id: 'kappa-lambda-something', name: 'Kappa Lambda Something', nerve: 0.25 },
  { id: 'theta-nu-couch', name: 'Theta Nu Couch', nerve: 0.5 },
  { id: 'lambda-ramen-pi', name: 'Lambda Ramen Pi', nerve: 0.8 },
];
export const madeUp = (id: string): MadeUpHouse | undefined => HOUSES.find((h) => h.id === id);

export const SPOT_POINTS = 100;
export const IN_POINTS = 500;
export const MAX_SCORE = SPOTS.length * SPOT_POINTS + IN_POINTS;
/** A hint is true this often. */
export const HINT_TRUE = 2 / 3;

/** How long members with the page open have to take the door before the Computer does. */
export const DOOR_MS = 6000;
export const POST_MS = 4000;
export const PICK_MS = 10_000;
export const MOVE_MS = 4000;
/** A tap made in time may land this late. Pages are told the time without it. */
export const GRACE_MS = 600;

export type Phase = 'door' | 'post' | 'pick' | 'move' | 'over';
export type Guard = 'computer' | 'member';

/** One spot, settled: both sides may see all of it. */
export interface Settled {
  readonly pick: number;
  readonly guard: number;
  /** The house changed its mind here. */
  readonly moved: boolean;
  /** Watched, and talked past. */
  readonly saved?: Item;
}

export interface Run {
  readonly seed: number;
  readonly nerve: number;
  /** Null while nobody has the door yet. */
  readonly guard: Guard | null;
  readonly phase: Phase;
  /** When the phase ends by itself, in ms. Null once the run is over. */
  readonly by: number | null;
  readonly spot: number;
  readonly post: number | null;
  readonly pick: number | null;
  /** The house has used its one change of mind. */
  readonly spent: boolean;
  readonly items: readonly Item[];
  readonly trail: readonly Settled[];
  /** `slow`: the visitor stood there too long. */
  readonly result: 'in' | 'caught' | 'slow' | null;
}

const roll = (run: Pick<Run, 'seed' | 'spot'>, what: string): number => seeded(fnv1a(`${run.seed}:${run.spot}:${what}`))();
const handsFull = (items: readonly Item[]): boolean => items.includes('pizza') || items.includes('speaker');
const spotOf = (run: Pick<Run, 'spot'>): Spot => SPOTS[run.spot] as Spot;

/** The ways the visitor can take at the spot they are at. */
export function openChoices(run: Pick<Run, 'spot' | 'items'>): number[] {
  return [0, 1, 2].filter((i) => !(spotOf(run).choices[i]?.climb && handsFull(run.items)));
}
export const isChoice = (raw: unknown): raw is 0 | 1 | 2 => raw === 0 || raw === 1 || raw === 2;

const oneOf = (list: readonly number[], r: number): number => list[Math.min(list.length - 1, Math.floor(r * list.length))] as number;

/** What one side hears about the other: true two times out of three, otherwise another way that is open. */
function hint(run: Run, who: 'walker' | 'house', truth: number): number {
  if (roll(run, `${who}:true`) < HINT_TRUE) return truth;
  return oneOf(openChoices(run).filter((i) => i !== truth), roll(run, `${who}:other`));
}

/** `member`: someone of the house may have the door first. */
export function start(input: { readonly seed: number; readonly nerve: number; readonly member: boolean; readonly now: number }): Run {
  const run: Run = { seed: input.seed, nerve: input.nerve, guard: null, phase: 'door', by: input.now + DOOR_MS, spot: 0, post: null, pick: null, spent: false, items: [], trail: [], result: null };
  return input.member ? run : arrive({ ...run, guard: 'computer' }, input.now);
}

/** The visitor comes to a spot: the Computer is already watching, a member gets a moment to choose. */
function arrive(run: Run, now: number): Run {
  if (run.guard === 'member') return { ...run, phase: 'post', by: now + POST_MS + GRACE_MS, post: null, pick: null };
  return watching(run, oneOf(openChoices(run), roll(run, 'post')), now);
}
const watching = (run: Run, post: number, now: number): Run => ({ ...run, phase: 'pick', post, pick: null, by: now + PICK_MS + GRACE_MS });

/** A member takes the door. Null when it is taken, or the Computer has it. */
export const take = (run: Run, now: number): Run | null => (run.phase === 'door' ? arrive({ ...run, guard: 'member' }, now) : null);

/** A member says which way to watch. */
export const post = (run: Run, choice: number, now: number): Run | null => (run.phase === 'post' && isChoice(choice) ? watching(run, choice, now) : null);

/** The visitor takes a way. */
export function pick(run: Run, choice: number, now: number): Run | null {
  if (run.phase !== 'pick' || !openChoices(run).includes(choice)) return null;
  const next: Run = { ...run, pick: choice };
  if (run.spent) return settle(next, run.post as number, now);
  if (run.guard === 'member') return { ...next, phase: 'move', by: now + MOVE_MS + GRACE_MS };
  return settle(next, computerMoves(next) ?? (run.post as number), now);
}

/** A member moves to another way, or stays (null). */
export function move(run: Run, choice: number | null, now: number): Run | null {
  if (run.phase !== 'move' || (choice !== null && !isChoice(choice))) return null;
  return settle(run, choice ?? (run.post as number), now);
}

/** The Computer plays by the same hint a member gets, and never reads the pick. */
function computerMoves(run: Run): number | null {
  const heard = hint(run, 'house', run.pick as number);
  const pass = spotOf(run).pass;
  if (heard === run.post || (pass && run.items.includes(pass))) return null;
  return roll(run, 'nerve') < run.nerve ? heard : null;
}

function settle(run: Run, guard: number, now: number): Run {
  const spot = spotOf(run);
  const took = run.pick as number;
  const moved = guard !== run.post;
  const watched = guard === took;
  const saved = watched && spot.pass && run.items.includes(spot.pass) ? spot.pass : undefined;
  const trail = [...run.trail, { pick: took, guard, moved, ...(saved ? { saved } : {}) }];
  const gives = spot.choices[took]?.gives;
  const items = watched && !saved ? run.items : [...run.items.filter((i) => i !== saved), ...(gives ? [gives] : [])];
  const done = { ...run, trail, items, spent: run.spent || moved, post: null, pick: null };
  if (watched && !saved) return { ...done, phase: 'over', by: null, result: 'caught' };
  if (run.spot === SPOTS.length - 1) return { ...done, phase: 'over', by: null, result: 'in' };
  return arrive({ ...done, spot: run.spot + 1 }, now);
}

/** Everything that happened by itself up to `now`. The Computer has the door for good once a member lets a spot go by. */
export function advance(run: Run, now: number): Run {
  let at = run;
  while (at.by !== null && now >= at.by) {
    const then = at.by;
    if (at.phase === 'door' || at.phase === 'post') at = arrive({ ...at, guard: 'computer' }, then);
    else if (at.phase === 'move') at = settle(at, at.post as number, then);
    else at = { ...at, phase: 'over', by: null, result: 'slow', post: null, pick: null };
  }
  return at;
}

export const passed = (run: Pick<Run, 'trail' | 'result'>): number => run.trail.length - (run.result === 'caught' ? 1 : 0);
export const scoreOf = (run: Pick<Run, 'trail' | 'result'>): number => passed(run) * SPOT_POINTS + (run.result === 'in' ? IN_POINTS : 0);
/** What the visitor came in with, for the line in the feed: the first thing they picked up. */
export function broughtIn(run: Pick<Run, 'trail'>): Item | null {
  for (const [i, s] of run.trail.entries()) {
    const gives = SPOTS[i]?.choices[s.pick]?.gives;
    if (gives) return gives;
  }
  return null;
}

// ---- What each side is sent ------------------------------------------------------------------------

interface Shared {
  readonly phase: Phase;
  /** How much of the phase is left, in ms. A length and not a time, so a phone whose clock is wrong still draws it right. Absent once over. */
  readonly left?: number;
  readonly spot: number;
  readonly open: readonly number[];
  readonly items: readonly Item[];
  readonly trail: readonly Settled[];
  readonly score: number;
  readonly result: Run['result'];
}
export interface WalkerView extends Shared {
  /** Who has the door. Null until someone does. */
  readonly guard: Guard | null;
  /** The way the house may be watching, while it is the visitor's turn. */
  readonly hint: number | null;
}
export interface HouseView extends Shared {
  /** The way the house is watching. */
  readonly post: number | null;
  /** The way the visitor may have taken, while the house may still move. */
  readonly hint: number | null;
  readonly canMove: boolean;
}

const shared = (run: Run, now: number): Shared => ({
  phase: run.phase, ...(run.by === null ? {} : { left: Math.max(0, run.by - (run.phase === 'door' ? 0 : GRACE_MS) - now) }),
  spot: run.spot, open: openChoices(run), items: run.items, trail: run.trail, score: scoreOf(run), result: run.result,
});
export const walkerView = (run: Run, now: number): WalkerView => ({ ...shared(run, now), guard: run.guard, hint: run.phase === 'pick' ? hint(run, 'walker', run.post as number) : null });
export const houseView = (run: Run, now: number): HouseView => ({ ...shared(run, now), post: run.post, hint: run.phase === 'move' ? hint(run, 'house', run.pick as number) : null, canMove: !run.spent });

// ---- Words -----------------------------------------------------------------------------------------

const WITH: Readonly<Record<Item, string>> = { pizza: 'with a pizza', speaker: 'with a speaker', friend: 'with “him”' };
export const isItem = (raw: unknown): raw is Item => raw === 'pizza' || raw === 'speaker' || raw === 'friend';
/** "Got in with a pizza." */
export const gotIn = (item: Item | null): string => `Got in${item ? ` ${WITH[item]}` : ''}.`;
/** What happened at the end of a run, in one line. */
export function endLine(run: Pick<Run, 'result' | 'trail' | 'spot'>): string {
  if (run.result === 'in') return gotIn(broughtIn(run));
  return `${run.result === 'slow' ? 'Stood too long' : 'Caught'} ${(SPOTS[run.spot] as Spot).at}.`;
}

/** One play of a house, as the API sends it to the visitor. */
export interface ListHouse {
  readonly id: string;
  readonly name: string;
  /** A real crew that switched its door on. */
  readonly real: boolean;
  /** Visitors it kept out this campus week. */
  readonly keptOut: number;
  /** The reader's tries since they last got in, and their best score here. */
  readonly tries: number;
  readonly best: number;
  /** The reader is a member: they can have its door and can't walk it. */
  readonly yours: boolean;
}
export interface ListResponse {
  readonly houses: readonly ListHouse[];
  /** The reader's run that is still going. */
  readonly run: ListRun | null;
}
export interface ListRun extends WalkerView {
  readonly id: string;
  readonly house: { readonly id: string; readonly name: string };
  /** Tries at this house, this one included, since the visitor last got in. */
  readonly tries: number;
  readonly best: number;
}
/** What a member of a real house is shown when someone is at its door, or while they have it. */
export interface DoorResponse {
  /** A visitor nobody has taken yet. Never who. */
  readonly waiting: { readonly id: string; readonly left: number } | null;
  readonly run: (HouseView & { readonly id: string }) | null;
}
