// The rules of ride share (docs/RIDES.md): the gas, who may drive when, when a group can go, and what one
// reader's page leaves out.
import { describe, expect, it } from 'vitest';
import { platform, rides } from '@quad/core';
import { placesOf } from '@quad/config/rides';
import { listTenants } from '@quad/config';
import type { CardRow, RideRow } from '@quad/db';
import { ridesView, type Around } from './rides.js';

const NY = 'America/New_York';
const NOW = new Date('2027-03-10T17:00:00.000Z'); // Wednesday noon in New York
const at = (ms: number): Date => new Date(NOW.getTime() + ms);
const [MIN, HOUR] = [60_000, 3_600_000];

describe('the gas', () => {
  it('is split with the driver and rounded down, so nobody earns by driving', () => {
    expect(rides.gasShare(22, 4)).toBe(123);
    expect(rides.gasShare(22, 3)).toBe(165);
    for (const t of listTenants()) for (const p of placesOf(t.id)) for (let n = 2; n <= rides.PEOPLE.drive.max; n += 1) expect(rides.gasShare(p.miles, n) * (n - 1)).toBeLessThan(p.miles * rides.CENTS_A_MILE);
  });
  it('is never the whole tank for a driver alone', () => {
    expect(rides.gasShare(22, 1)).toBe(rides.gasShare(22, 2));
  });
});

describe('when a ride can leave', () => {
  it('is at least half an hour off and at most 90 days', () => {
    expect(rides.whyNot('uber', at(29 * MIN), NOW, NY)).toMatch(/30 minutes/);
    expect(rides.whyNot('uber', at(30 * MIN), NOW, NY)).toBeNull();
    expect(rides.whyNot('uber', at(91 * 24 * HOUR), NOW, NY)).toMatch(/90 days/);
  });
  it('is not at night for a student driver, on the campus clock, and is for an Uber', () => {
    const night = ['2027-03-11T04:00:00Z', '2027-03-11T09:59:00Z'].map((s) => new Date(s)); // 11 PM, 4:59 AM
    const day = ['2027-03-11T03:59:00Z', '2027-03-11T10:00:00Z'].map((s) => new Date(s)); // 10:59 PM, 5 AM
    for (const t of night) expect([rides.whyNot('drive', t, NOW, NY), rides.whyNot('uber', t, NOW, NY)]).toEqual(['Student driving is off from 11 PM to 5 AM.', null]);
    for (const t of day) expect(rides.whyNot('drive', t, NOW, NY)).toBeNull();
  });
});

describe('going', () => {
  const s = (...here: boolean[]) => here.map((h) => ({ here: h }));
  it('waits for everybody until five minutes past, then goes with two', () => {
    expect(rides.canGo(s(true, true), at(10 * MIN), NOW)).toBe(true);
    expect(rides.canGo(s(true, true, false), at(0), NOW)).toBe(false);
    expect(rides.canGo(s(true, true, false), at(-5 * MIN), NOW)).toBe(true);
    expect(rides.canGo(s(true, false), at(-30 * MIN), NOW)).toBe(false);
    expect(rides.canGo(s(true), at(0), NOW)).toBe(false);
  });
  it('tells a rider alone about the train two hours before, not earlier', () => {
    expect([rides.stillAlone(1, at(2 * HOUR), NOW), rides.stillAlone(1, at(2 * HOUR + 1), NOW), rides.stillAlone(2, at(HOUR), NOW)]).toEqual([true, false, false]);
  });
  it('gives no two rides at a spot one number', () => {
    const taken = new Set(Array.from({ length: 89 }, (_, i) => i + 10));
    expect(rides.pickNumber(taken, () => 0)).toBe(99);
    for (const roll of [0, 0.5, 0.999_999]) expect(String(rides.pickNumber(new Set(), () => roll))).toMatch(/^[1-9]\d$/);
  });
});

describe('a driver', () => {
  it('says yes to each of the four, by name', () => {
    const all = rides.CONFIRM.map((c) => c.id);
    expect(rides.confirmsAll(all)).toBe(true);
    for (const id of all) expect(rides.confirmsAll(all.filter((x) => x !== id))).toBe(false);
    for (const junk of [true, 'all', null, { length: 4 }]) expect(rides.confirmsAll(junk)).toBe(false);
  });
  it('cannot change the words without a new number for them', () => {
    // Changing either text means raising WORDS, so nobody's old yes covers it. Then change this line too.
    const said = [rides.WARNING, ...rides.CONFIRM.map((c) => c.text)].join('|');
    let hash = 0;
    for (const c of said) hash = (hash * 31 + c.codePointAt(0)!) | 0;
    expect([rides.WORDS, hash]).toEqual([1, -1_921_930_293]);
  });
  it('has a car somebody can find, and no message in it', () => {
    expect(rides.readCar({ color: 'yellow', model: ' Honda   Civic ', plate: 'abc-12d' })).toEqual({ color: 'yellow', model: 'Honda Civic', plate: 'ABC12D' });
    for (const bad of [{ color: 'plaid', model: 'Civic', plate: 'A1' }, { color: 'red', model: 'text me @ab', plate: 'A1B' }, { color: 'red', model: 'Civic', plate: '' }, { color: 'red', model: 'Civic', plate: 'TOOLONG99' }, null]) expect(rides.readCar(bad)).toBeNull();
  });
});

