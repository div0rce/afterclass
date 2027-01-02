// The Rides tab's buses, end to end (docs/BUSES.md): the answer, a break, a student's own classes, sharing a ride, the
// friends map and an arrival link, with and without a feed.
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { transit } from '@quad/core';
import { transit as t } from '@quad/core';
import { networkOf } from '@quad/config/transit';
import { TENANT_ID, befriend, call, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const Z = 'America/New_York';
const NOON = t.instant('2027-02-02', 12 * 60, Z); // a Tuesday in term
const MIN = 60_000;
const net = networkOf(TENANT_ID)!;
const LIPMAN = 'lipman:60,college:420';
const CALC = { name: 'Calc II', days: [2, 4], start: 13 * 60, end: 14 * 60 + 20, place: 'hill', room: '114' };

let world: World;
let ana: Player;
let ben: Player;
const open = async (kind: 'riders' | 'rehearsal' | null, at = NOON): Promise<void> => {
  world = await makeWorld({ at: new Date(at).toISOString(), sessionTtlSeconds: 365 * 24 * 3600, buses: { source: () => (kind ? { kind } : null) } });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
};
const get = <T>(p: Player | null, url: string) => call<T>(world, p, 'GET', `/api/v1/buses${url}`);
const now = async (p: Player | null, q: string) => (await get<transit.NowView>(p, `/now?${q}`)).body;
const send = <T>(p: Player | null, method: 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) => call<T>(world, p, method, `/api/v1/buses${url}`, payload);
const later = (ms: number): void => void (world.clock.now += ms);
const adult = (p: Player) => prisma.user.update({ where: { id: p.userId }, data: { adultAttestedAt: new Date(NOON), minorSaidAt: null } });
const minor = (p: Player) => prisma.user.update({ where: { id: p.userId }, data: { adultAttestedAt: null, ageLineAt: null } });

beforeEach(async () => {
  await reset();
  await seedWorld();
});
afterEach(async () => {
  await world.app.close();
});
afterAll(async () => {
  await reset();
});

describe('looking', () => {
  it('has no tab and no routes worth calling until the buses are switched on', async () => {
    await open(null);
    for (const url of ['', '/now', '/classes', '/map']) expect((await get(ana, url)).status, url).toBe(404);
    expect((await get<transit.GlanceView>(ana, '/glance')).body.state).toBe('off');
  });

  it('sends the map once and an answer that fits it, to anyone on campus', async () => {
    await open('rehearsal');
    const map = (await get<transit.NetworkView>(null, '?campus=rutgers')).body;
    expect(map).toMatchObject({ rehearsal: true, live: true });
    expect(map.stops).toHaveLength(net.stops.length);
    const res = await call<transit.NowView>(world, null, 'GET', `/api/v1/buses/now?campus=rutgers&at=${LIPMAN}&to=hill`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ net: map.version, state: 'go', to: { id: 'hill' } });
    expect(res.body.ways.length).toBeGreaterThan(0);
    expect(res.body.buses.length).toBeGreaterThan(20);
    expect(res.body.due[0]!.stop).toBe('lipman');
    const lines = new Set(map.lines.map((l) => l.line));
    for (const b of res.body.buses) expect(lines.has(b.line)).toBe(true);
    // Times only ever come in order: walk out, get on, get off, be there.
    for (const w of res.body.ways) {
      const at = [w.leaveAt, ...w.legs.flatMap((l) => [l.on.at, l.off.at]), w.arriveAt].map((x) => Date.parse(x));
      expect([...at].sort((a, b) => a - b), w.say).toEqual(at);
    }
  });

  it('refuses stops that are not stops, and passes over one from an old map', async () => {
    await open('riders');
    for (const at of ['lipman', 'lipman:-5', 'lipman:4000', 'lipman:1.5', Array.from({ length: 9 }, () => 'lipman:60').join(',')]) expect((await get(ana, `/now?at=${at}`)).status, at).toBe(422);
    expect((await now(ana, 'at=gone:60,lipman:60&to=hill')).ways.length).toBeGreaterThan(0);
  });

  it('works on how often each line runs when there is no feed at all', async () => {
    await open('riders');
    const answer = await now(ana, `at=${LIPMAN}&to=hill`);
    expect(answer.ways[0]).toMatchObject({ sure: 'About when one comes' });
    expect(answer.buses).toEqual([]);
    world.clock.now = t.instant('2027-02-04', 4 * 60, Z); // Thursday, 4 AM
    expect(await now(ana, `at=${LIPMAN}&to=hill`)).toMatchObject({ state: 'none', ways: [], due: [] });
  });
});

