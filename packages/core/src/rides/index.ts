// @quad/core — ride share (docs/RIDES.md, ADR-0069). Pure: the shapes the API sends and the rules both
// sides check. Two kinds of ride: students who split an Uber, and a student already driving there who
// shares gas. Afterclass arranges the meetup. It sells no ride, takes no money and pays nobody for driving.
import type { PlayerCard } from '../platform/index.js';
import { localDay } from '../platform/streaks.js';

export type RideKind = 'uber' | 'drive';
export const isRideKind = (raw: unknown): raw is RideKind => raw === 'uber' || raw === 'drive';
/** Who a driver lets ask: their friends and crew, or the whole campus. */
export type OpenTo = 'friends' | 'campus';
export const isOpenTo = (raw: unknown): raw is OpenTo => raw === 'friends' || raw === 'campus';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** People in one ride, the one who posted it included. An Uber seats four; a car, its driver and four more. */
export const PEOPLE = { uber: { min: 2, max: 4 }, drive: { min: 2, max: 5 } } as const;
/** How far ahead a ride goes up: enough notice for somebody to see it, and a whole break in advance. */
export const NOTICE_MS = 30 * MINUTE;
export const AHEAD_DAYS = 90;
/** Two rides nearer than this can't both be one person's. */
export const APART_MS = 2 * HOUR;
/** Rides a player may put up that leave on one campus day. For a driver, a third would look like a job. */
export const A_DAY = { uber: 3, drive: 2 } as const;
/** A student doesn't drive from 11 PM until 5 AM. */
export const DRIVING = { from: 5, until: 23 } as const;
/** "I'm here" works from this long before a ride leaves, and the ride stays up this long after. */
export const HERE_FROM_MS = 30 * MINUTE;
export const ON_FOR_MS = HOUR;
/** Past the time by this much, whoever is there can go without the rest. */
export const WAIT_MS = 5 * MINUTE;
export const LATE_MINUTES = [5, 10] as const;
/** This near to leaving with nobody else in it, the page says to take the train. */
export const ALONE_MS = 2 * HOUR;
/** Missing this many rides others turned up for, within this many days, stops a player posting or joining. */
export const MISSED = { rides: 2, days: 30 } as const;
/** A driver says yes to the list again this often, and whenever its wording changes. */
export const CONFIRM_DAYS = 120;
/** The car and its plate are deleted this long after the ride, and the ride itself after the second. */
export const KEEP_CAR_DAYS = 30;
export const KEEP_RIDE_DAYS = 180;

/** What a mile costs in gas and wear, in cents: the IRS's own figure for 2027, less what it allows for the car itself. */
export const CENTS_A_MILE = 22.5;

/** One person's share of the gas: split with the driver, and rounded down, so the driver never comes out ahead. */
export const gasShare = (miles: number, people: number): number => Math.floor((miles * CENTS_A_MILE) / Math.max(2, people));

/**
 * What a driver says yes to, one tap each, before posting a first ride. `WORDS` goes up when any of these
 * or `WARNING` changes: what was said yes to is kept by its number, so a yes never covers new wording.
 */
export const WORDS = 1;
export const CONFIRM = [
  { id: 'license', text: 'I have a valid license, and my car is registered and insured.' },
  { id: 'policy', text: 'My policy is New Jersey’s Standard one or better, not Basic.' },
  { id: 'insurer', text: 'I asked my insurer. It allows sharing gas with riders I meet in an app.' },
  { id: 'going', text: 'I’m going there anyway, and I’ll take only the gas money the app shows.' },
] as const;
export const WARNING = 'A student is driving, not Afterclass. We don’t check their driving, car or insurance. Their insurance may not cover you. You’re choosing to ride with them.';
/** All four, each by name: one box ticked for everything is not a yes to each. */
export const confirmsAll = (raw: unknown): boolean => Array.isArray(raw) && CONFIRM.every((c) => raw.includes(c.id));

export const CAR_COLORS = ['black', 'white', 'silver', 'gray', 'red', 'blue', 'green', 'yellow', 'orange', 'brown'] as const;
export type CarColor = (typeof CAR_COLORS)[number];
export interface Car {
  readonly color: CarColor;
  /** "Honda Civic". */
  readonly model: string;
  readonly plate: string;
}
/** The car as it was typed, or null when it isn't one a rider could find at the curb. */
export function readCar(raw: unknown): Car | null {
  const { color, model, plate } = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const name = typeof model === 'string' ? model.replace(/\s+/g, ' ').trim() : '';
  const tag = typeof plate === 'string' ? plate.replace(/[\s-]/g, '').toUpperCase() : '';
  if (!(CAR_COLORS as readonly unknown[]).includes(color) || !/^[A-Za-z0-9][A-Za-z0-9 .-]{1,29}$/.test(name) || !/^[A-Z0-9]{2,8}$/.test(tag)) return null;
  return { color: color as CarColor, model: name, plate: tag };
}

