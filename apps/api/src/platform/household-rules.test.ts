// The household's rules (docs/HOUSEHOLD.md), every number the PRD names among them: who a chore falls
// to, when it can be done, when a week is whole, the dust, the buff, settling up, and what is left of a photo.
import { describe, expect, it } from 'vitest';
import { household as rules, room } from '@quad/core';
import { PHONE_PHOTO, TELLTALES } from '../__tests__/chore-photo.js';
import { DEFAULT_REWARDS, mergeRewards } from './rewards.js';

const counts = (dealt: Map<string, string>): number[] => [...new Set(dealt.values())].map((who) => [...dealt.values()].filter((w) => w === who).length).sort();
const loose = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, who: null }));

describe('the numbers in the PRD', () => {
  it('two to eight people, eight common chores, 10 tickets for three a day, 10% for seven days, photos for seven', () => {
    expect([rules.MIN_PEOPLE, rules.MAX_PEOPLE, rules.COMMON.length, rules.WEEK_DAYS, rules.PHOTO_KEEP_DAYS]).toEqual([2, 8, 8, 7, 7]);
    expect(DEFAULT_REWARDS.household).toEqual({ chore: 10, choresPerDay: 3, buffPercent: 10, buffDays: 7 });
    expect(rules.JARS).toEqual(['food', 'bills', 'fun']);
  });
  it('an operator can change a reward, and not past what it is for', () => {
    expect(mergeRewards({ household: { chore: 5, buffPercent: 900, buffDays: 90 } }).household).toEqual({ chore: 5, choresPerDay: 3, buffPercent: 100, buffDays: 7 });
  });
});

describe('sharing chores out', () => {
  it('is fair for any household: nobody has two more than anybody else', () => {
    for (let people = 2; people <= 8; people++) {
      for (let n = 0; n <= 20; n++) {
        const c = counts(rules.deal(loose(n), 'abcdefgh'.slice(0, people).split(''), n));
        if (n >= people) expect(c).toHaveLength(people);
        if (c.length) expect(c.at(-1)! - c[0]!).toBeLessThanOrEqual(1);
      }
    }
  });
  it('turns round each week, so the same chore falls to somebody else', () => {
    const weeks = [0, 1, 2].map((w) => rules.deal(loose(3), ['a', 'b', 'c'], w).get('t0'));
    expect(weeks).toEqual(['a', 'b', 'c']);
  });
  it('leaves a turn with whoever has it, and hands out what a roommate who left had', () => {
    const dealt = rules.deal([{ id: '1', who: 'a' }, { id: '2', who: 'b' }, { id: '3', who: 'gone' }, { id: '4', who: 'gone' }], ['a', 'b']);
    expect([dealt.get('1'), dealt.get('2')]).toEqual(['a', 'b']);
    expect(counts(dealt)).toEqual([2, 2]);
  });
  it('gives somebody who just moved in a share', () => {
    expect(counts(rules.deal([1, 2, 3, 4, 5, 6].map((i) => ({ id: `${i}`, who: i % 2 ? 'a' : 'b' })), ['a', 'b', 'new']))).toEqual([2, 2, 2]);
  });
  it('shares nothing out in an empty house', () => {
    expect(rules.deal(loose(3), []).size).toBe(0);
  });
});

