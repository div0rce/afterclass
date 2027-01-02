// Ride share through the real app and database (docs/RIDES.md): both switches off by default, who may ride,
// splitting an Uber, a driver's list and yes, meeting up, leaving, reports, missed rides, and what is deleted.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rides } from '@quad/core';
import { befriend, call, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const dir = mkdtempSync(path.join(tmpdir(), 'rides-'));
const turnOn = (...parts: string[]): void => {
  const file = path.join(dir, `${parts.join('-') || 'none'}.json`);
  writeFileSync(file, JSON.stringify(Object.fromEntries(parts.map((p) => [p, { enabled: true }]))));
  process.env['AFTERCLASS_GAMES_FILE'] = file;
};

let world: World;
let ana: Player;
let ben: Player;
let cat: Player;
const MIN = 60_000;
const DAY = 86_400_000;
type Page = rides.RidesResponse & { error?: { message: string; details?: { reason?: string } } };
const at = (iso: string): void => void (world.clock.now = Date.parse(iso));
const page = async (p: Player): Promise<Page> => (await call<Page>(world, p, 'GET', '/api/v1/rides')).body;
const UBER = { kind: 'uber', place: 'airport', spot: 'livingston', at: '2027-03-12T13:00', seats: 4 };
const DRIVE = { ...UBER, kind: 'drive', openTo: 'campus', car: { color: 'yellow', model: 'Honda Civic', plate: 'ABC 12D' } };
const LEAVES = '2027-03-12T18:00:00.000Z';
const post = (p: Player, over: Record<string, unknown> = {}, base: Record<string, unknown> = UBER) => call<Page>(world, p, 'POST', '/api/v1/rides', { ...base, ...over });
const join = (p: Player, id: string, body: Record<string, unknown> = {}) => call<Page>(world, p, 'POST', `/api/v1/rides/${id}/seat`, body);
const ask = (p: Player, id: string) => join(p, id, { words: rides.WORDS });
const leave = (p: Player, id: string) => call<Page>(world, p, 'DELETE', `/api/v1/rides/${id}/seat`);
const reply = (p: Player, id: string, who: Player, yes: unknown) => call<Page>(world, p, 'PUT', `/api/v1/rides/${id}/seats/${who.handle}`, { yes });
const here = (p: Player, id: string, body: Record<string, unknown> = {}) => call<Page>(world, p, 'PUT', `/api/v1/rides/${id}/here`, body);
const tell = (p: Player, id: string, who: Player) => call<Page>(world, p, 'POST', `/api/v1/rides/${id}/report`, { handle: who.handle, reason: 'abuse', note: 'Drove badly.' });
const sayYes = (p: Player) => call<Page>(world, p, 'PUT', '/api/v1/rides/driver', { words: rides.WORDS, yes: rides.CONFIRM.map((c) => c.id) });
const ride = (p: Player): Promise<string> => prisma.ride.findFirstOrThrow({ where: { hostUserId: p.userId }, orderBy: [{ createdAt: 'desc' }, { leavesAt: 'desc' }] }).then((r) => r.id);
const grown = async (...people: Player[]): Promise<void> => void (await prisma.user.updateMany({ where: { id: { in: people.map((p) => p.userId) } }, data: { phoneVerifiedAt: new Date(world.clock.now), adultAttestedAt: new Date(world.clock.now) } }));
const told = (p: Player, type: string): Promise<number> => prisma.notification.count({ where: { userId: p.userId, type } });
const why = (r: { body: Page }): string | undefined => r.body.error?.details?.reason;

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  turnOn('rides', 'drivers');
  world = await makeWorld({ at: '2027-03-10T17:00:00.000Z', sessionTtlSeconds: 365 * 24 * 60 * 60 });
  [ana, ben, cat] = [await signIn(world, 'ana'), await signIn(world, 'ben'), await signIn(world, 'cat')];
  await grown(ana, ben, cat);
});
afterEach(() => void delete process.env['AFTERCLASS_GAMES_FILE']);
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the switches', () => {
  it('answer 404 to everything while ride share is off, and to a visitor ask for a sign-in', async () => {
    await post(ana);
    const id = await ride(ana);
    expect((await call(world, null, 'GET', '/api/v1/rides')).status).toBe(401);
    turnOn();
    for (const r of [await call(world, ana, 'GET', '/api/v1/rides'), await post(ben), await join(ben, id), await leave(ana, id), await here(ana, id), await tell(ben, id, ana), await sayYes(ben), await reply(ana, id, ben, true)]) expect(r.status).toBe(404);
  });
  it('keep student drivers off on their own, also one posted before', async () => {
    await sayYes(ben);
    await post(ben, {}, DRIVE);
    const id = await ride(ben);
    expect((await page(ana)).open).toHaveLength(1);
    turnOn('rides');
    expect(await page(ana)).toMatchObject({ open: [], driver: null });
    for (const r of [await ask(ana, id), await post(cat, {}, DRIVE), await sayYes(cat)]) expect(r.status).toBe(404);
    expect((await post(ana)).status).toBe(200);
  });
});

