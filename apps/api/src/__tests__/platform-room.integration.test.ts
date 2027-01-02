// The room through the real app and database (docs/ROOM.md): the starter set on first open, placing
// and moving on the grid, who may come in, stamps and the who-visited list, a loan paid from play,
// and that a room never crosses a block or a campus.
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { art, room, type feed } from '@quad/core';
import { ROOM_CATALOG, STARTER } from '../platform/catalog-room.js';
import { TENANT_ID, befriend, call, give, makeWorld, outsider, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-01-20T23:30:00.000Z'; // 6:30 PM on campus, in January

let world: World;
let ana: Player;
let ben: Player;
let cara: Player;

const PIN = 'col_test_pin';
const mine = (p: Player) => call<room.RoomView>(world, p, 'GET', '/api/v1/room');
const visit = (p: Player | null, handle: string) => call<room.RoomResponse>(world, p, 'GET', `/api/v1/rooms/${handle}`);
const put = (p: Player, itemId: string, spot: Record<string, unknown>) => call<room.Spot & { itemId: string }>(world, p, 'PUT', `/api/v1/room/placements/${itemId}`, spot);
const stamp = (p: Player, handle: string, mark: unknown) => call(world, p, 'POST', `/api/v1/rooms/${handle}/stamp`, { stamp: mark });
const entry = (p: Player, value: unknown) => call(world, p, 'PUT', '/api/v1/room/entry', { entry: value });
const own = async (p: Player, itemId: string, source = 'purchase', refId: string | null = null) => prisma.inventoryItem.create({ data: { userId: p.userId, itemId, source, refId } });
const counter = async (key: string): Promise<number> => (await prisma.dailyCounter.aggregate({ where: { metric: 'room', key }, _sum: { n: true } }))._sum.n ?? 0;
const at = (v: room.RoomView, itemId: string) => v.standing.find((s) => s.itemId === itemId);
const earn = (p: Player, delta: number, key: string, kind = 'daily.play') => platformRepo.economy.apply({ userId: p.userId, delta, kind, idempotencyKey: key });

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  await platformRepo.economy.syncCatalog(ROOM_CATALOG);
  await prisma.item.upsert({ where: { id: PIN }, create: { id: PIN, kind: 'collectible', name: 'Test pin', price: null, art: { type: 'pixels', palette: ['#ffd635'], rows: ['0'] } }, update: { status: 'active' } });
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 200 * 24 * 3600 });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  cara = await signIn(world, 'cara');
});
afterAll(async () => {
  await prisma.item.deleteMany({ where: { id: PIN } });
  await world?.app.close();
  await prisma.$disconnect();
});

describe('a campus party', () => {
  const shelf = async (p: Player): Promise<string[]> => ((await call<{ items: { id: string }[] }>(world, p, 'GET', '/api/v1/shop')).body.items ?? []).map((i) => i.id);
  let keys = 0;
  const buy = (p: Player, id: string) => call(world, p, 'POST', `/api/v1/shop/${id}/buy`, undefined, { 'idempotency-key': `party-buy-${++keys}` });

  it('is not on in January: no favor, and its pieces are not on the shelves or for sale', async () => {
    const seen = (await mine(ana)).body;
    expect(seen.own?.party).toBeUndefined();
    expect(seen.items.some((i) => i.id === 'fur_party_snowman')).toBe(false);
    expect(await shelf(ana)).not.toContain('fur_party_cake');
    await earn(ana, 1000, 'party-early');
    expect((await buy(ana, 'fur_party_cake')).status).toBe(410);
  });

  it('hands every player the favor once, says where it came from, and sells the rest only on its days', async () => {
    world.clock.now = Date.parse('2027-02-13T01:00:00.000Z'); // the evening of Feb 12 on campus
    const first = (await mine(ana)).body;
    expect(first.own?.party).toEqual({ name: 'Snow Day', until: '2027-02-14', favor: { id: 'fur_party_snowman', name: 'Indoor Snowman', given: true } });
    expect(first.items.find((i) => i.id === 'fur_party_snowman')).toMatchObject({ how: 'party', from: { name: 'Snow Day', place: '' } });
    expect(first.standing.some((s) => s.itemId === 'fur_party_snowman')).toBe(false); // theirs to place
    // Opening your own room by its username is the same opening: the favor is given there too.
    expect(((await visit(cara, 'cara')).body as room.RoomView).own?.party?.favor.given).toBe(true);
    world.clock.now = Date.parse('2027-02-14T20:00:00.000Z');
    const again = (await mine(ana)).body;
    expect(again.own?.party?.favor.given).toBe(false);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId, itemId: 'fur_party_snowman' } })).toBe(1);
    // A visitor is told nothing about the party: it is the owner's own shelf and favor.
    await befriend(world, ana, ben);
    expect(((await visit(ben, 'ana')).body as room.RoomView).own).toBeUndefined();

    expect(await shelf(ana)).toContain('fur_party_cake');
    await earn(ana, 1000, 'party-on');
    expect((await buy(ana, 'fur_party_cake')).status).toBe(201);
    expect((await buy(ana, 'fur_party_snowman')).status).toBeGreaterThanOrEqual(400); // the favor is given, never sold

    world.clock.now = Date.parse('2027-02-16T15:00:00.000Z');
    expect((await mine(ana)).body.own?.party).toBeUndefined();
    expect(await shelf(ana)).not.toContain('fur_party_punch');
    expect((await buy(ana, 'fur_party_punch')).status).toBe(410);
    expect((await mine(ana)).body.items.some((i) => i.id === 'fur_party_cake')).toBe(true); // what was bought is kept
  });
});

describe('the shop, from inside the room', () => {
  const forSale = (p: Player | null) => call<room.RoomShopResponse>(world, p, 'GET', '/api/v1/room/shop');
  const buy = (p: Player, id: string, expectedPrice: number, key: string) => call<{ balance: number }>(world, p, 'POST', `/api/v1/shop/${id}/buy`, { expectedPrice }, { 'idempotency-key': key });

  it('is only for someone signed in', async () => {
    expect((await forSale(null)).status).toBe(401);
  });

  it('shows what a room can hold and the player does not have, drawn from every side, at the price the shop charges', async () => {
    const had = (await mine(ana)).body.items.map((i) => i.id);
    const shelf = (await forSale(ana)).body.items;
    expect(shelf.length).toBeGreaterThan(20);
    expect(shelf.filter((i) => had.includes(i.id))).toEqual([]);
    for (const piece of shelf) expect(['furniture', 'wall', 'floor', 'wallpaper', 'collectible'], piece.id).toContain(piece.kind);
    expect(shelf.some((i) => i.id === PIN)).toBe(false); // a pin is scanned on campus, never sold
    const sold = new Map((await call<{ items: { id: string; price: number | null }[] }>(world, ana, 'GET', '/api/v1/shop')).body.items.map((i) => [i.id, i.price]));
    for (const piece of shelf) expect(piece.price, piece.id).toBe(sold.get(piece.id));
    for (const piece of shelf.filter((i) => i.kind === 'furniture')) expect((piece.art as art.PixelArt).turns, piece.id).toHaveLength(3);
  });

  it('sells what was tried, at the price that was shown, and the piece goes where it was tried', async () => {
    await mine(ana);
    const piece = (await forSale(ana)).body.items.find((i) => i.kind === 'furniture' && i.w === 1 && i.h === 1 && i.price > 0)!;
    // Trying is the page's own: nothing in the shop's list puts a piece in a room.
    expect((await put(ana, piece.id, { surface: 'floor', x: 3.25, y: 3 })).status).toBe(404);
    expect((await buy(ana, piece.id, piece.price, 'room-shop-poor')).body).toMatchObject({ error: { details: { reason: 'insufficient', price: piece.price } } });
    await earn(ana, piece.price + 5, 'room-shop');
    const before = (await platformRepo.economy.wallet(ana.userId)).balance;
    expect((await buy(ana, piece.id, piece.price + 1, 'room-shop-stale')).body).toMatchObject({ error: { details: { reason: 'price_changed', price: piece.price } } }); // not what it was shown at
    const bought = await buy(ana, piece.id, piece.price, 'room-shop-1');
    expect(bought.status, bought.raw).toBe(201);
    expect((await buy(ana, piece.id, piece.price, 'room-shop-1')).body.balance).toBe(before - piece.price); // the same purchase, charged once
    expect((await put(ana, piece.id, { surface: 'floor', x: 3.25, y: 3 })).status).toBe(200);
    expect(at((await mine(ana)).body, piece.id)).toMatchObject({ x: 3.25, y: 3 });
    expect((await forSale(ana)).body.items.some((i) => i.id === piece.id)).toBe(false);
  });

  it('has the party\'s pieces first while the party is on, and says when they leave', async () => {
    expect((await forSale(ana)).body.items.some((i) => i.id === 'fur_party_cake')).toBe(false);
    world.clock.now = Date.parse('2027-02-13T01:00:00.000Z');
    const shelf = (await forSale(ana)).body.items;
    const cake = shelf.find((i) => i.id === 'fur_party_cake');
    expect(Date.parse(cake?.until ?? '')).toBeGreaterThan(world.clock.now);
    const leaving = shelf.map((i) => i.until !== undefined || i.left !== undefined);
    expect(leaving.lastIndexOf(true)).toBeLessThan(leaving.indexOf(false));
    expect(shelf.some((i) => i.id === 'fur_party_snowman')).toBe(false); // the favor is given, never sold
  });
});