/** The hour it is on a campus's clock. */
const hourAt = (at: Date, zone: string): number => Number(new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', hourCycle: 'h23' }).format(at));

/** Why a ride can't leave then, in the words the page shows. Null when it can. */
export function whyNot(kind: RideKind, leavesAt: Date, now: Date, zone: string): string | null {
  const wait = leavesAt.getTime() - now.getTime();
  if (wait < NOTICE_MS) return 'Pick a time at least 30 minutes from now.';
  if (wait > AHEAD_DAYS * DAY) return `Rides go up ${AHEAD_DAYS} days ahead at most.`;
  const hour = hourAt(leavesAt, zone);
  if (kind === 'drive' && (hour < DRIVING.from || hour >= DRIVING.until)) return 'Student driving is off from 11 PM to 5 AM.';
  return null;
}

/** The two instants a player can be in no other ride between. */
export const clash = (leavesAt: Date): readonly [Date, Date] => [new Date(leavesAt.getTime() - APART_MS), new Date(leavesAt.getTime() + APART_MS)];

export const hereOpen = (leavesAt: Date, now: Date): boolean => now.getTime() >= leavesAt.getTime() - HERE_FROM_MS && now.getTime() < leavesAt.getTime() + ON_FOR_MS;

/** Whether the group can go: everybody is here, or the time has passed and two of them are. */
export function canGo(seats: ReadonlyArray<{ readonly here: boolean }>, leavesAt: Date, now: Date): boolean {
  const here = seats.filter((s) => s.here).length;
  return here >= 2 && (here === seats.length || now.getTime() >= leavesAt.getTime() + WAIT_MS);
}

/** Close to leaving and still nobody else: say so while there is time for the train. */
export const stillAlone = (people: number, leavesAt: Date, now: Date): boolean => people < 2 && leavesAt.getTime() - now.getTime() <= ALONE_MS;

/** The big number a group matches on. Two digits, and never one another live ride at that spot has. */
export function pickNumber(taken: ReadonlySet<number>, roll: () => number): number {
  const free = Array.from({ length: 90 }, (_, i) => i + 10).filter((n) => !taken.has(n));
  const from = free.length > 0 ? free : Array.from({ length: 90 }, (_, i) => i + 10);
  return from[Math.floor(roll() * from.length)] as number;
}

/** Rides by the campus day they leave on, each day's soonest first. */
export function byDay<T extends { readonly leavesAt: string }>(rides: readonly T[], zone: string): Array<{ readonly day: string; readonly rides: readonly T[] }> {
  const days = new Map<string, T[]>();
  for (const ride of [...rides].sort((a, b) => (a.leavesAt < b.leavesAt ? -1 : a.leavesAt > b.leavesAt ? 1 : 0))) {
    const day = localDay(new Date(ride.leavesAt), zone);
    days.set(day, [...(days.get(day) ?? []), ride]);
  }
  return [...days].map(([day, list]) => ({ day, rides: list }));
}

// ---- What the API sends ------------------------------------------------------------------------------

export interface Rider {
  readonly card: PlayerCard;
  /** Rides they turned up for. */
  readonly rides: number;
  readonly here: boolean;
  /** Minutes late they said they'd be. */
  readonly late: number | null;
  /** The one who posted it: the driver, or whoever books the Uber. */
  readonly host: boolean;
}

export interface Ride {
  readonly id: string;
  readonly kind: RideKind;
  readonly place: string;
  readonly spot: string;
  readonly leavesAt: string;
  readonly people: readonly Rider[];
  /** Seats nobody has. */
  readonly left: number;
  /** One rider's gas, in cents, at the number of people there would be with the reader in it. Null for an Uber: its app shows the price. */
  readonly gas: number | null;
  readonly openTo: OpenTo;
}

/** A ride the reader is in, or asked for. */
export interface MyRide extends Ride {
  readonly mine: 'in' | 'asked';
  readonly host: boolean;
  /** The number on everybody's phone, and the car. Only for people who are in it. */
  readonly number: number | null;
  readonly car: Car | null;
  /** People waiting for the driver's yes. Only for the driver. */
  readonly asks: readonly Rider[];
  readonly hereOpen: boolean;
  readonly canGo: boolean;
  readonly alone: boolean;
}

/** What still stands between the reader and a ride. */
export type Missing = 'phone' | 'age' | 'minor' | 'paused' | 'missed';

export interface RidesResponse {
  readonly zone: string;
  /** Where rides go, with how many the reader could get into right now. */
  readonly places: ReadonlyArray<{ readonly id: string; readonly name: string; readonly short: string; readonly rides: number }>;
  readonly spots: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly mine: readonly MyRide[];
  /** Rides with a seat left. Empty until nothing is missing: where people are going is not for a stranger to read. */
  readonly open: readonly Ride[];
  readonly missing: Missing | null;
  /** Student drivers. Null while they are switched off. */
  readonly driver: { readonly confirmed: boolean; readonly until: string | null } | null;
}
