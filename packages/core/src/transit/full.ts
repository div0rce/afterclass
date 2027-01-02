// @quad/core — transit: how full a bus is when nobody counts (docs/BUSES.md §6). Whenever the feed does say, the phones
// sharing from that bus are held against it, which teaches what share of riders is seen on that line at that hour. Without
// a count, the phones are turned back into riders. It is rough, so it is said only once the two have agreed often enough.
import { keysOf, learn, usual, type Paces, type Slot, type Stat } from './pace.js';

/** Riders on a bus with no room left. */
const SEATS = 60;
/** Times a line has to have been checked against the feed, and phones on board, before an estimate is said out loud. */
export const CHECKED = 40;
export const PHONES = 3;

export type Room = 'room' | 'filling' | 'packed';
export const roomOf = (full: number): Room => (full < 0.5 ? 'room' : full < 0.8 ? 'filling' : 'packed');

const key = (line: string): string => `seen:${line}`;

/** The averages to feed when the feed says a bus is this full and this many of its riders share. */
export function teach(paces: Paces, line: string, slot: Slot, full: number, phones: number): ReadonlyMap<string, Stat> {
  const riders = full * SEATS;
  // A nearly empty bus says nothing about shares.
  if (riders < 6) return new Map();
  return new Map(keysOf(key(line), slot).slice(1).map((k) => [k, learn(paces.get(k), phones / riders)]));
}

/** How full the phones on board say it is, or null while that would be a guess. */
export function estimate(paces: Paces, line: string, slot: Slot, phones: number): Room | null {
  const all = paces.get(key(line));
  if (!all || all.n < CHECKED || phones < PHONES) return null;
  const share = usual(new Map([...keysOf(key(line), slot).slice(1)].flatMap((k) => (paces.has(k) ? [[k, paces.get(k)!] as const] : []))), key(line), slot).mean;
  if (share <= 0.02) return null;
  const mid = phones / share / SEATS;
  const off = mid / Math.sqrt(phones);
  // Said only when being off by its usual error would not change the word.
  const words = new Set([mid - off, mid, mid + off].map((x) => roomOf(Math.max(0, Math.min(1, x)))));
  return words.size === 1 ? roomOf(Math.min(1, mid)) : null;
}