describe('the room kept at the end of the term', () => {
  const keptRoom = (p: Player, term: string) => call<room.RoomView>(world, p, 'GET', `/api/v1/room/kept/${term}`);

  it('is not kept before the last day of classes', async () => {
    world.clock.now = Date.parse('2027-05-02T22:00:00.000Z');
    expect((await mine(ana)).body.own?.kept).toEqual([]);
    expect((await keptRoom(ana, 'S27')).status).toBe(404);
  });

  it('is saved as it stands on May 3, once, and later changes do not touch it', async () => {
    await mine(ana);
    expect((await put(ana, 'fur_twin_xl', { surface: 'floor', x: 0.25, y: 0, turn: 1 })).status).toBe(200);
    await befriend(world, ana, ben);
    expect((await stamp(ben, 'ana', 'star')).status).toBe(201);
    world.clock.now = Date.parse('2027-05-03T16:00:00.000Z');
    const then = (await mine(ana)).body;
    expect(then.own?.kept).toEqual([{ term: 'S27', name: 'Spring 2027', day: '2027-05-03' }]);
    const stood = then.standing.map((s) => `${s.itemId}@${s.surface}:${s.x},${s.y}`).sort();

    // The room goes on changing; the kept one does not.
    expect((await put(ana, 'fur_fern', { auto: true })).status).toBe(200);
    world.clock.now = Date.parse('2027-05-20T16:00:00.000Z');
    expect((await mine(ana)).body.own?.kept).toHaveLength(1);
    const kept = await keptRoom(ana, 'S27');
    expect(kept.status, kept.raw).toBe(200);
    expect(kept.body).toMatchObject({ mine: false, keptOn: '2027-05-03', term: 'Spring 2027', owner: { handle: 'ana' } });
    expect(kept.body.own).toBeUndefined();
    expect(kept.body.standing.map((s) => `${s.itemId}@${s.surface}:${s.x},${s.y}`).sort()).toEqual(stood);
    expect(kept.body.standing.some((s) => s.itemId === 'fur_fern')).toBe(false);
    for (const piece of kept.body.items) expect(Object.keys(piece).sort(), piece.id).toEqual(['art', 'h', 'id', 'kind', 'name', 'rarity', 'w']);
    // A kept room is a picture: each piece is stored as the one side it showed, facing as it stood.
    for (const piece of kept.body.items) expect(piece.art, piece.id).not.toHaveProperty('turns');
    expect(kept.body.standing.find((s) => s.itemId === 'fur_twin_xl')).toMatchObject({ turn: 1, w: 1, h: 2 });
    expect(kept.body.items.find((i) => i.id === 'fur_twin_xl')?.art).toEqual(art.oneSide(ROOM_CATALOG.find((i) => i.id === 'fur_twin_xl')!.art as art.ItemArt, 1));
    expect(kept.body.stamps).toEqual([{ stamp: 'star', day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), by: expect.objectContaining({ handle: 'ben' }) }]);

    // It is the owner's alone, and a block made since takes that stamp off it.
    expect((await keptRoom(ben, 'S27')).status).toBe(404);
    expect((await keptRoom(ana, 'nonsense')).status).toBe(404);
    await prisma.block.create({ data: { blockerUserId: ana.userId, blockedUserId: ben.userId } });
    expect((await keptRoom(ana, 'S27')).body.stamps).toEqual([]);

    // A drawing staff removed since is not shown in the kept room either.
    await prisma.item.update({ where: { id: 'fur_twin_xl' }, data: { status: 'removed' } });
    const after = (await keptRoom(ana, 'S27')).body;
    expect(after.items.some((i) => i.id === 'fur_twin_xl')).toBe(false);
    expect(after.standing.some((p) => p.itemId === 'fur_twin_xl')).toBe(false);

    // The kept wall is rows by visitor, tied to the visitor's account: when the account goes, so does the stamp.
    const snapshot = await prisma.roomSnapshot.findFirstOrThrow({ where: { userId: ana.userId } });
    expect(await prisma.roomSnapshotStamp.count({ where: { snapshotId: snapshot.id, visitorUserId: ben.userId } })).toBe(1);
    expect(JSON.stringify(snapshot.picture)).not.toContain(ben.userId);
    const gone = await prisma.user.create({ data: { email: 'gone@rutgers.edu', status: 'active', publicHandle: 'gone', handleKey: 'gone' } });
    await prisma.roomSnapshotStamp.create({ data: { snapshotId: snapshot.id, visitorUserId: gone.id, stamp: 'star', day: '2027-05-01', at: new Date('2027-05-01T16:00:00Z') } });
    await prisma.user.delete({ where: { id: gone.id } });
    expect(await prisma.roomSnapshotStamp.count({ where: { visitorUserId: gone.id } })).toBe(0);
  });

  it('is kept by the timed pass for a player who was away, and only after the day', async () => {
    await mine(ana);
    world.clock.now = Date.parse('2027-05-02T16:00:00.000Z');
    await world.app.runEvents?.();
    expect(await prisma.roomSnapshot.count()).toBe(0);
    world.clock.now = Date.parse('2027-05-04T16:00:00.000Z');
    await world.app.runEvents?.();
    await world.app.runEvents?.();
    expect(await prisma.roomSnapshot.findMany({ select: { userId: true, term: true, day: true } })).toEqual([{ userId: ana.userId, term: 'S27', day: '2027-05-04' }]);
    // In the summer the room is still spring's, and the pass does not keep it twice.
    world.clock.now = Date.parse('2027-07-04T16:00:00.000Z');
    await world.app.runEvents?.();
    expect(await prisma.roomSnapshot.count()).toBe(1);
  });
});

describe('room of the week', () => {
  const door = (p: Player, entry: room.Entry) => call(world, p, 'PUT', '/api/v1/room/entry', { entry });
  const week = async (p: Player) => (await mine(p)).body.own?.week;
  const furnish = async (p: Player): Promise<void> => {
    await mine(p);
    for (const id of ['fur_fern', 'fur_beanbag', 'fur_floor_lamp']) {
      if (!(await prisma.inventoryItem.findFirst({ where: { userId: p.userId, itemId: id } }))) await own(p, id);
      expect((await put(p, id, { auto: true })).status, id).toBe(200);
    }
  };

  it('has every furnished room up for it, with nothing to turn on and no switch to turn it off', async () => {
    await mine(ben); // four pieces standing: too bare to be picked
    expect(await week(cara)).toBeUndefined();
    expect(await prisma.roomWeek.count()).toBe(0);
    await furnish(ana);
    expect((await mine(ana)).body.own).toMatchObject({ entry: 'friends', weekly: true, week: { card: { handle: 'ana' }, mine: true } });
    expect((await call(world, ana, 'PUT', '/api/v1/room/showcase', { on: false })).status).toBe(404);
    expect(await week(ana)).toMatchObject({ mine: true });
  });

  it('opens the picked room to the campus, stamps and all, with a block or a suspension still shutting it', async () => {
    await furnish(ana);
    expect(await week(cara)).toMatchObject({ card: { handle: 'ana' }, mine: false });
    expect(await prisma.roomWeek.count()).toBe(1);

    // Ana's door says friends only, and Cara is no friend: the week opens it.
    const inside = await visit(cara, 'ana');
    expect('closed' in inside.body).toBe(false);
    expect((await stamp(cara, 'ana', 'crown')).status).toBe(201);
    // It opens that room and no other: Ben's is friends only, as his door says.
    await mine(ben);
    expect((await visit(cara, 'ben')).body).toMatchObject({ closed: 'friends' });
    expect((await stamp(cara, 'ben', 'crown')).status).toBe(403);
    await prisma.block.create({ data: { blockerUserId: ana.userId, blockedUserId: ben.userId } });
    expect((await visit(ben, 'ana')).status).toBe(404);
    expect(await week(ben)).toBeUndefined();

    await prisma.membership.updateMany({ where: { userId: ana.userId }, data: { status: 'suspended' } });
    expect(await week(cara)).toBeUndefined();
    await prisma.membership.updateMany({ where: { userId: ana.userId }, data: { status: 'active' } });
    expect(await week(cara)).toMatchObject({ card: { handle: 'ana' } });
  });

  // The owners who are not shown. Each is never picked, and a pick already made shuts at once.
  const OUT: ReadonlyArray<readonly [string, (p: Player, out: boolean) => Promise<unknown>]> = [
    ['a door shut to everyone', (p, out) => door(p, out ? 'nobody' : 'friends')],
    ['a name kept out of the feed', (p, out) => platformRepo.feed.setHidden(p.userId, out)],
    ['said to be under 18', (p, out) => prisma.user.update({ where: { id: p.userId }, data: { minorSaidAt: out ? new Date(NOW) : null } })],
  ];
  it.each(OUT)('leaves out a room with %s, before the pick and after it', async (_why, set) => {
    await furnish(ana);
    await set(ana, true);
    expect((await mine(ana)).body.own).toMatchObject({ weekly: false });
    expect(await week(cara)).toBeUndefined();
    expect(await prisma.roomWeek.count()).toBe(0);

    await set(ana, false);
    expect(await week(cara)).toMatchObject({ card: { handle: 'ana' } });
    expect('closed' in (await visit(cara, 'ana')).body).toBe(false);

    await set(ana, true);
    expect(await week(cara)).toBeUndefined();
    expect(await week(ana)).toBeUndefined();
    expect((await visit(cara, 'ana')).body).toMatchObject({ closed: expect.stringMatching(/^(friends|nobody)$/) });
  });

  it('holds one pick for the whole week, and gives the next week to someone else', async () => {
    await furnish(ana);
    await prisma.user.update({ where: { id: ana.userId }, data: { minorSaidAt: new Date(NOW) } });
    await furnish(ben);
    expect(await week(cara)).toMatchObject({ card: { handle: 'ben' } });
    await prisma.user.update({ where: { id: ana.userId }, data: { minorSaidAt: null } });
    world.clock.now = Date.parse(NOW) + 2 * 24 * 3600_000; // Friday of the same week
    expect(await week(cara)).toMatchObject({ card: { handle: 'ben' } });
    world.clock.now = Date.parse(NOW) + 7 * 24 * 3600_000;
    expect(await week(cara)).toMatchObject({ card: { handle: 'ana' } });
    expect(await prisma.roomWeek.count()).toBe(2);
  });
});

