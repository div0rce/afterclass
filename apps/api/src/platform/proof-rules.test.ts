import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

type Act = platform.ProofAct;
const T0 = Date.parse('2027-02-10T17:00:00Z');
const act = (over: Partial<Act> & { minutes?: number } = {}): Act => {
  const { minutes = 0, ...rest } = over;
  return {
    kind: 'visit', sponsorId: 'pizza', tenantId: 'ten', ref: 'd1', userId: 'u1', at: new Date(T0 + minutes * 60_000), tapped: false, repeat: false,
    staff: false, banned: false, person: null, inviterId: null, played: true, ...rest,
  };
};
const why = (acts: readonly Act[]): Array<platform.SetAside | null> => {
  const off = platform.setAside(acts);
  return acts.map((a) => off.get(a) ?? null);
};

describe('what is left out of a shop’s month', () => {
  it('leaves out staff and banned accounts, and nobody for a fact that is missing', () => {
    expect(why([act({ staff: true }), act({ userId: 'u2', banned: true }), act({ userId: 'u3', person: null, inviterId: null, played: false })])).toEqual(['staff', 'banned', null]);
  });

  it('counts one person once for one thing, whatever order the rows come in', () => {
    const first = act({ person: 'p' });
    const second = act({ userId: 'u2', person: 'p', minutes: 9 });
    const elsewhere = act({ userId: 'u2', person: 'p', ref: 'd2', minutes: 9 });
    expect(why([second, first, elsewhere])).toEqual(['twin', null, null]);
  });

  it('does not believe a printed code at two shops in one minute, and always believes a tap', () => {
    const here = act();
    const there = act({ sponsorId: 'bagels', ref: 'd9', minutes: 0.5 });
    expect(why([here, there])).toEqual([null, 'two_places']);
    expect(why([here, { ...there, tapped: true }])).toEqual(['two_places', null]);
    expect(why([here, act({ sponsorId: 'bagels', ref: 'd9', minutes: 1 })])).toEqual([null, null]);
    // Two stickers of one shop are on one counter.
    expect(why([here, act({ ref: 'd2', minutes: 0.2 })])).toEqual([null, null]);
  });

  it('sees a ring of accounts made to scan, not a table of friends', () => {
    const ring = (n: number, over: Partial<Act> = {}, gap = 2): Act[] => Array.from({ length: n }, (_, i) => act({ userId: `r${i}`, inviterId: 'boss', played: false, minutes: i * gap, ...over }));
    expect(why(ring(4))).toEqual(['farm', 'farm', 'farm', 'farm']);
    expect(why(ring(3))).toEqual([null, null, null]);
    expect(why(ring(5, { played: true }))).toEqual([null, null, null, null, null]);
    expect(why(ring(4, {}, 11))).toEqual([null, null, null, null]);
    // One of them played later: three are left, which is not a ring.
    expect(why([...ring(3), act({ userId: 'r9', inviterId: 'boss', played: true })])).toEqual([null, null, null, null]);
  });
});

/**
 * The planted set: a made-up month at three shops, from a fixed seed. 240 honest acts, some of them the
 * ones that look odd (friends invited by one person who all play, newcomers who only ever came once, two
 * roommates scanning together), and 60 planted fakes of every kind.
 */
