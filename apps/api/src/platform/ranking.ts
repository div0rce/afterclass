// apps/api — ranking and paging for scoreboards. Pure: no clock, no database.

/** Something with a score and the key that orders ties (a lowercased username, a guild slug). */
export interface Scored {
  readonly score: number;
  readonly key: string;
}

/**
 * Order by score, highest first, then by key. Ties share a rank and the next rank skips: 1, 2, 2, 4.
 * Zero scores are left out: a board lists people who scored.
 */
export function rank<T extends Scored>(rows: readonly T[]): Array<T & { readonly rank: number }> {
  const sorted = rows.filter((r) => r.score > 0).sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  let current = 0;
  return sorted.map((row, i) => {
    if (i === 0 || row.score !== sorted[i - 1]?.score) current = i + 1;
    return { ...row, rank: current };
  });
}

/** An opaque cursor: the score and key of the last row a page showed. */
export function encodeCursor(last: Scored): string {
  return Buffer.from(JSON.stringify([last.score, last.key])).toString('base64url');
}

/** Null for anything that is not a cursor this module made. */
export function decodeCursor(raw: string): Scored | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [score, key] = value as unknown[];
    return typeof score === 'number' && Number.isSafeInteger(score) && typeof key === 'string' && key.length <= 200 ? { score, key } : null;
  } catch {
    return null;
  }
}

/**
 * The rows that come after `cursor` in ranking order, up to `limit`. The cursor is a position in
 * the order (score, then key), not an offset, so a row whose score and key do not change while a
 * reader pages is shown exactly once however the rows around it move.
 */
export function page<T extends Scored>(ranked: readonly T[], cursor: Scored | null, limit: number): { rows: T[]; nextCursor: string | null } {
  const after = cursor ? ranked.findIndex((r) => r.score < cursor.score || (r.score === cursor.score && r.key > cursor.key)) : 0;
  const from = after === -1 ? ranked.length : after;
  const rows = ranked.slice(from, from + limit);
  const last = rows.at(-1);
  return { rows, nextCursor: last && from + limit < ranked.length ? encodeCursor(last) : null };
}