describe('opening a room', () => {
  it('needs an account', async () => {
    expect((await mine(null as unknown as Player)).status).toBe(401);
    expect((await visit(null, 'ana')).status).toBe(401);
  });

  it('gives the starter set once: four pieces standing, the fern still to place', async () => {
    const first = await mine(ana);
    expect(first.status, first.raw).toBe(200);
    expect(first.body.mine).toBe(true);
    expect(first.body.term).toBe('Spring 2027');
    expect(first.body.layout).toEqual({ loft: false, nook: false });
    expect(first.body.sky).toMatchObject({ season: 'winter', light: 'night', weather: 'clear' });
    expect(first.body.standing.map((s) => s.itemId).sort()).toEqual(STARTER.place.map((p) => p.itemId).sort());
    expect(first.body.items.map((i) => i.id)).toEqual(expect.arrayContaining([...STARTER.grant]));
    expect(first.body.items.find((i) => i.id === 'fur_fern')).toMatchObject({ how: 'starter', got: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), w: 1, h: 1 });
    expect(first.body.own).toMatchObject({ entry: 'friends', loan: null, next: { expansion: 'loft', amount: 600 }, visitors: [] });
    // The starter layout obeys the room's own rule.
    for (const s of first.body.standing) {
      const item = first.body.items.find((i) => i.id === s.itemId);
      expect(room.spotProblem(first.body.layout, first.body.standing.filter((o) => o.itemId !== s.itemId), { kind: item!.kind, w: s.w, h: s.h }, s), s.itemId).toBeNull();
    }
    await mine(ana);
    expect(await prisma.room.count({ where: { userId: ana.userId } })).toBe(1);
    expect(await counter('opened')).toBe(1);
  });

  it('opens one room when two requests race', async () => {
    const both = await Promise.all([mine(ana), mine(ana)]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(await prisma.room.count({ where: { userId: ana.userId } })).toBe(1);
  });
});