describe('the household’s own week', () => {
  it('is seven days from the day the list was made, whatever day that was', () => {
    expect(rules.weekOf('2027-02-03', '2027-02-09')).toBe(0);
    expect(rules.weekOf('2027-02-03', '2027-02-10')).toBe(1);
    expect(rules.weekStart('2027-02-03', 1)).toBe('2027-02-10');
  });
  it('puts each weekday in it once', () => {
    const days = [0, 1, 2, 3, 4, 5, 6].map((d) => rules.dueIn('2027-02-03', d));
    expect([...days].sort()).toEqual(['2027-02-03', '2027-02-04', '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08', '2027-02-09']);
    days.forEach((day, weekday) => expect(rules.weekdayOf(day)).toBe(weekday));
  });
  it('keeps a chore open until its own day is over, and then lets it go', () => {
    const tuesday = { day: '2027-02-09', done: false };
    expect(rules.isOpen(tuesday, '2027-02-09')).toBe(true);
    expect(rules.isOpen(tuesday, '2027-02-10')).toBe(false);
    expect(rules.slipped(tuesday, '2027-02-10')).toBe(true);
    expect(rules.slipped({ ...tuesday, done: true }, '2027-02-10')).toBe(false);
  });
  it('is whole when every chore is done, and never for a token list', () => {
    const done = { day: '2027-02-03', done: true };
    expect(rules.isWhole([done, done, done, done])).toBe(true);
    expect(rules.isWhole([done, done, done, done, { ...done, done: false }])).toBe(false);
    expect(rules.isWhole([done, done, done])).toBe(false);
    expect(rules.isWhole([])).toBe(false);
  });
});

describe('dust', () => {
  const slip = (day: string) => ({ day, done: false });
  it('gathers one step for each chore that slipped in the last seven days, three at most, and clears when the list is done', () => {
    const turns = ['2027-02-01', '2027-02-05', '2027-02-06', '2027-02-07', '2027-02-08'].map(slip);
    expect(rules.dustOf([], '2027-02-09', false)).toBe(0);
    expect(rules.dustOf(turns.slice(0, 2), '2027-02-09', false)).toBe(1);
    expect(rules.dustOf(turns, '2027-02-09', false)).toBe(3);
    expect(rules.dustOf(turns, '2027-02-09', true)).toBe(0);
    expect(rules.dustOf([slip('2027-02-09')], '2027-02-09', false)).toBe(0); // still its day
  });
});

describe('the buff', () => {
  it('comes to a tenth over any run of small plays, never rounded away and never rounded up', () => {
    let rest = 0;
    let more = 0;
    for (let i = 0; i < 30; i++) {
      const b = rules.buffOn(5, 10, rest);
      rest = b.rest;
      more += b.tickets;
    }
    expect([more, rest]).toEqual([15, 0]);
    expect(rules.buffOn(5, 10, 0)).toEqual({ tickets: 0, rest: 50 });
    expect(rules.buffOn(-50, 10, 20)).toEqual({ tickets: 0, rest: 20 });
  });
  it('is not itself play, so it is never raised by itself', () => {
    expect(room.PLAY_KINDS).not.toContain(rules.BUFF_KIND);
    expect(room.PLAY_KINDS).not.toContain(rules.CHORE_KIND);
  });
});

