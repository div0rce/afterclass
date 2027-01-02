// apps/web — the counters of the shop (docs/FRONTEND.md §9d-3): one shop with one way in, and every place
// where something is bought, sold or made stands in the same row at the top of it. Each keeps its own
// address. A plain list with no page in it; the iPhone app draws the same row from it.
import type { RoomKey } from './rooms';

export type CounterId = 'shelves' | 'season' | 'market' | 'workshop' | 'plus' | 'yours';

export interface Counter {
  readonly id: CounterId;
  readonly room: RoomKey;
  readonly label: string;
  /** Stands only when the server says it is open. */
  readonly needs?: 'market';
}

/** Left to right: what tickets buy, what money buys, what players sell each other, what they draw, the subscription, and what is already yours. */
export const COUNTERS: readonly Counter[] = [
  { id: 'shelves', room: 'shop', label: 'Tickets' },
  { id: 'season', room: 'store', label: 'Season' },
  { id: 'market', room: 'market', label: 'Resale', needs: 'market' },
  { id: 'workshop', room: 'workshop', label: 'Workshop' },
  { id: 'plus', room: 'plus', label: 'Plus' },
  { id: 'yours', room: 'locker', label: 'Yours' },
];

/** The counters that stand. The one the player is at always does, so a closed one can still say it is closed. */
export const countersOpen = (on: { readonly market: boolean }, here: RoomKey): readonly Counter[] => COUNTERS.filter((c) => !c.needs || on[c.needs] || c.room === here);

/** Whether a room is one of the shop's counters. */
export const isCounter = (room: RoomKey): boolean => COUNTERS.some((c) => c.room === room);