describe('who may ride', () => {
  it('needs a phone and a word that they are 18, on every write, and sees counts alone until then', async () => {
    await post(ana);
    const id = await ride(ana);
    const dan = await signIn(world, 'dan');
    expect(await page(dan)).toMatchObject({ missing: 'age', open: [], places: [{ id: 'airport', rides: 1 }, {}, {}] });
    await prisma.user.update({ where: { id: dan.userId }, data: { adultAttestedAt: new Date() } });
    for (const r of [await join(dan, id), await post(dan), await sayYes(dan)]) expect([r.status, why(r)]).toEqual([403, 'phone']);
    await grown(dan);
    expect((await page(dan)).open).toHaveLength(1);
  });
  it('takes no address, no odd number of seats, no past and no far future', async () => {
    for (const bad of [{ place: '12 Easton Ave' }, { spot: 'my dorm' }, { at: 'noon' }, { at: '2027-03-10T12:10' }, { at: '2027-09-01T12:00' }, { seats: 1 }, { seats: 5 }, { seats: 2.5 }, { kind: 'taxi' }]) expect((await post(ana, bad)).status).toBe(422);
    expect(await prisma.ride.count()).toBe(0);
  });
});

describe('splitting an Uber', () => {
  it('is put up, joined at once, and shows its number to the people in it alone', async () => {
    expect((await post(ana)).body.mine).toMatchObject([{ mine: 'in', host: true, left: 3, gas: null, car: null, leavesAt: LEAVES }]);
    const id = await ride(ana);
    const shown = (await page(ben)).open[0]!;
    expect(shown).toMatchObject({ id, place: 'airport', spot: 'livingston', left: 3 });
    expect(shown).not.toHaveProperty('number');
    const mine = (await join(ben, id)).body.mine[0]!;
    expect(mine.number).toBe((await page(ana)).mine[0]!.number);
    expect(mine.people.map((p) => p.card.handle)).toEqual(['ana', 'ben']);
    expect(await told(ana, 'ride.joined')).toBe(1);
    expect((await join(ben, id)).status).toBe(409);
  });
  it('never fills one seat twice, however close the taps', async () => {
    await post(ana, { seats: 2 });
    const id = await ride(ana);
    const got = await Promise.all([join(ben, id), join(cat, id)]);
    expect(got.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await prisma.rideSeat.count({ where: { rideId: id, status: 'in' } })).toBe(2);
  });
  it('never puts a player in two rides within two hours, also by two taps at once', async () => {
    await post(ana);
    await post(ben, { at: '2027-03-12T14:30' });
    const [a, b] = [await ride(ana), await ride(ben)];
    const got = await Promise.all([join(cat, a), join(cat, b)]);
    expect(got.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(why(await post(cat, { at: '2027-03-12T13:30' }))).toBe('busy');
    expect((await post(cat, { at: '2027-03-12T17:00' })).status).toBe(200);
  });
  it('goes to whoever has been in it longest when the one who posted it leaves, and ends with the last', async () => {
    await post(ana);
    const id = await ride(ana);
    await join(ben, id);
    world.clock.now += MIN;
    await join(cat, id);
    expect((await leave(ana, id)).body.mine).toEqual([]);
    expect((await page(ben)).mine[0]).toMatchObject({ host: true });
    expect([await told(ben, 'ride.left'), await told(cat, 'ride.left')]).toEqual([1, 1]);
    // No penalty: the seat is there to take again.
    expect((await join(ana, id)).status).toBe(200);
    for (const p of [ana, ben, cat]) await leave(p, id);
    expect((await prisma.ride.findUniqueOrThrow({ where: { id } })).status).toBe('cancelled');
  });
  it('is hidden between two players when either blocked the other, and says nothing of why', async () => {
    await post(ana);
    const id = await ride(ana);
    await join(ben, id);
    await platformRepo.social.block('ten_rutgers', ben.userId, cat.userId, new Date());
    expect((await page(cat)).open).toEqual([]);
    expect((await join(cat, id)).status).toBe(404);
  });
});

describe('a student driving', () => {
  it('takes a yes to all four, to these words, that runs out', async () => {
    expect(why(await post(ben, {}, DRIVE))).toBe('confirm');
    expect((await call(world, ben, 'PUT', '/api/v1/rides/driver', { words: rides.WORDS, yes: ['license', 'policy', 'going'] })).status).toBe(422);
    expect((await call(world, ben, 'PUT', '/api/v1/rides/driver', { words: rides.WORDS - 1, yes: rides.CONFIRM.map((c) => c.id) })).status).toBe(409);
    expect((await sayYes(ben)).body.driver).toMatchObject({ confirmed: true });
    expect((await post(ben, {}, DRIVE)).status).toBe(200);
    world.clock.now += rides.CONFIRM_DAYS * DAY;
    expect((await page(ben)).driver).toEqual({ confirmed: false, until: null });
    expect(await prisma.rideDriver.findMany()).toMatchObject([{ userId: ben.userId, words: rides.WORDS }]);
  });
  it('has the price set by the app, whatever is sent', async () => {
    await sayYes(ben);
    await post(ben, { gas: 5000, price: 5000 }, DRIVE);
    expect((await page(ana)).open[0]).toMatchObject({ gas: rides.gasShare(22, 2) });
  });
  it('is off at night, and two a day at most', async () => {
    await sayYes(ben);
    expect((await post(ben, { at: '2027-03-12T23:00' }, DRIVE)).status).toBe(422);
    for (const [hour, status] of [['08', 200], ['12', 200], ['16', 409]] as const) expect((await post(ben, { at: `2027-03-12T${hour}:00` }, DRIVE)).status).toBe(status);
    expect((await post(ben, { at: '2027-03-13T12:00' }, DRIVE)).status).toBe(200);
  });
  it('needs a car to look for', async () => {
    await sayYes(ben);
    for (const car of [undefined, { color: 'plaid', model: 'Civic', plate: 'A1' }, { color: 'red', model: 'text me 732-555-0100!', plate: 'ABC' }]) expect((await post(ben, { car }, DRIVE)).status).toBe(422);
  });
  it('is asked after the warning, answers, and only then shows the car', async () => {
    await sayYes(ben);
    await post(ben, {}, DRIVE);
    const id = await ride(ben);
    expect([(await join(ana, id)).status, why(await join(ana, id))]).toEqual([409, 'warning']);
    expect((await ask(ana, id)).body.mine).toMatchObject([{ mine: 'asked', number: null, car: null }]);
    expect((await prisma.rideSeat.findFirstOrThrow({ where: { userId: ana.userId } })).words).toBe(rides.WORDS);
    expect((await page(ben)).mine[0]!.asks.map((a) => a.card.handle)).toEqual(['ana']);
    expect((await reply(cat, id, ana, true)).status).toBe(404);
    expect((await reply(ben, id, ana, 'sure')).status).toBe(422);
    expect((await reply(ben, id, ana, true)).status).toBe(200);
    expect((await page(ana)).mine[0]).toMatchObject({ mine: 'in', car: { plate: 'ABC12D' } });
    await ask(cat, id);
    await reply(ben, id, cat, false);
    // A no stays a no.
    expect(await page(cat)).toMatchObject({ mine: [], open: [] });
    expect(why(await ask(cat, id))).toBe('refused');
    expect([await told(ben, 'ride.asked'), await told(ana, 'ride.yes'), await told(cat, 'ride.no')]).toEqual([2, 1, 1]);
  });
  it('can be for friends and crew alone', async () => {
    await sayYes(ben);
    await post(ben, { openTo: 'friends' }, DRIVE);
    const id = await ride(ben);
    expect((await page(ana)).open).toEqual([]);
    expect((await ask(ana, id)).status).toBe(404);
    await befriend(world, ana, ben);
    expect((await page(ana)).open).toHaveLength(1);
    expect((await ask(ana, id)).status).toBe(200);
  });
  it('is called off for everybody when the driver leaves', async () => {
    await sayYes(ben);
    await post(ben, {}, DRIVE);
    const id = await ride(ben);
    await ask(ana, id);
    await reply(ben, id, ana, true);
    await ask(cat, id);
    await leave(ben, id);
    expect((await page(ana)).mine).toEqual([]);
    expect([await told(ana, 'ride.cancelled'), await told(cat, 'ride.cancelled')]).toEqual([1, 1]);
  });
});

describe('meeting up', () => {
  it('opens half an hour before, unlocks when everybody is here, and lets one say how late', async () => {
    await post(ana);
    const id = await ride(ana);
    await join(ben, id);
    expect(why(await here(ana, id))).toBe('early');
    at('2027-03-12T17:30:00.000Z');
    expect((await here(ana, id)).body.mine[0]).toMatchObject({ hereOpen: true, canGo: false });
    expect((await here(ben, id, { late: 7 })).status).toBe(422);
    await here(ben, id, { late: 5 });
    await here(ben, id, { late: 5 });
    expect(await told(ana, 'ride.late')).toBe(1);
    expect((await page(ana)).mine[0]!.people.map((p) => p.late)).toEqual([null, 5]);
    expect((await here(ben, id)).body.mine[0]).toMatchObject({ canGo: true });
    expect((await here(cat, id)).status).toBe(404);
    at('2027-03-12T19:00:00.000Z');
    expect((await here(ana, id)).status).toBe(409);
    expect((await page(ana)).mine).toEqual([]);
    await post(ana, { at: '2027-03-13T13:00' });
    expect((await page(cat)).open[0]!.people[0]).toMatchObject({ rides: 1 });
  });
  it('stops a player who twice left others waiting, for a month', async () => {
    for (const day of ['12', '13']) {
      await post(ana, { at: `2027-03-${day}T13:00` });
      const id = await ride(ana);
      await join(ben, id);
      await join(cat, id);
      at(`2027-03-${day}T17:45:00.000Z`);
      await here(ana, id);
      await here(cat, id);
      at(`2027-03-${day}T19:30:00.000Z`);
    }
    expect([(await page(ben)).missing, (await page(ana)).missing]).toEqual(['missed', null]);
    expect(why(await post(ben, { at: '2027-03-15T13:00' }))).toBe('missed');
    world.clock.now += 31 * DAY;
    expect((await page(ben)).missing).toBeNull();
  });
});

describe('a report', () => {
  const together = async (): Promise<string> => {
    await post(ben);
    const id = await ride(ben);
    await join(ana, id);
    return id;
  };
  it('hides them from each other at once and keeps them out of rides until staff say it was nothing', async () => {
    const id = await together();
    await post(ben, { at: '2027-03-14T13:00' });
    expect((await tell(cat, id, ben)).status).toBe(404);
    expect((await tell(ana, id, ana)).status).toBe(404);
    expect((await tell(ana, id, ben)).status).toBe(200);
    expect((await tell(ana, id, ben)).status).toBe(200);
    expect(await prisma.contentReport.count({ where: { targetType: 'player', targetId: ben.userId, status: 'open' } })).toBe(1);
    expect(await prisma.block.count({ where: { blockerUserId: ana.userId, blockedUserId: ben.userId } })).toBe(1);
    expect((await page(cat)).open).toEqual([]);
    expect((await join(cat, await ride(ben))).status).toBe(404);
    expect(why(await post(ben, { at: '2027-03-20T13:00' }))).toBe('paused');
    // Whoever is already in it keeps their page, so nobody is left at a curb not knowing.
    expect((await page(ana)).mine).toHaveLength(1);
    await promote(cat, 'moderator');
    const report = (await prisma.contentReport.findFirstOrThrow()).id;
    await call(world, cat, 'POST', `/api/v1/staff/reports/${report}`, { status: 'dismissed' });
    expect((await page(ben)).missing).toBeNull();
  });
  it('that staff uphold keeps them out', async () => {
    await tell(ana, await together(), ben);
    await promote(cat, 'moderator');
    await call(world, cat, 'POST', `/api/v1/staff/reports/${(await prisma.contentReport.findFirstOrThrow()).id}`, { status: 'resolved' });
    expect((await page(ben)).missing).toBe('paused');
  });
});

describe('what is kept', () => {
  it('is the car for 30 days and the ride for 180', async () => {
    await sayYes(ben);
    await post(ben, {}, DRIVE);
    const day = Date.parse(LEAVES);
    await platformRepo.rides.sweep(new Date(day + 29 * DAY));
    expect((await prisma.ride.findFirstOrThrow()).car).not.toBeNull();
    await platformRepo.rides.sweep(new Date(day + 31 * DAY));
    expect((await prisma.ride.findFirstOrThrow()).car).toBeNull();
    await platformRepo.rides.sweep(new Date(day + 181 * DAY));
    expect([await prisma.ride.count(), await prisma.rideSeat.count()]).toEqual([0, 0]);
  });
  it('leaves nobody at the curb when an account is deleted', async () => {
    await post(ana);
    const id = await ride(ana);
    await join(ben, id);
    await sayYes(ana);
    await post(ana, { at: '2027-03-14T13:00' }, DRIVE);
    const drive = await ride(ana);
    await ask(cat, drive);
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana', handle: 'ana' })).status).toBeLessThan(300);
    expect((await page(ben)).mine).toMatchObject([{ id, host: true, people: [{ card: { handle: 'ben' } }] }]);
    expect(await told(cat, 'ride.cancelled')).toBe(1);
    expect(await prisma.rideSeat.count({ where: { userId: ana.userId } })).toBe(0);
    expect(await prisma.rideDriver.count({ where: { userId: ana.userId } })).toBe(1);
  });
});
