// apps/api — single-elimination brackets. The math is pure and lives in @quad/core
// (packages/core/src/platform/bracket.ts), shared with RPS; the draw hashes, so it stays here.
//
// ponytail: the whole bracket is recomputed and rewritten on every change, which is why a bracket
// event is capped at MAX_BRACKET entries; store per-match updates if a bigger field is ever needed.
import { createHash } from 'node:crypto';
import { platform } from '@quad/core';

export const MAX_BRACKET = 256;

/** The draw: the entries in an order fixed by the event and nothing anyone chose. */
export function drawOrder(eventId: string, entryIds: readonly string[]): string[] {
  const key = (id: string): string => createHash('sha256').update(`${eventId}:${id}`).digest('hex');
  return [...entryIds].sort((x, y) => (key(x) < key(y) ? -1 : key(x) > key(y) ? 1 : 0));
}

export const { roundsFor, seedPositions, settle, buildBracket, report, bracketDone, bracketRanks } = platform;
export type MatchReport = platform.MatchReport;
