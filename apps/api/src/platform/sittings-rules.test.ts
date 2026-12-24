// The sittings rules (docs/ANALYTICS.md §13.9, ADR-0032): what opens, extends and ends a sitting, how far
// reported time in front is believed, and the report's arithmetic.
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

const { PAGE_SURFACES, DID_ROUTES, SITTING_IDLE_MS, advanceSitting, closeSitting, didOf, isDid, sittingIsOver, sittingLength, sittingsReport } = platform;
type OpenSitting = platform.OpenSitting;
type SittingSignal = platform.SittingSignal;

const T0 = Date.parse('2027-01-19T15:00:00Z');
const MIN = 60_000;

/** Feed signals in order, each at its minute; returns what is open at the end and everything that closed. */
function run(steps: ReadonlyArray<[number, SittingSignal]>) {
  let open: OpenSitting | null = null;
  const closed = [];
  for (const [minute, signal] of steps) {
    const next = advanceSitting(open, signal, T0 + minute * MIN);
    open = next.open;
    if (next.closed) closed.push(next.closed);
  }
  return { open, closed };
}

describe('a sitting', () => {
  it('opens with the first page and takes in what follows', () => {
    const { open, closed } = run([
      [0, { kind: 'view', surface: 'feed' }],
      [1, { kind: 'did', surface: 'feed', did: 'quick.lock' }],
      [2, { kind: 'view', surface: 'daily' }],
      [3, { kind: 'did', surface: 'daily', did: 'daily.answer' }],
      [4, { kind: 'view', surface: 'feed' }],
    ]);
    expect(closed).toEqual([]);
    expect(open).toMatchObject({ views: 3, did: 2, reached: ['feed', 'daily'], didOn: ['feed', 'daily'], firstSurface: 'feed', lastSurface: 'feed', lastDid: 'daily.answer' });
    expect(closeSitting(open!)).toMatchObject({ startedAt: T0, endedAt: T0 + 4 * MIN });
  });

  it('ends at its last signal once half an hour has passed, and the next page opens another', () => {
    const { open, closed } = run([
      [0, { kind: 'view', surface: 'room' }],
      [5, { kind: 'did', surface: 'room', did: 'room.place' }],
      [36, { kind: 'view', surface: 'arcade' }],
    ]);
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ startedAt: T0, endedAt: T0 + 5 * MIN, lastSurface: 'room', lastDid: 'room.place', did: 1 });
    expect(open).toMatchObject({ startedAt: T0 + 36 * MIN, reached: ['arcade'], did: 0, lastDid: null });
  });

  it('is still open exactly at the idle line and over a millisecond past it', () => {
    const { open } = run([[0, { kind: 'view', surface: 'feed' }]]);
    expect(sittingIsOver(open!, T0 + SITTING_IDLE_MS)).toBe(false);
    expect(sittingIsOver(open!, T0 + SITTING_IDLE_MS + 1)).toBe(true);
  });

  it('never opens on a page leaving the front', () => {
    expect(run([[0, { kind: 'left', surface: 'feed', ms: 5_000 }]])).toEqual({ open: null, closed: [] });
    // A tab left open overnight and closed in the morning closes the old sitting and opens nothing.
    const { open, closed } = run([
      [0, { kind: 'view', surface: 'feed' }],
      [600, { kind: 'left', surface: 'feed', ms: 600 * MIN }],
    ]);
    expect(open).toBeNull();
    expect(closed).toHaveLength(1);
    expect(closed[0]!.activeMs).toBe(0);
  });

  it('believes time in front only as far as the clock allows', () => {
    const { open } = run([
      [0, { kind: 'view', surface: 'feed' }],
      [2, { kind: 'left', surface: 'feed', ms: 90_000 }], // 90 s of the 2 minutes: believed
      [3, { kind: 'left', surface: 'feed', ms: 10 * MIN }], // claims 10 minutes one minute later: held to 1
      [3, { kind: 'left', surface: 'feed', ms: 30_000 }], // the same moment again: nothing left to claim
      [4, { kind: 'left', surface: 'feed', ms: -5 }],
      [5, { kind: 'left', surface: 'feed', ms: Number.NaN }],
    ]);
    expect(open!.activeMs).toBe(90_000 + MIN);
    expect(open!.lastSurface).toBe('feed');
  });

  it('opens on a thing done when no page was counted first', () => {
    const { open } = run([[0, { kind: 'did', surface: 'drop', did: 'drop.claim' }]]);
    expect(open).toMatchObject({ views: 0, did: 1, reached: [], didOn: ['drop'], firstSurface: 'drop', lastDid: 'drop.claim' });
  });
});

