import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

// The arithmetic lives in @quad/core (shared with apps/ops-mcp); its tests stay here, beside the route.
const { growthReport, sourceOf, wilson, windowStart } = platform;
type SignupRow = platform.SignupRow;

const NOW = new Date('2026-12-06T12:00:00Z'); // a Sunday
const row = (createdAt: string, over: Partial<SignupRow> = {}): SignupRow => ({
  createdAt: new Date(createdAt), source: null, campaign: null, referred: false, firstPlayAt: null, returned: [], ...over,
});
const played = { firstPlayAt: new Date('2026-11-01T11:00:00Z') };
const share = (r: platform.Rate) => [r.k, r.n];

describe('wilson', () => {
  it('matches the published 95% intervals', () => {
    const cases: Array<[number, number, number, number]> = [
      [0, 10, 0, 0.2775],
      [5, 10, 0.2366, 0.7634],
      [2, 3, 0.2077, 0.9385],
      [10, 10, 0.7225, 1],
      [81, 263, 0.2553, 0.3662],
    ];
    for (const [k, n, low, high] of cases) {
      const r = wilson(k, n);
      expect(r.rate).toBeCloseTo(k / n, 10);
      expect(r.low).toBeCloseTo(low, 4);
      expect(r.high).toBeCloseTo(high, 4);
    }
  });

  it('says nothing for an empty group and flags fewer than 30', () => {
    expect(wilson(0, 0)).toEqual({ k: 0, n: 0, rate: null, low: null, high: null, small: true });
    expect(wilson(3, 29).small).toBe(true);
    expect(wilson(3, 30).small).toBe(false);
  });
});

describe('the growth report', () => {
  const rows = [
    row('2026-11-01T10:00:00Z', { ...played, returned: [1, 7, 30] }),
    row('2026-11-02T00:00:00Z', { ...played, returned: [1], source: 'instagram', campaign: 'launch' }),
    row('2026-12-01T09:00:00Z', { source: 'instagram' }),
    // Its day 1 is today, which has not ended: it is not counted toward any return yet.
    row('2026-12-05T23:59:00Z', { referred: true }),
  ];
  const report = growthReport({ rows, counters: [{ metric: 'visit', key: 'direct', n: 40 }], withVisits: true, now: NOW });

  it('counts each return only among accounts whose day has ended', () => {
    expect(report.funnel.signups).toBe(4);
    expect(share(report.funnel.played)).toEqual([2, 4]);
    expect(share(report.funnel.d1)).toEqual([2, 3]);
    expect(share(report.funnel.d7)).toEqual([1, 2]);
    expect(share(report.funnel.d30)).toEqual([1, 2]);
    expect(share(report.funnel.signedUp!)).toEqual([4, 40]);
  });

  it('groups sign-ups by the Monday of their week, newest first', () => {
    expect(report.cohorts.map((c) => [c.week, c.signups])).toEqual([
      ['2026-11-30', 2],
      ['2026-11-02', 1],
      ['2026-10-26', 1],
    ]);
    const first = report.cohorts.find((c) => c.week === '2026-10-26')!;
    expect([share(first.d1), share(first.d7), share(first.d30)]).toEqual([[1, 1], [1, 1], [1, 1]]);
    const last = report.cohorts[0]!;
    expect([share(last.d1), share(last.d7)]).toEqual([[0, 1], [0, 0]]);
  });

  it('names a source by inviter first, then campaign tags, else direct', () => {
    expect(rows.map(sourceOf)).toEqual(['direct', 'instagram / launch', 'instagram', 'invite']);
    expect(report.sources.map((s) => [s.source, s.signups])).toEqual([
      ['direct', 1], ['instagram', 1], ['instagram / launch', 1], ['invite', 1],
    ]);
  });

  it('hides visits when one campus is shown, and never shows a share above one', () => {
    expect(growthReport({ rows, counters: [], withVisits: false, now: NOW }).funnel).toMatchObject({ visits: null, signedUp: null });
    expect(growthReport({ rows, counters: [{ metric: 'visit', key: 'direct', n: 3 }], withVisits: true, now: NOW }).funnel.signedUp).toBeNull();
  });

  it('compares referred with organic accounts: three referred, two back on day 7, is 2 of 3', () => {
    const week = (day: number, over: Partial<SignupRow>) => row(`2026-11-0${day}T08:00:00Z`, over);
    const invited = [
      week(2, { referred: true, ...played, returned: [7] }),
      week(3, { referred: true, ...played, returned: [1, 7] }),
      week(4, { referred: true, ...played }),
      week(5, { returned: [7] }),
    ];
    const r = growthReport({
      rows: invited,
      counters: [{ metric: 'invite_open', key: 'ANA123', n: 9 }, { metric: 'invite_open', key: 'GONE99', n: 4 }, { metric: 'visit', key: 'direct', n: 50 }, { metric: 'share', key: 'invite', n: 5 }, { metric: 'share', key: 'session', n: 2 }],
      withVisits: true,
      now: NOW,
    });
    expect(share(r.invites.referred.d7)).toEqual([2, 3]);
    expect(share(r.invites.organic.d7)).toEqual([1, 1]);
    expect(r.invites.opens).toBe(13);
    expect(r.invites.shares).toEqual({ invite: 5, session: 2 });
    expect(r.invites.signups).toBe(3);
    expect(share(r.invites.played)).toEqual([3, 3]);
  });
});