describe('a break', () => {
  it('with nothing tracking the bus, is believed for a while and then is not', async () => {
    await open('riders', t.instant('2027-02-02', 19 * 60 + 30, Z));
    expect((await send(null, 'POST', '/breaks', { line: 'rexb', stop: 'lipman' })).status).toBe(401);
    expect((await send(ana, 'POST', '/breaks', { line: 'rexb', stop: 'casc' })).status).toBe(422);
    expect((await send(ana, 'POST', '/breaks', { line: 'rexb', stop: 'lipman' })).status).toBe(204);
    const seen = await now(ben, `at=${LIPMAN}&to=hill`);
    expect(seen.breaks).toMatchObject([{ stop: 'lipman', name: 'Lipman Hall', sign: { name: 'REXB' } }]);
    expect(seen.due.find((d) => d.sign.name === 'REXB')).toMatchObject({ rest: true });
    expect(JSON.stringify(seen)).not.toContain('ana');
    later(t.SAID_MS + 1000);
    expect((await now(ben, `at=${LIPMAN}&to=hill`)).breaks).toEqual([]);
  });

  it('with the bus on the map, is refused while it drives and cleared when it drives off', async () => {
    await open('rehearsal');
    const look = async (): Promise<readonly transit.BusView[]> => {
      await world.app.runBuses!();
      return (await now(ana, '')).buses;
    };
    await look();
    for (let i = 0; i < 9; i++) {
      later(10_000);
      await look();
    }
    const buses = await look();
    const driving = buses.find((b) => !b.canReport && !b.restSince)!;
    expect((await send(ana, 'POST', '/breaks', { bus: driving.id })).body).toMatchObject({ error: { details: { reason: 'moving' } } });
    expect((await send(ana, 'POST', '/breaks', { line: 'rexb', stop: 'lipman' })).body).toMatchObject({ error: { details: { reason: 'tracked' } } });
    expect((await send(ana, 'POST', '/breaks', { bus: 'nobody' })).status).toBe(404);
    const standing = buses.find((b) => b.canReport)!;
    expect((await send(ana, 'POST', '/breaks', { bus: standing.id })).status).toBe(204);
    expect((await now(ben, '')).buses.find((b) => b.id === standing.id)!.restSince).not.toBeNull();
    let after: transit.BusView | undefined;
    for (let i = 0; i < 90 && (!after || after.restSince); i++) {
      later(10_000);
      after = (await look()).find((b) => b.id === standing.id);
    }
    expect(after).toMatchObject({ restSince: null });
  });
});

describe('a class schedule', () => {
  const put = (p: Player, classes: unknown) => send<transit.ClassesView>(p, 'PUT', '/classes', { classes });
  it('says when to leave for the next class, and is nobody else’s to see', async () => {
    await open('riders');
    expect((await put(ana, [CALC])).body).toEqual({ classes: [CALC], until: '2027-08-19' });
    const answer = await now(ana, `at=${LIPMAN}`);
    expect(answer).toMatchObject({ state: 'class', to: { id: 'hill' }, klass: { name: 'Calc II', room: '114', startsAt: new Date(NOON + 60 * MIN).toISOString() }, lateMin: 0 });
    expect(Date.parse(answer.ways[0]!.leaveAt)).toBeGreaterThan(NOON);
    expect(Date.parse(answer.ways[0]!.lateAt)).toBeLessThanOrEqual(NOON + 58 * MIN);
    const glance = (await get<transit.GlanceView>(ana, `/glance?at=${LIPMAN}`)).body;
    expect(glance).toMatchObject({ state: 'class', to: 'Calc II', leaveAt: answer.ways[0]!.leaveAt, say: answer.ways[0]!.say });
    expect((await now(ben, `at=${LIPMAN}`)).state).toBe('quiet');
    expect((await get<transit.ClassesView>(ben, '/classes')).body).toEqual({ classes: [], until: null });
    expect((await get(null, '/classes')).status).toBe(401);
    // Too late for it: it says by how much, and how to get there soonest.
    later(50 * MIN);
    expect((await now(ana, `at=${LIPMAN}`)).lateMin).toBeGreaterThan(3);
    // Somewhere else asked for wins over the class.
    expect((await now(ana, `at=${LIPMAN}&to=casc`)).state).toBe('go');
  });

  it('is read out of pasted text without being kept, then forgotten on request and when the term ends', async () => {
    await open('riders');
    const read = await send<transit.ClassesView>(ana, 'POST', '/classes/read', { text: 'Calculus II\nTTh 1:00 PM - 2:20 PM\nHill Center 114' });
    expect(read.body.classes).toMatchObject([{ days: [2, 4], start: 780, place: 'hill' }]);
    expect(await prisma.classSchedule.count()).toBe(0);
    expect((await put(ana, [{ ...CALC, place: 'nowhere' }])).status).toBe(422);
    await put(ana, [CALC]);
    await send(ana, 'DELETE', '/classes');
    expect(await prisma.classSchedule.count()).toBe(0);
    await put(ana, [CALC]);
    await world.app.runEvents!();
    expect(await prisma.classSchedule.count()).toBe(1);
    world.clock.now = Date.parse('2027-09-02T12:00:00Z');
    await world.app.runEvents!();
    expect(await prisma.classSchedule.count()).toBe(0);
  });

  it('sent over winter break is for the spring', async () => {
    await open('riders', Date.parse('2027-01-02T17:00:00Z'));
    expect((await put(ana, [CALC])).body.until).toBe('2027-08-19');
  });
});