describe('the things a sitting counts', () => {
  it('are each on a page that exists, with no id used twice', () => {
    const pages = PAGE_SURFACES.map((s) => s.id as string);
    for (const row of DID_ROUTES) expect(pages, row.did).toContain(row.surface);
    expect(new Set(DID_ROUTES.map((d) => d.did)).size).toBe(DID_ROUTES.length);
    expect(new Set(DID_ROUTES.map((d) => `${d.method} ${d.route}`)).size).toBe(DID_ROUTES.length);
  });

  it('are found by method and route, and by nothing else', () => {
    expect(didOf('POST', '/api/v1/quick')).toEqual({ did: 'quick.lock', surface: 'feed' });
    expect(didOf('GET', '/api/v1/quick')).toBeNull();
    expect(didOf('POST', '/api/v1/feed/seen')).toBeNull();
    // The feed's card route also carries time on screen; only a card that was done counts.
    expect(didOf('POST', '/api/v1/feed/mix/:id', { ms: 4000 })).toBeNull();
    expect(didOf('POST', '/api/v1/feed/mix/:id', { ms: 4000, done: true })).toEqual({ did: 'feed.card', surface: 'feed' });
    expect(isDid('daily.answer')).toBe(true);
    expect(isDid('/u/someone')).toBe(false);
  });
});

describe('the report', () => {
  it('groups a length by first signal to last', () => {
    expect([0, 59_999, 60_000, 5 * MIN - 1, 5 * MIN, 15 * MIN - 1, 15 * MIN].map(sittingLength)).toEqual(['under1', 'under1', '1to5', '1to5', '5to15', '5to15', 'over15']);
  });

  it('gives every share as k of n and moves when the counts do', () => {
    const meta = { since: '2027-01-12T00:00:00.000Z', days: 7, campus: null };
    const counts = {
      sittings: 40, idle: 10, timed: 20, activeMs: 20 * 3 * MIN, lengths: { under1: 8, '1to5': 12, '5to15': 15, over15: 5 },
      surfaces: [
        { surface: 'daily', reached: 20, did: 15, ended: 12 },
        { surface: 'feed', reached: 36, did: 18, ended: 20 },
        { surface: 'not-a-page', reached: 99, did: 99, ended: 99 },
      ],
    };
    const report = sittingsReport(counts, meta);
    expect(report.sittings).toBe(40);
    expect(report.idle).toMatchObject({ k: 10, n: 40, rate: 0.25 });
    expect(report.activeSeconds).toBe(180);
    expect(report.lengths.map((l) => [l.length, l.share.k])).toEqual([['under1', 8], ['1to5', 12], ['5to15', 15], ['over15', 5]]);
    // Busiest first; an id that is no page of ours is left out.
    expect(report.surfaces.map((s) => s.surface)).toEqual(['feed', 'daily']);
    expect(report.surfaces[1]).toMatchObject({ reached: 20, did: { k: 15, n: 20 }, ended: { k: 12, n: 40 } });

    const more = sittingsReport({ ...counts, surfaces: [{ surface: 'daily', reached: 20, did: 16, ended: 12 }] }, meta);
    expect(more.surfaces[0]!.did.k).toBe(16);
  });

  it('shows no share and no mean with nothing to count', () => {
    const report = sittingsReport({ sittings: 0, idle: 0, timed: 0, activeMs: 0, lengths: {}, surfaces: [] }, { since: '2027-01-12T00:00:00.000Z', days: 7, campus: 'rutgers' });
    expect(report.idle.rate).toBeNull();
    expect(report.activeSeconds).toBeNull();
    expect(report.surfaces).toEqual([]);
  });

  it('keeps the newer page as the last one when the old page reports its time late', () => {
    const a = advanceSitting(null, { kind: 'view', surface: 'feed' }, 0).open;
    const b = advanceSitting(a, { kind: 'view', surface: 'daily' }, 5000).open;
    const c = advanceSitting(b, { kind: 'left', surface: 'feed', ms: 5000 }, 5100).open;
    expect(c?.lastSurface).toBe('daily');
    expect(c?.activeMs).toBe(5000);
  });

  it('keeps the page the player is on as the last one when a thing done is filed under another page', () => {
    const a = advanceSitting(null, { kind: 'view', surface: 'canvas' }, 0).open;
    const b = advanceSitting(a, { kind: 'did', surface: 'invite', did: 'share' }, 1000).open;
    expect(b?.lastSurface).toBe('canvas');
    expect(b?.didOn).toEqual(['invite']);
    expect(b?.lastDid).toBe('share');
  });
});