describe('placing', () => {
  it('stands a piece on a free tile, moves it, and puts it away', async () => {
    await mine(ana);
    const placed = await put(ana, 'fur_fern', { surface: 'floor', x: 3, y: 2 });
    expect(placed.status, placed.raw).toBe(200);
    expect(at((await mine(ana)).body, 'fur_fern')).toMatchObject({ surface: 'floor', x: 3, y: 2 });
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 4, y: 4 })).status).toBe(200);
    expect(at((await mine(ana)).body, 'fur_fern')).toMatchObject({ x: 4, y: 4 });
    expect(await counter('placed')).toBe(1); // a move is not a second placement
    expect((await call(world, ana, 'DELETE', '/api/v1/room/placements/fur_fern')).status).toBe(204);
    expect(at((await mine(ana)).body, 'fur_fern')).toBeUndefined();
  });

  it('counts a room as set up at the third piece its owner stands, once, on the day they joined', async () => {
    await prisma.user.update({ where: { id: ana.userId }, data: { createdAt: new Date(Date.parse(NOW) - 2 * 86_400_000) } });
    await mine(ana);
    const again = async (p: Player, itemId: string) => {
      await call(world, p, 'DELETE', `/api/v1/room/placements/${itemId}`);
      expect((await put(p, itemId, { auto: true })).status).toBe(200);
    };
    expect((await put(ana, 'fur_fern', { auto: true })).status).toBe(200);
    await again(ana, 'fur_desk_chair');
    expect(await counter('setup')).toBe(0); // the starter pieces went up with the room: two of her own so far
    await again(ana, 'wal_whiteboard');
    expect(await counter('setup')).toBe(1);
    // Written on the campus day she joined, two days back.
    expect(new Date((await prisma.dailyCounter.findFirstOrThrow({ where: { metric: 'room', key: 'setup' } })).day).toISOString().slice(0, 10)).toBe('2027-01-18');
    await again(ana, 'fur_fern');
    expect(await counter('setup')).toBe(1);

    // A player who joined more than a week ago sets a room up without it counting.
    await prisma.user.update({ where: { id: ben.userId }, data: { createdAt: new Date(Date.parse(NOW) - 9 * 86_400_000) } });
    await mine(ben);
    await put(ben, 'fur_fern', { auto: true });
    await again(ben, 'fur_desk_chair');
    await again(ben, 'wal_whiteboard');
    expect(await counter('setup')).toBe(1);
  });

  it('shows the owner\'s Instagram on the door only when they are 18 or over', async () => {
    await mine(ana);
    await call(world, ana, 'PUT', '/api/v1/room/entry', { entry: 'campus' });
    await prisma.user.update({ where: { id: ana.userId }, data: { instagramHandle: 'ana.draws', adultAttestedAt: new Date(NOW), minorSaidAt: null } });
    expect(((await visit(ben, 'ana')).body as room.RoomView).instagram).toBe('ana.draws');
    expect((await mine(ana)).body.instagram).toBe('ana.draws');
    // A room open to the campus does not open a private profile: the handle goes to who may see the profile.
    await prisma.user.update({ where: { id: ana.userId }, data: { profileVisibility: 'private' } });
    expect(((await visit(ben, 'ana')).body as room.RoomView).instagram).toBeUndefined();
    expect((await mine(ana)).body.instagram).toBe('ana.draws');
    await prisma.user.update({ where: { id: ana.userId }, data: { profileVisibility: 'friends' } });
    expect(((await visit(ben, 'ana')).body as room.RoomView).instagram).toBeUndefined();
    await befriend(world, ana, ben);
    expect(((await visit(ben, 'ana')).body as room.RoomView).instagram).toBe('ana.draws');
    await prisma.user.update({ where: { id: ana.userId }, data: { minorSaidAt: new Date(NOW) } });
    expect(((await visit(ben, 'ana')).body as room.RoomView).instagram).toBeUndefined();
  });

  it('stands a piece on a quarter of a tile and turns it, and leaves every piece placed before where it was', async () => {
    const before = (await mine(ana)).body;
    // What stood before there were steps and turns reads as it did: on whole tiles, facing as it is sold.
    expect(before.standing.map((s) => [s.itemId, s.x, s.y, s.turn]).sort()).toEqual(STARTER.place.map((s) => [s.itemId, s.x, s.y, 0]).sort());
    expect(await prisma.roomPlacement.findMany({ where: { userId: ana.userId, OR: [{ subX: { not: 0 } }, { subY: { not: 0 } }, { turn: { not: 0 } }] } })).toEqual([]);

    const placed = await put(ana, 'fur_fern', { surface: 'floor', x: 3.25, y: 2.5 });
    expect(placed.status, placed.raw).toBe(200);
    expect(placed.body).toMatchObject({ itemId: 'fur_fern', surface: 'floor', x: 3.25, y: 2.5 });
    expect(at((await mine(ana)).body, 'fur_fern')).toMatchObject({ x: 3.25, y: 2.5, turn: 0, w: 1, h: 1 });
    // Stored as the whole tile and the quarters past it, so a row from before reads the same.
    expect(await prisma.roomPlacement.findFirst({ where: { userId: ana.userId, itemId: 'fur_fern' }, select: { x: true, y: true, subX: true, subY: true, turn: true } })).toEqual({ x: 3, y: 2, subX: 1, subY: 2, turn: 0 });

    // The bed is two tiles by one. Turned a quarter it is one by two, and holds the tiles that takes.
    expect(at(before, 'fur_twin_xl')).toMatchObject({ w: 2, h: 1 });
    const turned = await put(ana, 'fur_twin_xl', { surface: 'floor', x: 0.5, y: 0, turn: 1 });
    expect(turned.status, turned.raw).toBe(200);
    expect(turned.body).toMatchObject({ x: 0.5, y: 0, turn: 1 });
    expect(at((await mine(ana)).body, 'fur_twin_xl')).toMatchObject({ x: 0.5, y: 0, turn: 1, w: 1, h: 2 });
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 0.5, y: 1.75 })).status).toBe(409); // the foot of the bed is there now
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 1.5, y: 0 })).status).toBe(200); // and beside it is free
    // A spot that names no turn stands the piece as it is sold.
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 4, y: 4 })).status).toBe(200);
    expect((await put(ana, 'fur_twin_xl', { surface: 'floor', x: 0, y: 0 })).status).toBe(200);
    expect(at((await mine(ana)).body, 'fur_twin_xl')).toMatchObject({ x: 0, y: 0, turn: 0, w: 2, h: 1 });
    expect(await counter('placed')).toBe(1); // sliding and turning are not placements
  });

  it('hangs a wall piece on a quarter of a tile', async () => {
    expect(at((await mine(ana)).body, 'wal_whiteboard')).toMatchObject({ x: 3, y: 1 });
    const hung = await put(ana, 'wal_whiteboard', { surface: 'wall', x: 3, y: 0.75 });
    expect(hung.status, hung.raw).toBe(200);
    expect((await put(ana, 'wal_whiteboard', { surface: 'wall', x: 3.5, y: 2 })).status).toBe(200); // half under the window
    expect(at((await mine(ana)).body, 'wal_whiteboard')).toMatchObject({ surface: 'wall', x: 3.5, y: 2, turn: 0 });
    expect(await prisma.roomPlacement.findFirst({ where: { userId: ana.userId, itemId: 'wal_whiteboard' }, select: { x: true, y: true, subX: true, subY: true } })).toEqual({ x: 3, y: 2, subX: 2, subY: 0 });
  });

  it('refuses a spot between steps, a turn that is not one, a wall piece turned, and a piece a quarter into another or the wall', async () => {
    await mine(ana);
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 3.1, y: 2 })).status).toBe(422);
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 3, y: 2, turn: 4 })).status).toBe(422);
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 3, y: 2, turn: '1' })).status).toBe(422);
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 3, y: 2, turn: 1.5 })).status).toBe(422);
    expect((await put(ana, 'wal_whiteboard', { surface: 'wall', x: 3.1, y: 0 })).status).toBe(422);
    expect((await put(ana, 'wal_whiteboard', { surface: 'wall', x: 3.25, y: 0 })).status).toBe(409); // a quarter over the window
    expect((await put(ana, 'wal_whiteboard', { surface: 'wall', x: 3, y: 0, turn: 1 })).status).toBe(422); // nothing on the wall turns
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 1.75, y: 0.75 })).status).toBe(409); // a quarter of it on the bed
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 7.25, y: 0 })).status).toBe(422); // a quarter through the wall
    expect((await put(ana, 'fur_twin_xl', { surface: 'floor', x: 0, y: 4, turn: 1 })).status).toBe(422); // turned, it would run out of the room
    expect((await put(ana, 'fur_twin_xl', { surface: 'floor', x: 4.5, y: 0, turn: 3 })).status).toBe(409); // turned, it would stand in the desk
    const now = (await mine(ana)).body;
    expect(at(now, 'fur_fern')).toBeUndefined();
    expect(at(now, 'fur_twin_xl')).toMatchObject({ x: 0, y: 0, turn: 0 });
    expect(at(now, 'wal_whiteboard')).toMatchObject({ x: 3, y: 1, turn: 0 });
  });

  it('sends every side of a piece only to its owner in their own room: a visitor, the shop and the locker get the one that shows', async () => {
    const own = (await mine(ana)).body;
    const whole = own.items.find((i) => i.id === 'fur_twin_xl')!.art;
    expect(whole.type === 'pixels' ? whole.turns : null).toHaveLength(3);
    expect((await put(ana, 'fur_twin_xl', { surface: 'floor', x: 0, y: 0, turn: 1 })).status).toBe(200);
    await befriend(world, ana, ben);
    const seen = (await visit(ben, 'ana')).body as room.RoomView;
    expect(at(seen, 'fur_twin_xl')).toMatchObject({ turn: 1, w: 1, h: 2 });
    const shown = seen.items.find((i) => i.id === 'fur_twin_xl')!.art;
    expect(shown).toEqual(art.oneSide(whole, 1));
    expect(shown).not.toHaveProperty('turns');
    expect(shown).toHaveProperty('shadow'); // his room is lit too
    // Ben's own room drawn over the one he is visiting is a picture: one side of each piece too.
    await mine(ben);
    const over = ((await visit(ben, 'ana')).body as room.RoomView).building?.home;
    expect(over?.items.length).toBeGreaterThan(0);
    for (const piece of over?.items ?? []) expect(piece.art, piece.id).not.toHaveProperty('turns');

    const shop = await call<{ items: { id: string; art: art.ItemArt }[] }>(world, ana, 'GET', '/api/v1/shop');
    const sold = shop.body.items.filter((i) => i.id.startsWith('fur_'));
    expect(sold.length).toBeGreaterThan(5);
    // On a shelf it is a drawing and nothing else: no other side, no shadow for a floor, no lamp for a room.
    for (const piece of sold) for (const extra of ['turns', 'shadow', 'light']) expect(piece.art, piece.id).not.toHaveProperty(extra);
    const locker = await call<{ items: { furniture: { id: string; art: art.ItemArt }[] } }>(world, ana, 'GET', '/api/v1/locker');
    expect(locker.body.items.furniture.find((i) => i.id === 'fur_twin_xl')?.art).toEqual(art.onShelf(whole));
  });

  it('sends a room gzipped to a browser, which takes that, and says the same thing', async () => {
    const plain = (await mine(ana)).body;
    const res = await world.app.inject({ method: 'GET', url: '/api/v1/room', headers: { host: 'afterclass.localhost', cookie: ana.cookie, 'accept-encoding': 'gzip, deflate, br' } });
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(JSON.parse(gunzipSync(res.rawPayload).toString('utf8'))).toEqual(plain);
    expect(res.rawPayload.length).toBeLessThan(JSON.stringify(plain).length / 4);
  });

  it('refuses a taken tile, a spot off the grid, the wrong surface, the window, and the loft before there is one', async () => {
    await mine(ana);
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 1, y: 0 })).status).toBe(409); // under the bed
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 8, y: 0 })).status).toBe(422);
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 0, y: 5 })).status).toBe(422); // no nook yet
    expect((await put(ana, 'fur_fern', { surface: 'wall', x: 0, y: 0 })).status).toBe(422);
    expect((await put(ana, 'fur_fern', { surface: 'loft', x: 0, y: 0 })).status).toBe(409);
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 1.3, y: 0 })).status).toBe(422); // between two steps
    expect((await put(ana, 'fur_fern', { surface: 'attic', x: 0, y: 0 })).status).toBe(422);
    expect((await put(ana, 'wal_whiteboard', { surface: 'wall', x: 5, y: 1 })).status).toBe(409); // over the window
    expect((await put(ana, 'wal_whiteboard', { surface: 'wall', x: 7, y: 2 })).status).toBe(422); // two wide, one tile left
    expect(at((await mine(ana)).body, 'fur_fern')).toBeUndefined();
  });

  it('only places what the player owns', async () => {
    await mine(ana);
    expect((await put(ana, 'fur_cabinet', { surface: 'floor', x: 3, y: 3 })).status).toBe(404);
    expect((await put(ana, 'no_such_item', { auto: true })).status).toBe(404);
    await own(ana, 'fur_cabinet');
    const auto = await put(ana, 'fur_cabinet', { auto: true });
    expect(auto.status, auto.raw).toBe(200);
    expect(auto.body).toMatchObject({ surface: 'floor', x: 2, y: 0 });
  });

  it('pins a collectible to the corkboard and says where it came from', async () => {
    await mine(ana);
    const drop = await prisma.drop.create({ data: { tenantId: TENANT_ID, code: 'abcdefghjkmn', name: 'Launch week', place: 'A shop on Easton Ave', itemId: PIN, startsAt: new Date(NOW), endsAt: new Date(Date.parse(NOW) + 3600_000), createdByUserId: ana.userId } });
    await own(ana, PIN, 'reward', `drop:${drop.id}`);
    expect((await put(ana, PIN, { surface: 'floor', x: 3, y: 3 })).status).toBe(422);
    expect((await put(ana, PIN, { surface: 'board', x: 6, y: 0 })).status).toBe(422);
    expect((await put(ana, PIN, { surface: 'board', x: 2, y: 0 })).status).toBe(200);
    const seen = (await mine(ana)).body;
    expect(at(seen, PIN)).toMatchObject({ surface: 'board', x: 2 });
    expect(seen.items.find((i) => i.id === PIN)).toMatchObject({ how: 'drop', from: { name: 'Launch week', place: 'A shop on Easton Ave' } });
  });

  it('lays a floor and a wallpaper the player owns, and clears the room without losing anything', async () => {
    await mine(ana);
    expect((await call(world, ana, 'PUT', '/api/v1/room/floor', { itemId: 'flr_checker' })).status).toBe(404);
    await own(ana, 'flr_checker');
    await own(ana, 'wpr_glow_stars');
    expect((await call(world, ana, 'PUT', '/api/v1/room/floor', { itemId: 'wpr_glow_stars' })).status).toBe(404); // a wallpaper is not a floor
    expect((await call(world, ana, 'PUT', '/api/v1/room/floor', { itemId: 'flr_checker' })).status).toBe(200);
    expect((await call(world, ana, 'PUT', '/api/v1/room/wallpaper', { itemId: 'wpr_glow_stars' })).status).toBe(200);
    let seen = (await mine(ana)).body;
    expect(seen.floor).toMatchObject({ type: 'pattern', pattern: 'checker' });
    expect(seen.wallpaper).toMatchObject({ pattern: 'stars' });
    expect(seen.own).toMatchObject({ floorId: 'flr_checker', wallpaperId: 'wpr_glow_stars' });
    expect((await call(world, ana, 'PUT', '/api/v1/room/floor', { itemId: null })).status).toBe(200);
    const cleared = await call<{ cleared: number }>(world, ana, 'POST', '/api/v1/room/clear', {});
    expect(cleared.body.cleared).toBe(STARTER.place.length);
    seen = (await mine(ana)).body;
    expect(seen.standing).toEqual([]);
    expect(seen.floor).toBeNull();
    expect(seen.items.map((i) => i.id)).toEqual(expect.arrayContaining([...STARTER.grant]));
  });
});