describe('sharing a ride', () => {
  const track = t.lay(net.lines.find((l) => l.id === 'lx')!, new Map(net.stops.map((s) => [s.id, s])));
  const point = (m: number) => {
    const [lat, lon] = t.pointAt(track, m);
    return { points: [{ lat, lon, at: new Date(world.clock.now).toISOString(), heading: t.headingAt(track, m) }] };
  };
  it('puts the bus on everyone’s map with nobody’s name, and stores nothing', async () => {
    await open('riders');
    expect((await send(ana, 'POST', '/rides', { line: 'nope' })).status).toBe(422);
    const { id } = (await send<transit.RideView>(ana, 'POST', '/rides', { line: 'lx' })).body;
    let view: transit.RideView | undefined;
    for (let m = 0; m <= 600; m += 80) {
      view = (await send<transit.RideView>(ana, 'POST', `/rides/${id}/points`, point(m))).body;
      later(10_000);
    }
    const seen = await now(ben, '');
    expect(seen.buses).toMatchObject([{ id: view!.bus, line: 'lx', riders: true }]);
    for (const secret of [id, ana.userId, 'ana']) expect(JSON.stringify(seen)).not.toContain(secret);
    expect((await send(ana, 'POST', `/rides/${id}/points`, { points: [{ lat: 'x' }] })).status).toBe(422);
    expect((await send(ana, 'DELETE', `/rides/${id}`)).status).toBe(204);
    expect((await send(ana, 'POST', `/rides/${id}/points`, point(700))).status).toBe(404);
    await world.app.close();
    const kept = await prisma.busPace.findMany();
    expect(JSON.stringify(kept)).not.toContain(ana.userId);
  });
});

describe('friends on the map', () => {
  const join = (p: Player, over: object = {}) => send<transit.FriendsView>(p, 'PUT', '/map', { for: 'hour', ...over });
  const spot = (p: Player, s: unknown, zone: unknown = 'Busch') => send(p, 'POST', '/map/spot', { spot: s, zone });
  const seen = async (p: Player) => (await get<transit.FriendsView>(p, '/map')).body.friends.map((f) => [f.player.handle, f.spot, f.zone]);

  it('shows a friend’s spot to friends, for as long as they said, and nothing before or after', async () => {
    await open('riders');
    await Promise.all([adult(ana), adult(ben)]);
    const cat = await signIn(world, 'cat');
    await adult(cat);
    await befriend(world, ana, ben);
    expect((await spot(ana, 'hill')).status).toBe(409);
    expect((await join(ana)).body.me).toEqual({ until: new Date(NOON + 60 * MIN).toISOString(), only: null });
    expect(await seen(ben)).toEqual([]);
    expect((await spot(ana, 'hill')).status).toBe(204);
    expect(await seen(ben)).toEqual([['ana', 'hill', 'Busch']]);
    expect(await seen(cat)).toEqual([]);
    expect(await seen(ana)).toEqual([]);
    later(31 * MIN);
    expect(await seen(ben)).toEqual([]);
    await spot(ana, null, 'Livingston');
    expect(await seen(ben)).toEqual([['ana', null, 'Livingston']]);
    later(30 * MIN);
    expect((await spot(ana, 'hill')).status).toBe(409);
    expect(await seen(ben)).toEqual([]);
    await world.app.runEvents!();
    expect(await prisma.mapSpot.count()).toBe(0);
  });

  it('never says which home somebody is at, whatever the phone sends', async () => {
    await open('riders');
    await Promise.all([adult(ana), adult(ben)]);
    await befriend(world, ana, ben);
    await join(ana);
    const home = net.places.find((p) => p.kind === 'home')!;
    await spot(ana, home.id, home.zone);
    expect(await seen(ben)).toEqual([['ana', null, home.zone]]);
    expect((await spot(ana, null, 'Ana’s place')).status).toBe(422);
  });

  it('is for the friends picked, ends with the friendship, and is off until 18', async () => {
    await open('riders');
    await minor(ana);
    expect((await join(ana)).body).toMatchObject({ error: { details: { reason: 'age' } } });
    expect((await get<transit.FriendsView>(ana, '/map')).body).toEqual({ me: null, needs: 'age', friends: [] });
    await Promise.all([adult(ana), adult(ben)]);
    const cat = await signIn(world, 'cat');
    await adult(cat);
    await befriend(world, ana, ben);
    expect((await join(ana, { only: ['cat'] })).status).toBe(422);
    await befriend(world, ana, cat);
    expect((await join(ana, { only: ['cat'], for: 'tonight' })).body.me).toEqual({ until: new Date(t.instant('2027-02-03', 180, Z)).toISOString(), only: ['cat'] });
    await spot(ana, 'hill');
    expect(await seen(cat)).toHaveLength(1);
    expect(await seen(ben)).toHaveLength(0);
    await call(world, cat, 'PUT', '/api/v1/blocks/ana');
    expect(await seen(cat)).toHaveLength(0);
    await send(ana, 'DELETE', '/map');
    expect(await prisma.mapSpot.count()).toBe(0);
  });
});