describe('the report window', () => {
  it('starts on a Monday, so the oldest weekly cohort is a whole week', () => {
    expect(windowStart(NOW, 1)).toBe('2026-11-30'); // this week only
    expect(windowStart(NOW, 12)).toBe('2026-09-14');
    expect(windowStart(new Date('2026-11-30T00:00:00Z'), 1)).toBe('2026-11-30'); // a Monday is its own week
  });
});

describe('campaign tags', () => {
  it('keep only short lowercase tags, so a tag can never carry an address or free text', () => {
    expect(platform.cleanTags('Instagram', 'Social', 'Launch-26')).toEqual({ source: 'instagram', medium: 'social', campaign: 'launch-26' });
    expect(platform.cleanTags('me@rutgers.edu', 'x', 'y')).toBeNull();
    expect(platform.cleanTags('tiktok', 'two words', 'a'.repeat(41))).toEqual({ source: 'tiktok' });
    expect(platform.cleanTags(undefined, 'social', 'x')).toBeNull();
  });

  it('round-trip through the cookie value', () => {
    expect(platform.decodeTags(platform.encodeTags({ source: 'ig', campaign: 'fall' }))).toEqual({ source: 'ig', campaign: 'fall' });
    expect(platform.decodeTags('ig/bad value/x')).toEqual({ source: 'ig', campaign: 'x' });
    expect(platform.decodeTags(undefined)).toBeNull();
  });

  it('counts an invite-tagged sign-up past the reward cap as invited, not organic', () => {
    // Past INVITES_PER_DAY no referral row is written, but the landing still tagged it `invite`.
    const capped = [row('2026-11-02T08:00:00Z', { source: 'invite', ...played, returned: [7] }), row('2026-11-03T08:00:00Z', { returned: [7] })];
    const r = growthReport({ rows: capped, counters: [], withVisits: false, now: NOW });
    expect(capped.map(sourceOf)).toEqual(['invite', 'direct']);
    expect(r.invites.signups).toBe(1);
    expect(share(r.invites.referred.d7)).toEqual([1, 1]);
    expect(share(r.invites.organic.d7)).toEqual([1, 1]);
  });

  it('groups a large window in linear time', () => {
    const many = Array.from({ length: 50_000 }, () => row('2026-11-02T08:00:00Z'));
    const started = performance.now();
    const r = growthReport({ rows: many, counters: [], withVisits: false, now: NOW });
    expect(r.sources).toEqual([expect.objectContaining({ source: 'direct', signups: 50_000 })]);
    expect(performance.now() - started).toBeLessThan(3000); // copying each bucket per row took minutes here
  });
});