describe('visiting', () => {
  it('lets friends in by default, and nobody else', async () => {
    await mine(ana);
    const stranger = await visit(ben, 'ana');
    expect(stranger.status).toBe(200);
    expect(stranger.body).toEqual({ closed: 'friends', owner: expect.objectContaining({ handle: 'ana' }) });
    await befriend(world, ana, ben);
    const friend = await visit(ben, 'ana');
    expect(friend.body.closed).toBeUndefined();
    const seen = friend.body as room.RoomView;
    expect(seen.mine).toBe(false);
    expect(seen.own).toBeUndefined();
    expect(seen.myStamp).toBeNull();
    // A visitor gets what stands in the room, not the owner's locker.
    expect(seen.items.map((i) => i.id).sort()).toEqual(STARTER.place.map((p) => p.itemId).sort());
    // And not when or how the owner got any of it.
    for (const piece of seen.items) expect(Object.keys(piece).sort(), piece.id).toEqual(['art', 'h', 'id', 'kind', 'name', 'rarity', 'w']);
  });

  it('follows the owner\'s setting: campus opens it, nobody shuts it, and junk is refused', async () => {
    await mine(ana);
    await befriend(world, ana, ben);
    expect((await entry(ana, 'everyone')).status).toBe(422);
    expect((await entry(ana, 'campus')).status).toBe(200);
    expect((await visit(cara, 'ana')).body.closed).toBeUndefined();
    expect((await entry(ana, 'nobody')).status).toBe(200);
    expect((await visit(ben, 'ana')).body.closed).toBe('nobody');
    expect((await visit(ana, 'ana')).body.closed).toBeUndefined();
  });

  it('says a player has not moved in, without making them a room', async () => {
    expect((await visit(ben, 'ana')).body).toMatchObject({ closed: 'empty' });
    expect(await prisma.room.count()).toBe(0);
    expect((await visit(ben, 'nobody_here')).status).toBe(404);
  });

  it('does not exist across a block or another campus', async () => {
    await mine(ana);
    await entry(ana, 'campus');
    expect((await call(world, ana, 'PUT', '/api/v1/blocks/ben')).status).toBeLessThan(300);
    expect((await visit(ben, 'ana')).status).toBe(404);
    expect((await stamp(ben, 'ana', 'star')).status).toBe(404);
    await outsider('far_away');
    expect((await visit(ana, 'far_away')).status).toBe(404);
  });

  it('shows the owner who came in, newest first, and counts a visitor once a day', async () => {
    await mine(ana);
    await entry(ana, 'campus');
    await visit(ben, 'ana');
    await visit(ben, 'ana');
    await visit(cara, 'ana');
    const seen = (await mine(ana)).body;
    expect(seen.own?.visitors.map((v) => v.card.handle).sort()).toEqual(['ben', 'cara']);
    expect(seen.own?.visitors[0]).toMatchObject({ day: '2027-01-20' });
    expect(await counter('visited')).toBe(2);
    expect((await prisma.roomVisit.findFirstOrThrow({ where: { visitorUserId: ben.userId } })).visits).toBe(2);
    // The next day, five arrivals at the same moment are still one visit that day.
    world.clock.now = Date.parse(NOW) + 24 * 3600_000;
    await Promise.all(Array.from({ length: 5 }, () => visit(ben, 'ana')));
    expect(await counter('visited')).toBe(3);
    world.clock.now = Date.parse(NOW);
    // The owner looking at their own room, and a visitor turned away, are not visits.
    await entry(ana, 'nobody');
    await visit(cara, 'ana');
    expect(await counter('visited')).toBe(3);
  });

  it('puts friends with an open door in the windows round the room, lit when they played today', async () => {
    await mine(ana);
    await mine(ben);
    expect((await mine(ana)).body.own?.neighbors).toEqual([]);
    await befriend(world, ana, ben);
    await befriend(world, ana, cara); // cara has not moved in: no window
    expect((await mine(ana)).body.own?.neighbors).toEqual([{ card: expect.objectContaining({ handle: 'ben' }), floor: 1, lit: false }]);
    await prisma.streak.upsert({ where: { userId: ben.userId }, create: { userId: ben.userId, current: 1, best: 1, lastDay: new Date('2027-01-20T00:00:00.000Z') }, update: { lastDay: new Date('2027-01-20T00:00:00.000Z') } });
    expect((await mine(ana)).body.own?.neighbors).toMatchObject([{ lit: true }]);
    // A friend's room never says who their friends are.
    expect(((await visit(ben, 'ana')).body as room.RoomView).own).toBeUndefined();
    // Yesterday is not today, and a player who asked not to be named is never lit.
    await prisma.streak.update({ where: { userId: ben.userId }, data: { lastDay: new Date('2027-01-19T00:00:00.000Z') } });
    expect((await mine(ana)).body.own?.neighbors).toMatchObject([{ lit: false }]);
    await prisma.streak.update({ where: { userId: ben.userId }, data: { lastDay: new Date('2027-01-20T00:00:00.000Z') } });
    await prisma.feedPref.upsert({ where: { userId: ben.userId }, create: { userId: ben.userId, hidden: true }, update: { hidden: true } });
    expect((await mine(ana)).body.own?.neighbors).toMatchObject([{ lit: false }]);
    // A shut door has no window, and neither does a block.
    await entry(ben, 'nobody');
    expect((await mine(ana)).body.own?.neighbors).toEqual([]);
    await entry(ben, 'friends');
    expect((await mine(ana)).body.own?.neighbors).toHaveLength(1);
    await platformRepo.social.block(TENANT_ID, ben.userId, ana.userId, new Date(NOW));
    expect((await mine(ana)).body.own?.neighbors).toEqual([]);
  });

  it('keeps each friend on one floor of the building, whoever played, came or went since', async () => {
    const dana = await signIn(world, 'dana');
    const eli = await signIn(world, 'eli');
    for (const p of [ana, ben, cara, dana, eli]) await mine(p);
    const floors = async (p: Player): Promise<Record<string, number>> => Object.fromEntries(((await mine(p)).body.own?.neighbors ?? []).map((n) => [n.card.handle, n.floor]));
    await befriend(world, ana, ben);
    world.clock.now += 60_000;
    await befriend(world, cara, ana); // who asked whom is not what orders them
    expect(await floors(ana)).toEqual({ ben: 1, cara: 2 });
    expect((await mine(ana)).body.own?.neighbors.map((n) => n.card.handle)).toEqual(['ben', 'cara']); // highest first
    // Playing lights a window. It does not move a room: the old order put whoever played first.
    world.clock.now += 24 * 3600_000;
    await prisma.streak.upsert({ where: { userId: cara.userId }, create: { userId: cara.userId, current: 1, best: 1, lastDay: new Date('2027-01-21T00:00:00.000Z') }, update: { lastDay: new Date('2027-01-21T00:00:00.000Z') } });
    expect((await mine(ana)).body.own?.neighbors).toMatchObject([{ floor: 1, lit: false }, { floor: 2, lit: true }]);
    // A newcomer takes the next floor down, and two opens at once give them one floor.
    await befriend(world, ana, dana);
    await Promise.all(Array.from({ length: 4 }, () => mine(ana)));
    expect(await floors(ana)).toEqual({ ben: 1, cara: 2, dana: 3 });
    expect(await prisma.roomFloor.count({ where: { userId: ana.userId } })).toBe(3);
    // A shut door has no window, and the floor is still theirs when it opens again.
    await entry(ben, 'nobody');
    expect(await floors(ana)).toEqual({ cara: 2, dana: 3 });
    await befriend(world, ana, eli);
    expect(await floors(ana)).toEqual({ cara: 2, dana: 3, eli: 4 });
    await entry(ben, 'friends');
    expect(await floors(ana)).toEqual({ ben: 1, cara: 2, dana: 3, eli: 4 });
    // A friend who leaves gives the floor up at once, in both buildings. Nobody else moves, and the
    // next to arrive takes it.
    expect(await floors(cara)).toEqual({ ana: 1 });
    const between = (a: Player, b: Player) => prisma.roomFloor.count({ where: { OR: [{ userId: a.userId, friendUserId: b.userId }, { userId: b.userId, friendUserId: a.userId }] } });
    expect(await between(ana, cara)).toBe(2);
    expect((await call(world, ana, 'DELETE', '/api/v1/friends/cara')).status).toBeLessThan(300);
    expect(await between(ana, cara)).toBe(0);
    expect(await floors(ana)).toEqual({ ben: 1, dana: 3, eli: 4 });
    await befriend(world, ana, cara);
    expect(await floors(ana)).toEqual({ ben: 1, cara: 2, dana: 3, eli: 4 });
    // Each player's building is their own: ben has one friend, on the floor under his.
    expect(await floors(ben)).toEqual({ ana: 1 });
    // A block ends it the same way.
    expect((await call(world, eli, 'PUT', '/api/v1/blocks/ana')).status).toBeLessThan(300);
    expect(await between(ana, eli)).toBe(0);
    expect(await floors(ana)).toEqual({ ben: 1, cara: 2, dana: 3 });
    // The floors go with either account.
    const bare = await prisma.user.create({ data: { email: 'gone@floors.example', status: 'active', publicHandle: 'gone_f', handleKey: 'gone_f' } });
    await prisma.roomFloor.create({ data: { userId: ana.userId, friendUserId: bare.id, floor: 9 } });
    await prisma.roomFloor.create({ data: { userId: bare.id, friendUserId: ana.userId, floor: 1 } });
    await prisma.user.delete({ where: { id: bare.id } });
    expect(await prisma.roomFloor.count({ where: { OR: [{ userId: bare.id }, { friendUserId: bare.id }] } })).toBe(0);
  });

  it('ends a friendship in turn with both buildings, so a floor given as two players part is not left behind', async () => {
    for (const p of [ana, ben]) await mine(p);
    const between = () => prisma.roomFloor.count({ where: { OR: [{ userId: ana.userId, friendUserId: ben.userId }, { userId: ben.userId, friendUserId: ana.userId }] } });
    const friends = () => prisma.friendship.count({ where: { status: 'accepted', OR: [{ requesterUserId: ana.userId, addresseeUserId: ben.userId }, { requesterUserId: ben.userId, addresseeUserId: ana.userId }] } });
    const waiting = async (): Promise<number> =>
      Number((await prisma.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`)[0]?.n ?? 0);
    // A building being read holds its owner's turn (`lockRoom` in @quad/db), has found the friend
    // and is about to give them a floor. The ending has to wait for it and then take the floor away:
    // before, it went ahead, and the floor written a moment later stayed until the building was next read.
    const whileGiving = async (owner: Player, friend: Player, end: () => Promise<{ status: number }>): Promise<void> => {
      await prisma.roomFloor.deleteMany({});
      let give = (): void => undefined;
      const told = new Promise<void>((done) => (give = done));
      let held = (): void => undefined;
      const holding = new Promise<void>((done) => (held = done));
      const building = prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`room:${owner.userId}`}))`;
          held();
          await told;
          await tx.roomFloor.create({ data: { userId: owner.userId, friendUserId: friend.userId, floor: 1 } });
        },
        { timeout: 20_000, maxWait: 20_000 },
      );
      await holding;
      const ending = end();
      await expect.poll(waiting, { timeout: 10_000, interval: 25 }).toBeGreaterThan(0);
      expect(await friends()).toBe(1); // still friends: nothing has been ended ahead of the building
      give();
      await building;
      expect((await ending).status).toBeLessThan(300);
      expect(await friends()).toBe(0);
      expect(await between()).toBe(0);
    };
    await befriend(world, ana, ben);
    await whileGiving(ana, ben, () => call(world, ben, 'DELETE', '/api/v1/friends/ana'));
    // The other player's building, and a block.
    await befriend(world, ana, ben);
    await whileGiving(ben, ana, () => call(world, ben, 'DELETE', '/api/v1/friends/ana'));
    await befriend(world, ben, ana);
    await whileGiving(ana, ben, () => call(world, ben, 'PUT', '/api/v1/blocks/ana'));
    // And a building opened after the ending gives nothing back.
    expect((await mine(ana)).body.own?.neighbors).toEqual([]);
    expect(await between()).toBe(0);
  });

  it('draws a friend\'s room on its floor of the visitor\'s own building, with the visitor\'s room above it', async () => {
    const dana = await signIn(world, 'dana');
    for (const p of [ana, ben, dana]) await mine(p);
    await befriend(world, ben, dana);
    world.clock.now += 60_000;
    await befriend(world, ben, ana);
    await befriend(world, ana, cara); // ana's friend, not ben's, and not moved in
    await put(ben, 'fur_fern', { surface: 'floor', x: 4, y: 4 });
    const seen = (await visit(ben, 'ana')).body as room.RoomView;
    expect(seen.mine).toBe(false);
    expect(seen.own).toBeUndefined();
    // Second to arrive in ben's building: the second floor down, however often it is opened.
    expect(seen.building?.floor).toBe(2);
    expect(((await visit(ben, 'ana')).body as room.RoomView).building?.floor).toBe(2);
    expect(seen.building?.me).toMatchObject({ handle: 'ben' });
    // The building is the visitor's: their friends by floor, never the friends of whoever they visit.
    expect(seen.building?.neighbors.map((n) => [n.card.handle, n.floor])).toEqual([['dana', 1], ['ana', 2]]);
    expect(JSON.stringify(seen.building)).not.toContain('cara');
    // The visitor's own room as it stands, to draw above: what is in it and nothing about how it was got.
    expect(seen.building?.home?.standing.map((s) => s.itemId).sort()).toEqual([...STARTER.place.map((p) => p.itemId), 'fur_fern'].sort());
    for (const piece of seen.building?.home?.items ?? []) expect(Object.keys(piece).sort(), piece.id).toEqual(['art', 'h', 'id', 'kind', 'name', 'rarity', 'w']);
    expect(Object.keys(seen.building?.home ?? {}).sort()).toEqual(['floor', 'items', 'layout', 'standing', 'wallpaper']);
    // A friend who has not moved in has a building too, with no room of their own to draw above.
    expect(((await visit(cara, 'ana')).body as room.RoomView).building).toMatchObject({ floor: 1, me: { handle: 'cara' }, home: null });
    // A room that is not on a floor of the visitor's building is drawn alone: a campus door, their
    // own room by its address, and a look by staff.
    await entry(ana, 'campus');
    expect(((await visit(dana, 'ana')).body as room.RoomView).building).toBeUndefined();
    expect(((await visit(ana, 'ana')).body as room.RoomView).building).toBeUndefined();
    expect((await mine(ana)).body.building).toBeUndefined();
    await entry(ana, 'nobody');
    await promote(dana, 'moderator');
    const look = (await visit(dana, 'ana')).body as room.RoomView;
    expect(look.closed).toBeUndefined();
    expect(look.building).toBeUndefined();
  });

  it('draws the building as the hall you say you live in, and takes it only from the campus list', async () => {
    const pick = (p: Player, hall: unknown) => call<{ hall: string }>(world, p, 'PUT', '/api/v1/room/hall', { hall });
    const first = (await mine(ana)).body;
    expect(first.own).toMatchObject({ hall: null, hallSeenBy: 'me' });
    expect(first.hall).toBeUndefined();
    const { halls } = (await call<room.HallsResponse>(world, ana, 'GET', '/api/v1/room/halls')).body;
    expect(halls.map((h) => h.id)).toEqual(expect.arrayContaining(['tinsley', 'house', 'house-brick']));
    // The list is pictures of halls by themselves: the block round one comes with the room in it.
    expect(halls.every((h) => !('around' in h.look))).toBe(true);
    expect((await call(world, null, 'GET', '/api/v1/room/halls')).status).toBe(401);
    expect((await call(world, null, 'PUT', '/api/v1/room/hall', { hall: 'tinsley' })).status).toBe(401);
    for (const junk of ['Tinsley Hall', 'nowhere', '', null, 4, ['tinsley'], '__proto__']) expect((await pick(ana, junk)).status, String(junk)).toBe(422);
    expect((await mine(ana)).body.own?.hall).toBeNull();

    expect((await pick(ana, 'tinsley')).body).toEqual({ hall: 'tinsley' });
    const lived = (await mine(ana)).body;
    expect(lived.own?.hall).toBe('tinsley');
    const { around, ...alone } = lived.hall!.look;
    expect(around!.wings.length).toBeGreaterThan(3);
    expect({ ...lived.hall, look: alone }).toEqual(halls.find((h) => h.id === 'tinsley'));
    // Rather not say: remembered, so it is not asked again, and drawn as the made-up building.
    expect((await pick(ana, 'none')).status).toBe(200);
    const quiet = (await mine(ana)).body;
    expect(quiet.own?.hall).toBe('none');
    expect(quiet.hall).toBeUndefined();
  });

  it('shows a hall to a friend of an adult and to nobody else', async () => {
    const dana = await signIn(world, 'dana');
    const settle = async (p: Player, hall: string, adult: boolean | null): Promise<void> => {
      await mine(p);
      await prisma.user.update({ where: { id: p.userId }, data: { adultAttestedAt: adult ? new Date(NOW) : null, minorSaidAt: adult === false ? new Date(NOW) : null } });
      expect((await call(world, p, 'PUT', '/api/v1/room/hall', { hall })).status).toBe(200);
    };
    const seenBy = async (p: Player | null): Promise<string | undefined> => {
      const res = await visit(p, 'ana');
      const id = (res.body as room.RoomView).hall?.id;
      if (id !== 'tinsley') expect(res.raw).not.toMatch(/tinsley/i);
      return id;
    };
    await settle(ana, 'tinsley', true);
    await settle(ben, 'pell', true);
    await mine(cara);
    await entry(ana, 'campus');
    await befriend(world, ana, ben);
    await befriend(world, ana, dana);
    expect((await mine(ana)).body.own?.hallSeenBy).toBe('friends');
    expect(await seenBy(ben)).toBe('tinsley');
    expect(await seenBy(dana)).toBe('tinsley'); // with no hall of their own too
    // Somebody let in off the campus is not a friend: their own hall, or the made-up one.
    expect(await seenBy(cara)).toBeUndefined();
    await settle(cara, 'pell', true);
    expect(await seenBy(cara)).toBe('pell');
    // An owner who said they are under 18, or has not said, is kept to themselves. A friend sees their own hall and no difference.
    for (const adult of [false, null]) {
      await settle(ana, 'tinsley', adult);
      expect((await mine(ana)).body.own).toMatchObject({ hall: 'tinsley', hallSeenBy: 'me' });
      expect((await mine(ana)).body.hall?.id).toBe('tinsley');
      expect(await seenBy(ben)).toBe('pell');
      expect(await seenBy(dana)).toBeUndefined();
    }
    // Nor is it on the page of a player, in a list of friends, or in the feed.
    await settle(ana, 'tinsley', true);
    for (const path of ['/api/v1/players/ana', '/api/v1/friends', '/api/v1/feed/mix', '/api/v1/room']) expect((await call(world, ben, 'GET', path)).raw, path).not.toMatch(/tinsley/i);
    // Staff looking in are told nothing about it.
    await settle(dana, 'none', true);
    await prisma.friendship.deleteMany({});
    await entry(ana, 'nobody');
    await promote(dana, 'moderator');
    expect(await seenBy(dana)).toBeUndefined();
  });

  it('says which doors stand in the owner\'s room, and how many wait at the window, to the owner alone', async () => {
    await call(world, ben, 'POST', '/api/v1/friends/requests', { handle: 'ana' });
    await call(world, cara, 'POST', '/api/v1/friends/requests', { handle: 'ana' });
    expect((await mine(ana)).body.own?.doors).toEqual({ whatsOn: false, home: false, requests: 2 });
    expect((await call(world, ana, 'POST', '/api/v1/friends/requests/ben/accept')).status).toBe(200);
    expect((await mine(ana)).body.own?.doors.requests).toBe(1);
    await mine(ben);
    expect((await mine(ben)).body.own?.doors.requests).toBe(0);
    expect((await visit(ben, 'ana')).raw).not.toContain('requests');
  });

  it('is a picture on a profile for whoever may come in, and looking is no visit', async () => {
    const picture = (p: Player | null) => call<room.RoomShot>(world, p, 'GET', '/api/v1/rooms/ana/picture');
    expect((await picture(null)).status).toBe(401);
    expect((await picture(ben)).status).toBe(404); // not moved in
    await mine(ana);
    expect((await picture(ana)).status).toBe(200);
    expect((await picture(ben)).status).toBe(404); // friends only, as a room starts
    await befriend(world, ana, ben);
    const seen = await picture(ben);
    expect(seen.status).toBe(200);
    expect(Object.keys(seen.body).sort()).toEqual(['room', 'sky']);
    expect(seen.raw).not.toMatch(/"(own|stamps|visitors|got|how)"/);
    expect((await picture(cara)).status).toBe(404);
    await entry(ana, 'campus');
    expect((await picture(cara)).status).toBe(200);
    await entry(ana, 'nobody');
    expect((await picture(ben)).status).toBe(404);
    expect((await mine(ana)).body.own?.visitors).toEqual([]);
    expect(await counter('visit')).toBe(0);
  });

  it('has the campus sky over it: the real light, and the weather the server holds', async () => {
    const at = async (iso: string): Promise<room.Sky> => {
      world.clock.now = Date.parse(iso);
      return (await mine(ana)).body.sky;
    };
    const noon = await at('2027-01-21T17:00:00.000Z');
    expect(noon).toMatchObject({ season: 'winter', light: 'day', weather: 'clear', white: false });
    expect(noon.sun).toBeCloseTo(0.5, 1);
    const late = await at('2027-01-22T04:00:00.000Z');
    expect(late.light).toBe('night');
    expect(late.sun).toBeUndefined();
    expect(late.moon?.phase).toBeCloseTo(0.5, 1); // full that night
  });

  it('lets staff look in without leaving a visit, and not sign the wall', async () => {
    await mine(ana);
    await promote(cara, 'moderator');
    const look = await visit(cara, 'ana');
    expect(look.body.closed).toBeUndefined();
    expect('myStamp' in look.body).toBe(false); // nothing asks them to stamp
    expect(await prisma.roomVisit.count()).toBe(0);
    expect((await stamp(cara, 'ana', 'star')).status).toBe(403);
  });
});

