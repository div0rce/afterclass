import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor, page, rank } from './ranking.js';

const rows = (pairs: Array<[string, number]>) => pairs.map(([key, score]) => ({ key, score }));

describe('rank', () => {
  it('orders by score, shares a rank across a tie and skips the next one', () => {
    const ranked = rank(rows([['dee', 5], ['bo', 9], ['cy', 9], ['al', 12], ['eve', 1]]));
    expect(ranked.map((r) => [r.key, r.rank])).toEqual([['al', 1], ['bo', 2], ['cy', 2], ['dee', 4], ['eve', 5]]);
  });

  it('orders a tie by key whatever order the rows arrive in', () => {
    const a = rank(rows([['zed', 3], ['amy', 3], ['moe', 3]]));
    const b = rank(rows([['moe', 3], ['zed', 3], ['amy', 3]]));
    expect(a).toEqual(b);
    expect(a.map((r) => [r.key, r.rank])).toEqual([['amy', 1], ['moe', 1], ['zed', 1]]);
  });

  it('leaves out zero and negative scores', () => {
    expect(rank(rows([['a', 0], ['b', 2], ['c', -1]])).map((r) => r.key)).toEqual(['b']);
    expect(rank([])).toEqual([]);
  });
});

describe('cursor', () => {
  it('round-trips and is opaque to the URL', () => {
    const raw = encodeCursor({ score: 42, key: 'some_one' });
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(raw)).toEqual({ score: 42, key: 'some_one' });
  });

  it('refuses anything it did not make', () => {
    const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    for (const raw of ['', 'not a cursor', b64({ score: 1 }), b64([1]), b64(['1', 'a']), b64([1.5, 'a']), b64([1, 2]), b64([1, 'a', 'b'])]) {
      expect(decodeCursor(raw)).toBeNull();
    }
  });
});

describe('page', () => {
  const ranked = rank(rows(Array.from({ length: 23 }, (_, i): [string, number] => [`p${String(i).padStart(2, '0')}`, 10 - Math.floor(i / 4)])));

  function readAll(limit: number): string[] {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const got = page(ranked, cursor ? decodeCursor(cursor) : null, limit);
      seen.push(...got.rows.map((r) => r.key));
      cursor = got.nextCursor;
    } while (cursor);
    return seen;
  }

  it('covers every row exactly once, in order, for any page size', () => {
    for (const limit of [1, 4, 5, 22, 23, 24, 100]) expect(readAll(limit)).toEqual(ranked.map((r) => r.key));
  });

  it('ends without a cursor exactly on the last row', () => {
    expect(page(ranked, null, 23).nextCursor).toBeNull();
    expect(page(ranked, null, 22).nextCursor).not.toBeNull();
    expect(page([], null, 10)).toEqual({ rows: [], nextCursor: null });
  });

  it('keeps its place when rows before the cursor change or leave', () => {
    const first = page(ranked, null, 5);
    // The top player doubles their score and the second leaves the board before page two is read.
    const moved = rank(ranked.filter((r) => r.key !== 'p01').map((r) => (r.key === 'p00' ? { key: r.key, score: 99 } : { key: r.key, score: r.score })));
    const second = page(moved, decodeCursor(first.nextCursor ?? ''), 5);
    expect(second.rows.map((r) => r.key)).toEqual(['p05', 'p06', 'p07', 'p08', 'p09']);
  });

  it('returns nothing past the end', () => {
    expect(page(ranked, { score: 0, key: '' }, 5)).toEqual({ rows: [], nextCursor: null });
  });
});