function planted(): { acts: Act[]; fake: Set<Act> } {
  const roll = platform.seeded(41);
  const acts: Act[] = [];
  const fake = new Set<Act>();
  const shops = ['pizza', 'bagels', 'tacos'];
  const add = (a: Act, isFake = false): void => {
    acts.push(a);
    if (isFake) fake.add(a);
  };
  const minute = (): number => Math.floor(roll() * 27 * 24 * 60);
  for (let i = 0; i < 200; i += 1) {
    const shop = shops[i % 3] as string;
    add(act({ userId: `h${i}`, sponsorId: shop, ref: `${shop}-1`, minutes: minute(), tapped: roll() < 0.3, person: `ph${i}`, played: roll() < 0.8, inviterId: roll() < 0.4 ? `h${Math.floor(roll() * 200)}` : null }));
  }
  for (let t = 0; t < 8; t += 1) {
    const at = minute();
    for (let i = 0; i < 5; i += 1) add(act({ userId: `t${t}.${i}`, ref: 'pizza-1', sponsorId: 'pizza', minutes: at + i, person: `pt${t}.${i}`, inviterId: i === 0 ? null : `t${t}.0`, played: i < 3 }));
  }
  for (let r = 0; r < 6; r += 1) {
    const at = minute();
    for (let i = 0; i < 6; i += 1) add(act({ userId: `f${r}.${i}`, ref: 'bagels-1', sponsorId: 'bagels', minutes: at + i * 3, person: `pf${r}.${i}`, inviterId: `boss${r}`, played: false }), true);
  }
  for (let i = 0; i < 12; i += 1) add(act({ userId: `alt${i}`, ref: `${shops[i % 3]}-1`, sponsorId: shops[i % 3] as string, minutes: 60_000 + i * 90, person: `ph${i}` }), true);
  for (let i = 0; i < 6; i += 1) {
    const at = 50_000 + i * 200;
    add(act({ userId: `photo${i}`, ref: 'tacos-1', sponsorId: 'tacos', minutes: at }));
    add(act({ userId: `photo${i}`, ref: 'pizza-1', sponsorId: 'pizza', minutes: at + 0.4 }), true);
  }
  for (let i = 0; i < 6; i += 1) add(act({ userId: `mod${i}`, minutes: minute(), staff: i % 2 === 0, banned: i % 2 === 1 }), true);
  return { acts, fake };
}

describe('the planted set', () => {
  it('finds at least nine in ten of the fakes and never leaves out an honest one', () => {
    const { acts, fake } = planted();
    expect(fake.size).toBe(60);
    const off = platform.setAside(acts);
    const caught = [...fake].filter((a) => off.has(a)).length;
    expect(caught / fake.size).toBeGreaterThanOrEqual(0.9);
    expect([...off.keys()].filter((a) => !fake.has(a))).toEqual([]);
    // The same answer from the rows in any order.
    const again = platform.setAside([...acts].reverse());
    expect(new Map(acts.map((a) => [a, again.get(a)]))).toEqual(new Map(acts.map((a) => [a, off.get(a)])));
  });
});

const counts = (over: Partial<platform.ProofCounts> = {}): platform.ProofCounts => ({ sponsorId: 'pizza', tenantId: 'ten', views: 90, clicks: 7, claimed: 2, redeemed: 1, visits: 3, repeats: 1, ...over });