describe('a friend\'s room in the feed', () => {
  const rooms = async (p: Player): Promise<feed.RoomMixCard[]> => {
    const cards: feed.MixCard[] = [];
    for (let from: number | null = 0, pages = 0; from !== null && pages < 6; pages++) {
      const res: { body: feed.MixResponse } = await call<feed.MixResponse>(world, p, 'GET', `/api/v1/feed/mix?from=${from}`);
      cards.push(...res.body.cards);
      from = res.body.next;
    }
    return cards.filter((c): c is feed.RoomMixCard => c.kind === 'room');
  };

  it('is a card for a friend whose door is open, lit when they played today, by handle only', async () => {
    await mine(ana);
    await mine(ben);
    await prisma.user.update({ where: { id: ben.userId }, data: { displayName: 'Ben Real' } });
    // No friend with a room: no card. Cara is a friend who has not moved in.
    await befriend(world, ana, cara);
    expect(await rooms(ana)).toEqual([]);

    world.clock.now += 24 * 3600 * 1000;
    await befriend(world, ana, ben);
    await prisma.streak.upsert({ where: { userId: ben.userId }, create: { userId: ben.userId, current: 1, best: 1, lastDay: new Date('2027-01-21T00:00:00.000Z') }, update: { lastDay: new Date('2027-01-21T00:00:00.000Z') } });
    const cards = await rooms(ana);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ owner: { handle: 'ben' }, lit: true });
    expect(JSON.stringify(cards)).not.toContain('Ben Real');
    // The same stored slot on a reload.
    expect((await rooms(ana)).map((c) => c.id)).toEqual(cards.map((c) => c.id));
  });

  it('may be a card for any friend with an open door, also one past the last floor of the building', async () => {
    await mine(ana);
    // More friends than the building has floors, written straight to the database in the order they arrived.
    const count = room.FLOORS + 1;
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      const handle = `floor_${String(i).padStart(2, '0')}`;
      const user = await prisma.user.create({ data: { email: `${handle}@rutgers.example`, status: 'active', publicHandle: handle, handleKey: handle } });
      ids.push(user.id);
    }
    await prisma.membership.createMany({ data: ids.map((userId) => ({ tenantId: TENANT_ID, userId, role: 'participant', status: 'active' })) });
    await prisma.room.createMany({ data: ids.map((userId) => ({ userId, tenantId: TENANT_ID, term: 'S27' })) });
    for (const [i, userId] of ids.entries()) {
      await prisma.friendship.create({ data: { tenantId: TENANT_ID, requesterUserId: userId, addresseeUserId: ana.userId, status: 'accepted', updatedAt: new Date(Date.parse(NOW) + i * 1000) } });
    }
    // The last to arrive has no floor: the building is full.
    const last = ids[count - 1] ?? '';
    const building = (await mine(ana)).body.own?.neighbors ?? [];
    expect(building).toHaveLength(room.FLOORS);
    expect(building.map((n) => n.card.handle)).not.toContain(`floor_${count - 1}`);
    expect(await prisma.roomFloor.count({ where: { userId: ana.userId, friendUserId: last } })).toBe(0);
    // They are the only one who played today. Their door is still a door: the feed puts them first.
    await prisma.streak.create({ data: { userId: last, current: 1, best: 1, lastDay: new Date('2027-01-20T00:00:00.000Z') } });
    const doors = await platformRepo.rooms.doors({ tenantId: TENANT_ID, userId: ana.userId, day: '2027-01-20' });
    expect(doors).toHaveLength(count);
    expect(doors.filter((d) => d.lit).map((d) => d.userId)).toEqual([last]);
    const cards = await rooms(ana);
    expect(cards.find((c) => c.lit)).toMatchObject({ owner: { handle: `floor_${count - 1}` }, lit: true });
    // Reading the doors gives nobody a floor.
    expect(await prisma.roomFloor.count({ where: { userId: ana.userId } })).toBe(room.FLOORS);
    // A card served stays served whoever plays after it. Everyone else plays and this friend has not:
    // they are now last of the 25, and the list the card is rebuilt from still holds them.
    await prisma.streak.deleteMany({ where: { userId: last } });
    await prisma.streak.createMany({ data: ids.slice(0, count - 1).map((userId) => ({ userId, current: 1, best: 1, lastDay: new Date('2027-01-20T00:00:00.000Z') })) });
    const later = await rooms(ana);
    expect(later.map((c) => c.id)).toEqual(expect.arrayContaining(cards.map((c) => c.id)));
    expect(later.find((c) => c.owner.handle === `floor_${count - 1}`)).toMatchObject({ lit: false });
    await prisma.streak.deleteMany({ where: { userId: { in: ids } } });
    // A shut door is no door, with or without a floor.
    await prisma.room.updateMany({ where: { userId: { in: [last, ids[0] ?? ''] } }, data: { entry: 'nobody' } });
    expect((await platformRepo.rooms.doors({ tenantId: TENANT_ID, userId: ana.userId, day: '2027-01-20' })).map((d) => d.userId).sort()).toEqual(ids.slice(1, count - 1).sort());
  });

  it('never puts a friend who is hidden, under 18, suspended or behind a shut door on a card', async () => {
    await mine(ana);
    await mine(ben);
    await befriend(world, ana, ben);
    await prisma.feedPref.upsert({ where: { userId: ben.userId }, create: { userId: ben.userId, hidden: true }, update: { hidden: true } });
    expect(await rooms(ana)).toEqual([]);
    await prisma.feedPref.update({ where: { userId: ben.userId }, data: { hidden: false } });

    world.clock.now += 24 * 3600 * 1000;
    await prisma.user.update({ where: { id: ben.userId }, data: { minorSaidAt: new Date(NOW), adultAttestedAt: null } });
    expect(await rooms(ana)).toEqual([]);
    await prisma.user.update({ where: { id: ben.userId }, data: { minorSaidAt: null } });

    world.clock.now += 24 * 3600 * 1000;
    await prisma.user.update({ where: { id: ben.userId }, data: { status: 'suspended' } });
    expect(await rooms(ana)).toEqual([]);
    await prisma.user.update({ where: { id: ben.userId }, data: { status: 'active' } });

    world.clock.now += 24 * 3600 * 1000;
    await entry(ben, 'nobody');
    expect(await rooms(ana)).toEqual([]);

    // With the door open again and nothing against them, the card is back: the checks above were not luck.
    await entry(ben, 'friends');
    expect(await rooms(ana)).toHaveLength(1);
  });
});