describe('one reader’s page', () => {
  const card = (handle: string) => ({ userId: handle, handle, look: [], displayName: null, frame: null, title: null, guild: null }) as unknown as CardRow;
  const cards = new Map(['ana', 'ben', 'cat', 'dan'].map((h) => [h, card(h)]));
  const seat = (userId: string, status = 'in', hereAt: Date | null = null) => ({ userId, status, at: NOW, lateMin: null, hereAt });
  const ride = (over: Partial<RideRow> = {}): RideRow => ({
    id: 'r1', tenantId: 'ten_rutgers', hostUserId: 'ben', kind: 'drive', place: 'airport', spot: 'livingston', leavesAt: at(24 * HOUR), seats: 4, openTo: 'campus', number: 27,
    car: { color: 'yellow', model: 'Civic', plate: 'ABC123' }, status: 'live', riders: [seat('ben'), seat('cat')], ...over,
  });
  const view = (rows: RideRow[], around: Partial<Around> = {}, over: Partial<Parameters<typeof ridesView>[1]> = {}) =>
    ridesView({ rides: rows, blocked: new Set(), out: new Set(), crew: new Set(), friends: new Set(), ...around }, { tenantId: 'ten_rutgers', zone: NY, userId: 'ana', now: NOW, cards, turnedUp: new Map([['ben', 3]]), missing: null, driver: { confirmed: false, until: null }, ...over });
  const count = (v: rides.RidesResponse) => v.places.find((p) => p.id === 'airport')!.rides;

  it('shows a ride with its people and the gas with the reader in it, and keeps back the number, the car and who asked', () => {
    const v = view([ride({ riders: [seat('ben'), seat('cat'), seat('dan', 'asked')] })]);
    expect(v.open).toMatchObject([{ left: 2, gas: 165, people: [{ host: true, rides: 3 }, { host: false }] }]);
    expect(JSON.stringify(v)).not.toMatch(/ABC123|Civic|"number"|dan/);
    expect(count(v)).toBe(1);
  });
  it('leaves out a ride that is full, gone, blocked, paused, for friends, or a no already', () => {
    const gone: Array<[RideRow, Partial<Around>?]> = [
      [ride({ seats: 2 })], [ride({ leavesAt: at(-MIN) })], [ride(), { blocked: new Set(['cat']) }], [ride(), { out: new Set(['ben']) }],
      [ride({ openTo: 'friends' })], [ride({ riders: [seat('ben'), seat('ana', 'refused')] })], [ride({ riders: [seat('cat')] })],
    ];
    for (const [r, around] of gone) expect([view([r], around).open, count(view([r], around))]).toEqual([[], 0]);
    for (const around of [{ friends: new Set(['ben']) }, { crew: new Set(['ben']) }]) expect(view([ride({ openTo: 'friends' })], around).open).toHaveLength(1);
  });
  it('has no student driver in it while they are switched off', () => {
    expect(view([ride()], {}, { driver: null })).toMatchObject({ open: [], driver: null });
    expect(view([ride({ kind: 'uber', car: null })], {}, { driver: null }).open).toMatchObject([{ gas: null }]);
  });
  it('says how many go and not who, to somebody who can’t ride yet', () => {
    const v = view([ride()], {}, { missing: 'phone' });
    expect([v.open, count(v)]).toEqual([[], 1]);
    expect(JSON.stringify(v)).not.toMatch(/ben|cat/);
  });
  it('gives the number and the car to people in it, and not to one still asking', () => {
    expect(view([ride({ riders: [seat('ben'), seat('ana')] })]).mine).toMatchObject([{ mine: 'in', number: 27, car: { plate: 'ABC123' }, gas: 247, asks: [] }]);
    expect(view([ride({ riders: [seat('ben'), seat('ana', 'asked')] })]).mine).toMatchObject([{ mine: 'asked', number: null, car: null, canGo: false }]);
  });
  it('shows the driver alone who asked', () => {
    const asked = ride({ riders: [seat('ben'), seat('ana'), seat('dan', 'asked')] });
    expect(view([asked], {}, { userId: 'ben' }).mine[0]!.asks.map((a) => a.card.handle)).toEqual(['dan']);
    expect(view([asked]).mine[0]!.asks).toEqual([]);
  });
  it('keeps a ride the reader is in even after a block', () => {
    expect(view([ride({ riders: [seat('ben'), seat('ana')] })], { blocked: new Set(['ben']) }).mine).toHaveLength(1);
  });
  it('sorts rides into the campus’s days', () => {
    expect(rides.byDay([{ leavesAt: '2027-03-13T04:30:00.000Z' }, { leavesAt: '2027-03-12T18:00:00.000Z' }, { leavesAt: '2027-03-13T18:00:00.000Z' }], NY).map((d) => [d.day, d.rides.length])).toEqual([['2027-03-12', 2], ['2027-03-13', 1]]);
  });
});

it('reads in the inbox, every kind of it, leading to ride share', () => {
  for (const kind of ['asked', 'yes', 'no', 'joined', 'left', 'cancelled', 'late']) {
    const line = platform.inboxLine(`ride.${kind}`, { handle: 'ana', place: 'airport', minutes: 5 });
    expect(line).toMatchObject({ room: 'rides', href: '/rides/share' });
    expect(line.text).toContain('the airport');
  }
});
