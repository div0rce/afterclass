// @quad/core — the line in Last Bus (docs/LAST_BUS.md §2): its stops, who waits at each, what each one
// does that the others don't, and the upgrades a player earns (§3). Data only; `index.ts` plays it.
import { TPS } from '../runs/index.js';

export type Kind = 'student' | 'prof' | 'coffee' | 'crutches' | 'athlete' | 'mascot' | 'rider';

/**
 * rain: bodies slide, and the ground has puddles. rolls: the bus pulls up again halfway through.
 * riders: scooters cross the stop. far: the doors are at one end and the player at the other.
 * game: the crowd is in the campus's color.
 */
export type Quirk = 'rain' | 'rolls' | 'riders' | 'far' | 'game';

export interface Stop {
  readonly name: string;
  /** What is different here, in a few words. Said as the bus pulls in. */
  readonly says: string;
  readonly crowd: number;
  /** How many of the crowd are not students. */
  readonly some: Partial<Readonly<Record<Kind, number>>>;
  readonly quirks: readonly Quirk[];
  /** Seconds from the bus pulling in until the doors start to close, and until they are shut. */
  readonly closes: number;
  readonly shuts: number;
}

const stop = (name: string, says: string, crowd: number, some: Stop['some'], quirks: readonly Quirk[], closes: number, shuts = closes + 4): Stop => ({ name, says, crowd, some, quirks, closes, shuts });

/** First to last. Each asks for a bit more than the one before. */
export const LINE: readonly Stop[] = [
  stop('Library', 'Get on the bus', 11, { prof: 1 }, [], 12),
  stop('Dining hall', 'Mind the coffee', 14, { coffee: 4, crutches: 1 }, [], 10.5),
  stop('Gym', 'Athletes shove back', 15, { athlete: 3, prof: 1 }, [], 10),
  stop('Parking lot', 'Rain. People slide', 17, { coffee: 1, crutches: 1, prof: 1 }, ['rain'], 9.5),
  stop('Bike path', 'Watch for scooters', 17, { athlete: 2, prof: 1 }, ['riders'], 9.5),
  stop('Lecture hall', 'Class just let out', 25, { prof: 3, coffee: 2, athlete: 1 }, [], 9.5),
  stop('Hill', "It won't stay put", 20, { athlete: 3, crutches: 1, coffee: 2 }, ['rolls'], 9),
  stop('Stadium', 'Game day', 23, { mascot: 1, athlete: 4 }, ['game'], 9),
  stop('Station', 'Wrong end of the platform', 23, { prof: 2, athlete: 3, coffee: 2 }, ['far'], 8.5),
  stop('Dorms', 'Rain and scooters', 24, { athlete: 3, coffee: 2, crutches: 1 }, ['rain', 'riders'], 8),
  stop('Finals', 'Nobody has slept', 27, { prof: 3, coffee: 6, athlete: 3 }, ['rolls'], 7.5),
  stop('Last stop', 'Everybody is here', 29, { mascot: 2, athlete: 5, prof: 2, coffee: 2 }, ['game', 'rain', 'rolls'], 7),
];

/** A plain run is this many stops, one from each of these parts of the line, chosen by its seed. */
export const PLAIN: ReadonlyArray<readonly number[]> = [[0, 1], [1, 2, 3], [3, 4, 5], [5, 6, 7], [7, 8, 9]];
export const BUSES = PLAIN.length;

export type Gear = 'arms' | 'bag' | 'shoes' | 'nerve';
/** Each upgrade and the price of its five levels, in coins. */
export const SHOP: ReadonlyArray<{ readonly id: Gear; readonly costs: readonly number[] }> = [
  { id: 'arms', costs: [25, 70, 160, 300, 480] },
  { id: 'bag', costs: [30, 80, 180, 330, 520] },
  { id: 'shoes', costs: [35, 100, 220, 400, 640] },
  { id: 'nerve', costs: [35, 90, 200, 360, 560] },
];

/** What each upgrade is called and does, in the fewest words. */
export const GEAR_WORDS: Readonly<Record<Gear, { readonly name: string; readonly does: string }>> = {
  arms: { name: 'Arms', does: 'Shove harder' },
  bag: { name: 'Bag', does: 'Hit more people' },
  shoes: { name: 'Shoes', does: 'Walk faster' },
  nerve: { name: 'Nerve', does: 'Lose it sooner' },
};

export const closesAt = (at: Stop): number => Math.round(at.closes * TPS);
export const shutsAt = (at: Stop): number => Math.round(at.shuts * TPS);