describe('stamps', () => {
  it('takes one stamp per visitor from the fixed set, and the owner can take it down', async () => {
    await mine(ana);
    await befriend(world, ana, ben);
    expect((await stamp(ben, 'ana', 'hello there')).status).toBe(422);
    expect((await stamp(cara, 'ana', 'star')).status).toBe(403); // not a friend
    expect((await stamp(ana, 'ana', 'star')).status).toBe(409); // not your own
    expect((await stamp(ben, 'ana', 'flame')).status).toBe(201);
    expect((await stamp(ben, 'ana', 'heart')).status).toBe(409);
    expect(((await visit(ben, 'ana')).body as room.RoomView).myStamp).toBe('flame');
    expect((await mine(ana)).body.stamps).toEqual([{ stamp: 'flame', day: '2027-01-20', by: expect.objectContaining({ handle: 'ben' }) }]);
    expect(await counter('stamped')).toBe(1);
    expect((await call(world, ana, 'DELETE', '/api/v1/room/stamps/ben')).status).toBe(204);
    expect((await mine(ana)).body.stamps).toEqual([]);
  });

  it('lets the owner take down the stamp of a player who has since been suspended', async () => {
    await mine(ana);
    await befriend(world, ana, ben);
    expect((await stamp(ben, 'ana', 'bolt')).status).toBe(201);
    await prisma.membership.updateMany({ where: { userId: ben.userId }, data: { status: 'suspended' } });
    expect((await call(world, ana, 'DELETE', '/api/v1/room/stamps/ben')).status).toBe(204);
    expect(await prisma.roomStamp.count()).toBe(0);
    // A name that left no stamp is still a quiet 204, and takes nothing else down.
    expect((await stamp(cara, 'ana', 'star')).status).toBe(403);
    expect((await call(world, ana, 'DELETE', '/api/v1/room/stamps/nobody_here')).status).toBe(204);
  });

  it('tells a visitor their own stamp however full the wall is', async () => {
    await mine(ana);
    await entry(ana, 'campus');
    const crowd = Array.from({ length: 125 }, (_, i) => ({ id: `crowd_${i}`, email: `crowd_${i}@rutgers.edu`, status: 'active' }));
    await prisma.user.createMany({ data: crowd });
    const home = await prisma.room.findFirstOrThrow({ where: { userId: ana.userId } });
    await prisma.roomStamp.createMany({ data: crowd.map((u, i) => ({ roomId: home.id, visitorUserId: u.id, stamp: 'star', at: new Date(Date.parse(NOW) - (200 - i) * 60_000) })) });
    expect((await stamp(cara, 'ana', 'heart')).status).toBe(201);
    const seen = (await visit(cara, 'ana')).body as room.RoomView;
    expect(seen.stamps.length).toBeLessThanOrEqual(120);
    expect(seen.myStamp).toBe('heart');
  });

  it('hides a stamp from a viewer who has a block with whoever left it', async () => {
    await mine(ana);
    await entry(ana, 'campus');
    expect((await stamp(ben, 'ana', 'bolt')).status).toBe(201);
    expect((await call(world, cara, 'PUT', '/api/v1/blocks/ben')).status).toBeLessThan(300);
    expect(((await visit(cara, 'ana')).body as room.RoomView).stamps).toEqual([]);
    expect((await mine(ana)).body.stamps).toHaveLength(1);
  });
});