describe('money', () => {
  const cost = (paidBy: string, cents: number, people: string[]): rules.Cost => ({ paidBy, shares: rules.split(cents, people) });
  const settled = (net: Map<string, number>, paid: readonly rules.Payment[]): boolean => {
    const left = new Map(net);
    for (const p of paid) {
      left.set(p.from, left.get(p.from)! + p.cents);
      left.set(p.to, left.get(p.to)! - p.cents);
    }
    return [...left.values()].every((c) => c === 0);
  };

  it('splits to the cent', () => {
    const s = rules.split(1000, ['c', 'a', 'b']);
    expect(s.map((x) => x.cents)).toEqual([334, 333, 333]);
    expect(rules.split(2, ['a', 'b', 'c']).reduce((n, x) => n + x.cents, 0)).toBe(2);
  });
  it('asks for one payment where three people only look tangled', () => {
    // a paid for b, b paid the same for c: c pays a, and b is out of it.
    expect(rules.settleUp(rules.nets([cost('a', 500, ['b']), cost('b', 500, ['c'])]))).toEqual([{ from: 'c', to: 'a', cents: 500 }]);
  });
  it('finds the fewest where paying the largest first would not', () => {
    // Two closed groups: {a:+6, b:-6} hidden beside {c:+4, d:+3, e:-7}. Three payments, never four.
    const net = new Map([['a', 6], ['b', -6], ['c', 4], ['d', 3], ['e', -7]]);
    const paid = rules.settleUp(net);
    expect(paid).toHaveLength(3);
    expect(settled(net, paid)).toBe(true);
  });
  it('always settles everyone, in fewer payments than people', () => {
    let seed = 7;
    const rand = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 60; round++) {
      const people = 'abcdefgh'.slice(0, 2 + rand(7)).split('');
      const costs = Array.from({ length: 1 + rand(9) }, () => cost(people[rand(people.length)]!, 1 + rand(9000), people.filter((_, i) => i === 0 || rand(2) === 1)));
      const net = rules.nets(costs);
      expect([...net.values()].reduce((a, b) => a + b, 0)).toBe(0);
      const paid = rules.settleUp(net);
      expect(settled(net, paid)).toBe(true);
      expect(paid.length).toBeLessThan(people.length);
      expect(paid.every((p) => p.cents > 0 && p.from !== p.to)).toBe(true);
    }
  });
  it('takes whole cents between one and ten thousand dollars', () => {
    expect([1, 1_000_000].every(rules.isCents)).toBe(true);
    expect([0, -5, 1.5, 1_000_001, '5', NaN].some(rules.isCents)).toBe(false);
  });
  it('empties a jar as it is spent, and never below empty', () => {
    expect([rules.jarLevel(1000, 0), rules.jarLevel(1000, 250), rules.jarLevel(1000, 4000), rules.jarLevel(0, 0)]).toEqual([1, 0.75, 0, 0]);
  });
});

describe('things bought often', () => {
  it('come back once they were bought twice, unless they are on the list, whatever the case they were typed in', () => {
    const bought = ['Milk', 'eggs', 'milk', 'Bread', 'EGGS', 'milk ', 'soap'];
    expect(rules.boughtOften(bought, [])).toEqual(['Milk', 'eggs']);
    expect(rules.boughtOften(bought, [' MILK'])).toEqual(['eggs']);
  });
});

describe('a photo', () => {
  const file = new Uint8Array(Buffer.from(PHONE_PHOTO, 'base64'));
  const text = (b: Uint8Array): string => Buffer.from(b).toString('latin1');

  it('is kept without where it was taken, the phone, or anything after its end', () => {
    for (const t of TELLTALES) expect(text(file)).toContain(t);
    const photo = rules.cleanPhoto(file)!;
    expect([photo.width, photo.height]).toEqual([24, 16]);
    for (const t of TELLTALES) expect(text(photo.bytes)).not.toContain(t);
    expect([...photo.bytes.slice(0, 2), ...photo.bytes.slice(-2)]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
    expect(rules.cleanPhoto(photo.bytes)!.bytes).toEqual(photo.bytes); // nothing more to take off
  });
  it('is refused when it is not a whole JPEG', () => {
    expect(rules.cleanPhoto(new Uint8Array())).toBeNull();
    expect(rules.cleanPhoto(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
    const end = text(file).lastIndexOf('\xff\xd9');
    for (let n = 0; n < end; n += 7) expect(rules.cleanPhoto(file.slice(0, n)), `cut at ${n}`).toBeNull();
    expect(rules.cleanPhoto(new Uint8Array(rules.PHOTO_MAX_BYTES + 1))).toBeNull();
  });
  it('gets a fixed line, and a no is a joke', () => {
    expect(rules.verdictLine('clean', 'fridge')).toBe('That’s a clean fridge.');
    expect(rules.verdictLine('clean', null)).toBe('That’s clean.');
    expect(rules.verdictLine('joke', 'fridge')).toBe('Is that from October?');
    for (const c of rules.COMMON) expect(rules.verdictLine('clean', c.id)).not.toBe('That’s clean.');
  });
});