describe('an arrival link', () => {
  const make = (p: Player, to = 'hill') => send<transit.EtaMade>(p, 'POST', '/eta', { at: LIPMAN, to });
  const see = (code: string) => call<transit.EtaView>(world, null, 'GET', `/api/v1/buses/eta/${code}`);
  it('opens for anyone who has it, says when and never where, and is over when they say or an hour after', async () => {
    await open('riders');
    const { code, url, arriveAt } = (await make(ana)).body;
    expect(url).toMatch(new RegExp(`/eta/${code}$`));
    const view = await see(code);
    expect(view.body).toMatchObject({ who: 'ana', state: 'going', arriveAt });
    expect(view.raw).not.toMatch(/lat|lon|Lipman|lipman/);
    expect((await send(ben, 'PUT', `/eta/${code}`, { arriveAt: new Date(NOON + 5 * MIN).toISOString() })).status).toBe(404);
    expect((await send(ana, 'PUT', `/eta/${code}`, { arriveAt: new Date(NOON + 5 * MIN).toISOString() })).status).toBe(204);
    expect((await see(code)).body.arriveAt).toBe(new Date(NOON + 5 * MIN).toISOString());
    later(6 * MIN);
    expect((await see(code)).body.state).toBe('there');
    const second = (await make(ana)).body.code;
    expect((await see(code)).status).toBe(404);
    await send(ana, 'DELETE', '/eta');
    expect((await see(second)).body.state).toBe('over');
    later(61 * MIN);
    expect((await see(second)).status).toBe(404);
    await world.app.runEvents!();
    expect(await prisma.etaLink.count()).toBe(0);
  });
  it('names only the part of campus when it is a home', async () => {
    await open('riders');
    const home = net.places.find((p) => p.kind === 'home' && p.zone === 'Busch')!;
    expect((await see((await make(ana, home.id)).body.code)).body.to).toBe('Busch');
  });
});

describe('deleting an account and the staff’s numbers', () => {
  it('takes the classes, the spot and the link with it', async () => {
    await open('riders');
    await adult(ana);
    await send(ana, 'PUT', '/classes', { classes: [CALC] });
    await send(ana, 'PUT', '/map', { for: 'hour' });
    const { code } = (await send<transit.EtaMade>(ana, 'POST', '/eta', { at: LIPMAN, to: 'hill' })).body;
    expect((await call(world, ana, 'DELETE', '/api/v1/account', { confirm: 'ana' })).status).toBeLessThan(300);
    expect(await prisma.classSchedule.count() + await prisma.mapSpot.count() + await prisma.etaLink.count()).toBe(0);
    expect((await get(null, `/eta/${code}`)).status).toBe(404);
  });
  it('adds guesses up by day, for staff only', async () => {
    await open('riders');
    const row = { day: '2027-02-02', ahead: 5, n: 10, close: 9, offSecs: 400, lateSecs: -30 };
    await platformRepo.buses.addScores(TENANT_ID, [row]);
    await platformRepo.buses.addScores(TENANT_ID, [row]);
    expect((await get(ana, '/score')).status).toBe(403);
    await promote(ana, 'admin');
    expect((await get(ana, '/score')).body).toEqual({ days: [{ ...row, n: 20, close: 18, offSecs: 800, lateSecs: -60 }] });
  });
});