describe('loans', () => {
  it('gives the loft at once and pays it from half of what play earns, never from other tickets', async () => {
    await mine(ana);
    expect((await call(world, ana, 'POST', '/api/v1/room/loans', { expansion: 'nook' })).status).toBe(409); // the loft comes first
    expect((await call(world, ana, 'POST', '/api/v1/room/loans', { expansion: 'pool' })).status).toBe(422);
    const taken = await call<room.RoomLoan>(world, ana, 'POST', '/api/v1/room/loans', { expansion: 'loft' });
    expect(taken.status, taken.raw).toBe(201);
    expect(taken.body).toEqual({ expansion: 'loft', amount: 600, paid: 0 });
    let seen = (await mine(ana)).body;
    expect(seen.layout.loft).toBe(true);
    expect(seen.own).toMatchObject({ loan: { expansion: 'loft', amount: 600, paid: 0 }, next: null });
    expect((await put(ana, 'fur_fern', { surface: 'loft', x: 2, y: 0 })).status).toBe(422); // the deck is two tiles across
    expect((await put(ana, 'fur_fern', { surface: 'loft', x: 1, y: 4 })).status).toBe(200);
    expect((await call(world, ana, 'POST', '/api/v1/room/loans', { expansion: 'nook' })).status).toBe(409); // one loan at a time

    await give(ana, 1000); // a gift: not play, so the loan does not see it
    expect((await mine(ana)).body.own?.loan?.paid).toBe(0);
    const before = (await platformRepo.economy.wallet(ana.userId)).balance;
    const paid = await earn(ana, 31, 'day-1');
    expect(paid).toMatchObject({ kind: 'applied', delta: 31, balance: before + 31 - 15 });
    expect(await earn(ana, 31, 'day-1')).toMatchObject({ kind: 'replayed' }); // the same play pays nothing twice
    expect((await mine(ana)).body.own?.loan?.paid).toBe(15);
    const entries = await prisma.ledgerEntry.findMany({ where: { userId: ana.userId, kind: 'room.loan' } });
    expect(entries.map((e) => e.delta)).toEqual([-15]);

    // The last payment takes only what is owed, and the nook can be taken next.
    await earn(ana, 2000, 'big-day', 'quad.place');
    seen = (await mine(ana)).body;
    expect(seen.own).toMatchObject({ loan: null, next: { expansion: 'nook', amount: 1200 } });
    expect((await prisma.roomLoan.findFirstOrThrow({ where: { userId: ana.userId } }))).toMatchObject({ paid: 600 });
    const wallet = await platformRepo.economy.wallet(ana.userId);
    expect(wallet.balance).toBe(before + 31 + 2000 - 600);
    expect((await call(world, ana, 'POST', '/api/v1/room/loans', { expansion: 'loft' })).status).toBe(409);
    expect((await call(world, ana, 'POST', '/api/v1/room/loans', { expansion: 'nook' })).status).toBe(201);
    expect((await put(ana, 'fur_fern', { surface: 'floor', x: 0, y: 6 })).status).toBe(200);
  });

  it('leaves a player with no loan alone', async () => {
    await mine(ana);
    expect(await earn(ana, 30, 'd')).toMatchObject({ kind: 'applied', delta: 30, balance: 30 });
    expect(await prisma.ledgerEntry.count({ where: { kind: 'room.loan' } })).toBe(0);
  });
});

describe('an account that goes away', () => {
  it('takes its room, its stamps and its visits with it', async () => {
    await mine(ana);
    await entry(ana, 'campus');
    await stamp(ben, 'ana', 'star');
    await visit(ben, 'ana');
    await prisma.roomStamp.deleteMany({ where: { visitorUserId: ben.userId } });
    await prisma.roomVisit.deleteMany({ where: { visitorUserId: ben.userId } });
    await prisma.room.deleteMany({ where: { userId: ana.userId } });
    expect(await prisma.roomPlacement.count()).toBe(0);
  });
});
