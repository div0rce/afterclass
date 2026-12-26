// @quad/core — the slot book (ADR-0043, docs/SPONSORS.md §18): one campus week of extra feed shares, sold to
// the shops that bid the most for them. The rule is Quant Systems Lab's order book (docs/matching_rules.md
// there): best price first, then whoever was there first, each paying its own bid. Kept as a log, so the
// same log always gives the same week. Pure: no I/O, no clock.

/** The book opens at this many paying shops on a campus. With fewer there is room for everyone who asks. */
export const SLOT_BOOK_SHOPS = 8;
export const SLOT_SHARES_MAX = 40;
export const SLOT_CENTS_MAX = 100_000;

/** A shop's bid as it now stands. A later line for the same shop replaces it, and 0 shares takes it back. */
export interface SlotBid {
  readonly sponsorId: string;
  readonly shares: number;
  /** For one share, for the week. */
  readonly cents: number;
}

/**
 * The bids standing after a log, best first. Asking for fewer shares at the same price keeps a shop's
 * place; any other change goes to the back of the line at its price.
 */
export function slotBook(log: readonly SlotBid[]): SlotBid[] {
  const line: SlotBid[] = [];
  for (const bid of log) {
    const at = line.findIndex((b) => b.sponsorId === bid.sponsorId);
    const had = line[at];
    if (had && bid.shares > 0 && bid.cents === had.cents && bid.shares <= had.shares) {
      line[at] = bid;
      continue;
    }
    if (had) line.splice(at, 1);
    if (bid.shares > 0) line.push(bid);
  }
  return line.sort((a, b) => b.cents - a.cents);
}

/** Who gets the week's shares: down the book until they run out or the bids fall under `least`. */
export function fillSlots(book: readonly SlotBid[], shares: number, least: number): SlotBid[] {
  const fills: SlotBid[] = [];
  let left = shares;
  for (const bid of book) {
    if (left <= 0 || bid.cents < least) break;
    const got = Math.min(left, bid.shares);
    fills.push({ ...bid, shares: got });
    left -= got;
  }
  return fills;
}

/** A shop in the book: what it bid, and what it gets if the week closed now. */
export interface SlotBookLine {
  readonly sponsor: { readonly id: string; readonly name: string };
  readonly shares: number;
  readonly cents: number;
  readonly gets: number;
  /** `gets` at its own bid: what to bill. */
  readonly pays: number;
}

export interface SlotWeek {
  /** The Monday the week begins, YYYY-MM-DD, and the moment bids stop. */
  readonly week: string;
  readonly closesAt: string;
  readonly shares: number;
  readonly least: number;
  readonly lines: readonly SlotBookLine[];
}

/** GET /api/v1/staff/slot-book. */
export interface SlotBookResponse {
  readonly open: boolean;
  readonly paying: number;
  /** The Monday of the week that can be sold now. */
  readonly nextWeek: string;
  /** That week's book, once somebody has put it on sale. */
  readonly next: SlotWeek | null;
  /** The week running now, closed. */
  readonly running: SlotWeek | null;
}
