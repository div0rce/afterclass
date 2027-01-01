// @quad/core — the table a room's phones make together (docs/PARTY.md §6a): who sits next to whom, and
// what happens to a thing thrown off the edge of one phone.
//
// Pure. A thing names the one player whose phone it is on (`on`). A throw rewrites that name in one step,
// so a thing is never on two phones and never on none: a throw that cannot land is on the thrower's phone
// again in the same step. `flew` is only how a page draws the trip.

/** The edge of a phone, as its owner holds it: `up` points to the middle of a ring, or to the front of the rows. */
export type Way = 'up' | 'right' | 'down' | 'left';
export const WAYS: readonly Way[] = ['up', 'right', 'down', 'left'];

/**
 * How the phones lie. `ring`: around a table, every owner facing the middle, seats going clockwise, which
 * is the way the lobby draws them. `rows`: two rows one behind the other, everyone facing the front.
 */
export type Shape = 'ring' | 'rows';

/** How long a thing takes to slide from one phone to the next, for drawing. */
export const FLIGHT_MS = 300;

/** The seat past each edge of `seat`, in a table of `count`. An edge with nobody past it is left out. */
export function neighbors(shape: Shape, count: number, seat: number): Readonly<Partial<Record<Way, number>>> {
  if (seat < 0 || seat >= count || count < 2) return {};
  if (shape === 'ring') {
    if (count === 2) return { up: 1 - seat };
    return {
      // Across the middle only where that is the same answer from both sides.
      ...(count >= 4 && count % 2 === 0 ? { up: (seat + count / 2) % count } : {}),
      right: (seat + count - 1) % count,
      left: (seat + 1) % count,
    };
  }
  const wide = Math.ceil(count / 2);
  const back = seat >= wide;
  const col = back ? seat - wide : seat;
  const last = (back ? count - wide : wide) - 1;
  return {
    ...(back ? { up: col } : {}),
    ...(col < last ? { right: seat + 1 } : {}),
    ...(!back && col + wide < count ? { down: col + wide } : {}),
    ...(col > 0 ? { left: seat - 1 } : {}),
  };
}

/** Everyone at the table, in seat order, and how they lie. A player who is dropped takes their seat with them. */
export interface Table {
  readonly shape: Shape;
  readonly seats: readonly string[];
}

/** The player past that edge of this player's phone, or null. */
export function past(table: Table, userId: string, way: Way): string | null {
  const to = neighbors(table.shape, table.seats.length, table.seats.indexOf(userId))[way];
  return to === undefined ? null : (table.seats[to] ?? null);
}

/** The edge of `userId`'s phone that `other` is past, or null when they are not next to each other. */
export function edgeTo(table: Table, userId: string, other: string): Way | null {
  return WAYS.find((way) => past(table, userId, way) === other) ?? null;
}

/** The last trip a thing made. */
export interface Flight {
  /** Who threw it. */
  readonly from: string;
  /** The edge of the phone it is on now that it came in by. */
  readonly by: Way;
  readonly at: number;
  /** Why it came back instead of landing. Left out when it landed. */
  readonly back?: 'dark' | 'full';
}

/** Something that lies on exactly one phone. */
export interface Thing {
  readonly id: number;
  /** The player whose phone it is on. */
  readonly on: string;
  readonly flew?: Flight;
}

export interface Landing {
  /** The player whose phone has gone dark: nothing lands there. */
  readonly dark: (userId: string) => boolean;
  /** Whether that phone has room for one more. */
  readonly room: (userId: string) => boolean;
}

/** `thing` after its holder throws it off that edge. Null when nobody is past the edge, or it is not theirs to throw. */
export function toss<T extends Thing>(table: Table, thing: T, userId: string, way: Way, at: number, land: Landing): T | null {
  if (thing.on !== userId) return null;
  const to = past(table, userId, way);
  if (to === null) return null;
  const back = land.dark(to) ? 'dark' : land.room(to) ? null : 'full';
  if (back) return { ...thing, flew: { from: userId, by: way, at, back } };
  return { ...thing, on: to, flew: { from: userId, by: edgeTo(table, to, userId) as Way, at } };
}
