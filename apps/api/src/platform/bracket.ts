// apps/api — single-elimination bracket math. Pure: no clock of its own, no database.
//
// A bracket is its matches. Round 1 holds the draw; every later match takes the winners of the two
// matches under it (round r, slot s is fed by round r-1, slots 2s and 2s+1). `settle` is the one
// rule that moves a bracket forward: it fills each match from its feeders and decides what needs no
// play (a bye, an opponent who forfeited or was disqualified). Staff reports go through `report`.
//
// ponytail: the whole bracket is recomputed and rewritten on every change, which is why a bracket
// event is capped at MAX_BRACKET entries; store per-match updates if a bigger field is ever needed.
import { createHash } from 'node:crypto';
import type { EventMatchRow } from '@quad/db';

export const MAX_BRACKET = 256;

/** The draw: the entries in an order fixed by the event and nothing anyone chose. */
export function drawOrder(eventId: string, entryIds: readonly string[]): string[] {
  const key = (id: string): string => createHash('sha256').update(`${eventId}:${id}`).digest('hex');
  return [...entryIds].sort((x, y) => (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0));
}

/** How many rounds a field of `entries` needs. One entry, or none, needs no match at all. */
export function roundsFor(entries: number): number {
  return entries < 2 ? 0 : Math.ceil(Math.log2(entries));
}

/**
 * Seed numbers in bracket order for a field of `size` (a power of two): 1 meets `size`, 2 meets
 * `size - 1`, and the top two can only meet in the final. With fewer entries than `size`, the
 * missing high seeds are the byes, so byes go to the top seeds and never meet each other.
 */
export function seedPositions(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const field = order.length * 2;
    order = order.flatMap((seed) => [seed, field + 1 - seed]);
  }
  return order;
}

const UNPLAYED = { winnerEntryId: null, scoreA: null, scoreB: null, reportedByUserId: null, reportedAt: null } as const;

/** A result staff reported, as opposed to one decided by a bye or a walkover. */
const reported = (m: EventMatchRow): boolean => m.status === 'decided' && m.reportedByUserId !== null && m.winnerEntryId !== null;

/**
 * Bring every match up to date. `out` holds the entries that forfeited or were disqualified: they
 * can no longer win anything that has not been reported. A reported result always stands; an entry
 * put out after winning hands its next opponent a walkover.
 */
export function settle(matches: readonly EventMatchRow[], out: ReadonlySet<string>): EventMatchRow[] {
  const done = new Map<string, EventMatchRow>();
  const alive = (entry: string | null): entry is string => entry !== null && !out.has(entry);
  return [...matches]
    .sort((x, y) => x.round - y.round || x.slot - y.slot)
    .map((m) => {
      const side = (which: 0 | 1): { known: boolean; entry: string | null } => {
        if (m.round === 1) return { known: true, entry: which === 0 ? m.entryAId : m.entryBId };
        const feeder = done.get(`${m.round - 1}:${m.slot * 2 + which}`);
        return feeder?.status === 'decided' ? { known: true, entry: feeder.winnerEntryId } : { known: false, entry: null };
      };
      const [a, b] = [side(0), side(1)];
      const filled = { ...m, entryAId: a.entry, entryBId: b.entry };
      let next: EventMatchRow;
      if (!a.known || !b.known) next = { ...filled, ...UNPLAYED, status: 'pending' };
      else if (reported(m) && (m.winnerEntryId === a.entry || m.winnerEntryId === b.entry)) next = filled;
      else if (alive(a.entry) && alive(b.entry)) next = { ...filled, ...UNPLAYED, status: 'ready' };
      // Nobody to play: whoever is left goes through, and nobody does if nobody is.
      else next = { ...filled, ...UNPLAYED, status: 'decided', winnerEntryId: alive(a.entry) ? a.entry : alive(b.entry) ? b.entry : null };
      done.set(`${m.round}:${m.slot}`, next);
      return next;
    });
}

/** The matches for entries listed in seed order (seed 1 first), with the byes already played through. */
export function buildBracket(seeded: readonly string[]): EventMatchRow[] {
  const total = roundsFor(seeded.length);
  const size = 2 ** total;
  const positions = seedPositions(size);
  const entryAt = (position: number): string | null => seeded[(positions[position] ?? 0) - 1] ?? null;
  const matches: EventMatchRow[] = [];
  for (let round = 1; round <= total; round++) {
    for (let slot = 0; slot < size / 2 ** round; slot++) {
      matches.push({ round, slot, entryAId: round === 1 ? entryAt(slot * 2) : null, entryBId: round === 1 ? entryAt(slot * 2 + 1) : null, status: 'pending', ...UNPLAYED });
    }
  }
  return settle(matches, new Set());
}

export interface MatchReport {
  readonly round: number;
  readonly slot: number;
  readonly winner: string;
  readonly scoreA?: number;
  readonly scoreB?: number;
  readonly by: string;
  readonly at: Date;
}

/**
 * Record a result. A match can be reported when it is ready, and corrected until the match its
 * winner went on to has itself been reported. Returns the new bracket, or why not.
 */
export function report(matches: readonly EventMatchRow[], out: ReadonlySet<string>, r: MatchReport): EventMatchRow[] | 'not_found' | 'not_ready' | 'not_in_match' | 'too_late' {
  const match = matches.find((m) => m.round === r.round && m.slot === r.slot);
  if (!match) return 'not_found';
  if (match.status !== 'ready' && !reported(match)) return 'not_ready';
  if ((r.winner !== match.entryAId && r.winner !== match.entryBId) || out.has(r.winner)) return 'not_in_match';
  const after = matches.find((m) => m.round === r.round + 1 && m.slot === Math.floor(r.slot / 2));
  if (reported(match) && after && reported(after)) return 'too_late';
  const decided: EventMatchRow = {
    ...match, status: 'decided', winnerEntryId: r.winner, scoreA: r.scoreA ?? null, scoreB: r.scoreB ?? null, reportedByUserId: r.by, reportedAt: r.at,
  };
  return settle(matches.map((m) => (m === match ? decided : m)), out);
}

/** True once there is nothing left to play. */
export function bracketDone(matches: readonly EventMatchRow[]): boolean {
  return matches.every((m) => m.status === 'decided');
}

/**
 * Final places. The winner of the final is 1st, its loser 2nd, both losing semi-finalists 3rd, the
 * four losing quarter-finalists 5th, and so on: everyone who went out in the same round shares a
 * place. An entry that is out has no place. A field of one wins unopposed.
 */
export function bracketRanks(matches: readonly EventMatchRow[], standing: readonly string[]): Map<string, number> {
  const total = Math.max(0, ...matches.map((m) => m.round));
  const ranks = new Map<string, number>();
  for (const entry of standing) {
    const last = matches.filter((m) => m.entryAId === entry || m.entryBId === entry).sort((x, y) => y.round - x.round)[0];
    if (!last) {
      if (total === 0 && standing.length === 1) ranks.set(entry, 1);
    } else if (last.status === 'decided') {
      if (last.winnerEntryId !== entry) ranks.set(entry, 2 ** (total - last.round) + 1);
      else if (last.round === total) ranks.set(entry, 1);
    }
  }
  return ranks;
}