describe('a shop’s month', () => {
  it('takes what was left out off the counts, and keeps a visit whose account is gone', () => {
    const acts = [act({ tapped: true }), act({ userId: 'mod', staff: true, repeat: true }), act({ kind: 'took', userId: 'mod', staff: true }), act({ kind: 'activated', userId: 'mod', staff: true }), act({ sponsorId: 'bagels', userId: 'mod', staff: true })];
    expect(platform.monthProof([counts()], acts)).toEqual([{ ...counts(), claimed: 1, redeemed: 0, visits: 2, repeats: 0, tapped: 1, setAside: { staff: 2 } }]);
  });

  it('counts every activation of a deal, takes off every one that is set aside, and names that deal once', () => {
    const weekly = (userId: string, over: Partial<Act> = {}): Act[] => [0, 7, 14].map((d) => act({ kind: 'activated', ref: 'offer', userId, minutes: 60 + d * 1440, ...over }));
    const took = (userId: string, over: Partial<Act> = {}): Act => act({ kind: 'took', ref: 'offer', userId, ...over });
    const [row] = platform.monthProof([counts({ claimed: 2, redeemed: 6, visits: 0, repeats: 0 })], [took('u1'), ...weekly('u1'), took('mod', { staff: true }), ...weekly('mod', { staff: true })]);
    expect(row).toMatchObject({ claimed: 1, redeemed: 3, setAside: { staff: 1 } });
    // Taken last month, activated in this one: still taken off, and still said.
    expect(platform.monthProof([counts({ claimed: 0, redeemed: 3, visits: 0, repeats: 0 })], weekly('mod', { staff: true }))[0]).toMatchObject({ claimed: 0, redeemed: 0, setAside: { staff: 1 } });
  });

  it('leaves out what a farm activates, whenever it does, and never two friends using a deal again', () => {
    const ring = Array.from({ length: 4 }, (_, i) => act({ kind: 'took', ref: 'offer', userId: `r${i}`, inviterId: 'boss', played: false, minutes: i }));
    const later = ring.map((a, i) => act({ kind: 'activated', ref: 'offer', userId: a.userId, inviterId: 'boss', played: false, minutes: 1440 * (i + 1) }));
    expect(why([...ring, ...later])).toEqual(Array.from({ length: 8 }, () => 'farm'));
    // Taken in an earlier month, activated together in this one.
    expect(why(later.map((a, i) => ({ ...a, at: new Date(T0 + i * 60_000) })))).toEqual(['farm', 'farm', 'farm', 'farm']);
    const pair = ['a', 'b'].flatMap((userId) => [0, 30].map((minutes) => act({ kind: 'activated', ref: 'offer', userId, inviterId: 'boss', played: false, minutes })));
    expect(why(pair)).toEqual([null, null, null, null]);
  });

  it('judges this month’s activations by who took the deal in an earlier one, and counts only this month', () => {
    const ring = Array.from({ length: 4 }, (_, i) => act({ kind: 'took', ref: 'offer', userId: `r${i}`, inviterId: 'boss', played: false, minutes: i }));
    const honest = act({ kind: 'took', ref: 'offer', userId: 'u1', minutes: 5 });
    const later = [...ring, honest].map((a, i) => ({ ...a, kind: 'activated' as const, at: new Date(T0 + (30 + i) * 86_400_000) }));
    const month = counts({ claimed: 0, redeemed: 5, visits: 0, repeats: 0 });
    // Days apart, the four look like anybody: only the evening they took it shows what they are.
    expect(platform.monthProof([month], later)[0]).toMatchObject({ redeemed: 5, setAside: {} });
    expect(platform.monthProof([month], later, [...ring, honest])[0]).toEqual({ ...month, redeemed: 1, tapped: 0, setAside: { farm: 4 } });
  });

  it('never goes below zero when a count was missed', () => {
    const [row] = platform.monthProof([counts({ visits: 0, repeats: 0 })], [act({ staff: true })]);
    expect(row).toMatchObject({ visits: 0, repeats: 0, tapped: 0 });
  });

  it('is written once the month is four days over, for three months back', () => {
    expect(platform.settledMonths(new Date('2027-03-03T23:59:00Z'))).toEqual(['2026-11', '2026-12', '2027-01']);
    expect(platform.settledMonths(new Date('2027-03-04T00:00:00Z'))).toEqual(['2026-12', '2027-01', '2027-02']);
    expect(platform.monthEnd('2026-12')).toBe('2027-01-01');
  });

  it('reads out only counts on record, and says when some were left out', () => {
    const base = { month: '2027-02', views: 1204, clicks: 61, claimed: 38, redeemed: 1, visits: 31, repeats: 4, tapped: 22, setAside: {} };
    expect(platform.proofSays('Look Pizza', base)).toBe('Look Pizza, February 2027: your deal was activated 1 time; 38 students took your deal; 31 visits to scan your item, 4 by someone who had been before; 1,204 times your card was shown and 61 tapped.');
    expect(platform.proofSays('Look Pizza', { ...base, redeemed: 12 })).not.toMatch(/code|counter|used|sold|sale/i);
    expect(platform.proofSays('Look Pizza', { ...base, setAside: { staff: 2, farm: 4 } })).toContain('We left out 6 that did not look like real customers.');
    expect(platform.proofSays('Look Pizza', { ...base, views: 0, clicks: 0, claimed: 0, redeemed: 0, visits: 0, repeats: 0 })).toBe('Look Pizza, February 2027: nothing to report.');
  });
});
