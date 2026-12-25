// Tap drops, rotating codes, rare colours, seasons and The Hunt through the real app and database
// (docs/DROPS.md §8 to §11). No real tag exists in a test, so taps are signed here with the same keys
// a tag would be written with.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { drops, type feed } from '@quad/core';
import { rotatingCode, signTap, tagKeys } from '../platform/drop-tags.js';
import { TENANT_ID, call, makeWorld, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

// A Monday, 10:00 on the campus clock.
const NOW = '2027-02-15T15:00:00.000Z';
const HOUR = 3600_000;
const MINUTE = 60_000;
const at = (hours: number): string => new Date(Date.parse(NOW) + hours * HOUR).toISOString();
const SECRET = 'test-only-key-for-hashing-school-request-addresses';
const UID = '04a1b2c3d4e5f6';

let world: World;
let ana: Player;
let ben: Player;
let dean: Player;

const ITEMS = ['pin-easton', 'pin-easton-gold', 'pin-george', 'pin-set', 'pin-priced'];
async function items(): Promise<void> {
  await prisma.item.deleteMany({ where: { id: { in: ITEMS } } });
  const art = { type: 'pixels', palette: ['#ffffff'], rows: ['0'] };
  await prisma.item.createMany({
    data: [
      { id: 'pin-easton', kind: 'collectible', name: 'Easton Ave pin', price: null, art },
      { id: 'pin-easton-gold', kind: 'collectible', name: 'Easton Ave pin, gold', rarity: 'legendary', price: null, art },
      { id: 'pin-george', kind: 'collectible', name: 'George St pin', price: null, art },
      { id: 'pin-set', kind: 'collectible', name: 'Spring 2027 set', rarity: 'epic', price: null, art },
      { id: 'pin-priced', kind: 'collectible', name: 'Shop pin', price: 50, art },
    ],
  });
}

type Made = { id: string; code: string; path: string; state: string; kind: string; tagTemplate?: string };
const base = (over: Record<string, unknown> = {}) => ({ name: 'Easton Ave', place: 'A counter on Easton Ave', itemId: 'pin-easton', startsAt: at(-1), endsAt: at(24), ...over });
const make = (over: Record<string, unknown> = {}, by: Player = dean) => call<Made>(world, by, 'POST', '/api/v1/staff/drops', base(over));
const season = (over: Record<string, unknown> = {}, by: Player = dean) =>
  call<{ id: string; state: string }>(world, by, 'POST', '/api/v1/staff/drop-seasons', { name: 'Spring 2027 Easton set', bonusItemId: 'pin-set', startsAt: at(-2), endsAt: at(24 * 20), ...over });
const see = (p: Player | null, code: string, hold?: string) => call<drops.DropView>(world, p, 'GET', `/api/v1/drops/${code}${hold ? `?h=${hold}` : ''}`);
const tap = (p: Player | null, code: string, body: Record<string, unknown>) => call<{ hold: string; expiresAt: string }>(world, p, 'POST', `/api/v1/drops/${code}/tap`, body);
const claim = (p: Player | null, code: string, hold?: string) => call<drops.DropClaimResponse>(world, p, 'POST', `/api/v1/drops/${code}/claim`, hold ? { hold } : {});
const signed = (code: string, counter: number, uid = UID) => signTap(tagKeys(SECRET, code), { uid, counter });
const owns = async (p: Player): Promise<string[]> => (await prisma.inventoryItem.findMany({ where: { userId: p.userId, itemId: { in: ITEMS } }, select: { itemId: true }, orderBy: { itemId: 'asc' } })).map((r) => r.itemId);

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  await items();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 60 * 24 * 3600 });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  dean = await signIn(world, 'dean');
  await promote(dean, 'admin');
});
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.item.deleteMany({ where: { id: { in: ITEMS } } });
  await prisma.$disconnect();
});

describe('a tag drop', () => {
  it('is made by an admin, and its link is the one written to the tag', async () => {
    const made = await make({ kind: 'tag' });
    expect(made.status, made.raw).toBe(201);
    expect(made.body.kind).toBe('tag');
    expect(made.body.tagTemplate).toBe(`http://afterclass.localhost/d/${made.body.code}?e=${'0'.repeat(32)}&c=${'0'.repeat(16)}`);
    expect((await make({ kind: 'beacon' })).status).toBe(422);
    const page = await see(ana, made.body.code);
    expect(page.body).toMatchObject({ kind: 'tag', hold: null, mine: null, rare: null, set: null });
  });

  it('cannot be claimed from its code alone: the claim needs a tap', async () => {
    const { code } = (await make({ kind: 'tag' })).body;
    const bare = await claim(ana, code);
    expect(bare.status).toBe(409);
    expect(bare.raw).toContain('tap_needed');
    expect((await claim(ana, code, 'x'.repeat(32))).status).toBe(409);
    expect(await prisma.dropClaim.count()).toBe(0);
    expect(await owns(ana)).toEqual([]);
  });

  it('takes a signed tap, holds it fifteen minutes, and gives the item to whoever signs in with it', async () => {
    const { code } = (await make({ kind: 'tag' })).body;
    // Signed out at the counter: the tap is checked before anyone has signed in.
    const tapped = await tap(null, code, signed(code, 1));
    expect(tapped.status, tapped.raw).toBe(201);
    expect(tapped.body.expiresAt).toBe(new Date(Date.parse(NOW) + 15 * MINUTE).toISOString());
    expect((await see(null, code, tapped.body.hold)).body).toMatchObject({ hold: 'ok', blocked: 'signed_out' });
    // Only the hash of the hold is stored.
    expect(JSON.stringify(await prisma.dropHold.findMany())).not.toContain(tapped.body.hold);
    world.clock.now += 14 * MINUTE;
    const got = await claim(ana, code, tapped.body.hold);
    expect(got.status, got.raw).toBe(201);
    expect(got.body).toMatchObject({ created: true, setDone: false, drop: { claimed: 1, mine: { rare: false } } });
    expect(await owns(ana)).toEqual(['pin-easton']);
  });

  it('counts a tap by anyone but a load-test account', async () => {
    const { code } = (await make({ kind: 'tag' })).body;
    const tapped = async (): Promise<number> => (await prisma.dailyCounter.aggregate({ where: { metric: 'drops', key: 'tapped' }, _sum: { n: true } }))._sum.n ?? 0;
    expect((await tap(null, code, signed(code, 1))).status).toBe(201);
    expect((await tap(ana, code, signed(code, 2))).status).toBe(201);
    expect(await tapped()).toBe(2);
    await prisma.user.update({ where: { id: ben.userId }, data: { isSynthetic: true } });
    expect((await tap(ben, code, signed(code, 3))).status).toBe(201);
    expect(await tapped()).toBe(2);
  });

  it('refuses a forwarded link: the same tap a second time, and any older one', async () => {
    const { code } = (await make({ kind: 'tag' })).body;
    const link = signed(code, 5);
    const first = await tap(ana, code, link);
    expect(first.status).toBe(201);
    expect((await claim(ana, code, first.body.hold)).status).toBe(201);
    // The friend who was sent the link opens it.
    const forwarded = await tap(ben, code, link);
    expect(forwarded.status).toBe(409);
    expect(forwarded.raw).toContain('used');
    expect((await tap(ben, code, signed(code, 4))).status).toBe(409);
    // And the hold that link gave is spent, so sending that on does nothing either.
    const spent = await claim(ben, code, first.body.hold);
    expect(spent.status).toBe(409);
    expect(spent.raw).toContain('hold_gone');
    expect(await owns(ben)).toEqual([]);
    // Standing at the tag, the next tap works.
    const own = await tap(ben, code, signed(code, 6));
    expect((await claim(ben, code, own.body.hold)).status).toBe(201);
    expect(await owns(ben)).toEqual(['pin-easton']);
    expect((await prisma.drop.findFirstOrThrow({ where: { code } })).tagCounter).toBe(6);
  });

  it('refuses a link that the tag did not sign, one signed for another drop, and another tag at this spot', async () => {
    const { code } = (await make({ kind: 'tag' })).body;
    const other = (await make({ kind: 'tag', name: 'George St' })).body.code;
    const good = signed(code, 1);
    for (const bad of [{}, { e: good.e }, { e: good.e, c: '0'.repeat(16) }, { e: '0'.repeat(32), c: good.c }, { e: 'zz', c: 'zz' }, signed(other, 1), { r: 'abc123' }]) {
      const res = await tap(ana, code, bad);
      expect(res.status, JSON.stringify(bad)).toBe(403);
    }
    expect(await prisma.dropHold.count()).toBe(0);
    expect((await tap(ana, code, good)).status).toBe(201);
    // The tag's own id is kept from its first tap; a second tag, even with the keys, is not this spot's.
    expect((await tap(ana, code, signed(code, 9, '04ffffffffffff'))).status).toBe(409);
    expect((await tap(ana, code, signed(code, 2))).status).toBe(201);
  });

  it('lets a hold run out after fifteen minutes, and spends it once', async () => {
    const { code } = (await make({ kind: 'tag' })).body;
    const late = await tap(ana, code, signed(code, 1));
    world.clock.now += 15 * MINUTE;
    expect((await see(ana, code, late.body.hold)).body.hold).toBe('gone');
    expect((await claim(ana, code, late.body.hold)).status).toBe(409);
    const fresh = await tap(ana, code, signed(code, 2));
    const both = await Promise.all([claim(ana, code, fresh.body.hold), claim(ben, code, fresh.body.hold)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.dropClaim.count()).toBe(1);
    // The same account sending its claim twice at once is told it worked both times.
    const cy = await signIn(world, 'cyrus');
    const twice = await tap(cy, code, signed(code, 7));
    const same = await Promise.all([claim(cy, code, twice.body.hold), claim(cy, code, twice.body.hold)]);
    expect(same.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await prisma.dropClaim.count()).toBe(2);
    // A hold of one drop claims no other.
    const other = (await make({ kind: 'tag', name: 'George St' })).body.code;
    const h = await tap(ben, code, signed(code, 8));
    expect((await claim(ben, other, h.body.hold)).status).toBe(409);
  });

  it('answers an account that already claimed with its claim, tap or no tap', async () => {
    const { code } = (await make({ kind: 'tag' })).body;
    const h = await tap(ana, code, signed(code, 1));
    await claim(ana, code, h.body.hold);
    const again = await claim(ana, code);
    expect(again.status).toBe(200);
    expect(again.body.created).toBe(false);
    // Tapping again does not spend a second hold or give a second item.
    const h2 = await tap(ana, code, signed(code, 2));
    expect((await claim(ana, code, h2.body.hold)).body.created).toBe(false);
    expect((await see(ana, code, h2.body.hold)).body.hold).toBe('ok');
    expect(await owns(ana)).toEqual(['pin-easton']);
  });

  it('is closed outside its window and to another campus, and a printed code takes no tap', async () => {
    const soon = (await make({ kind: 'tag', startsAt: at(2), endsAt: at(4) })).body.code;
    expect((await tap(ana, soon, signed(soon, 1))).status).toBe(409);
    const printed = (await make()).body.code;
    expect((await tap(ana, printed, signed(printed, 1))).status).toBe(404);
    expect((await claim(ana, printed)).status).toBe(201);
    const { code } = (await make({ kind: 'tag' })).body;
    const h = await tap(null, code, signed(code, 1));
    expect((await see(ana, 'nope', h.body.hold)).status).toBe(404);
  });

  it('cannot be made when the server has no key to check taps with', async () => {
    await world.app.close();
    world = await makeWorld({ at: NOW, sessionTtlSeconds: 60 * 24 * 3600, hashSecret: null });
    dean = await signIn(world, 'dean2');
    await promote(dean, 'admin');
    expect((await make({ kind: 'tag' })).status).toBe(503);
    expect((await make({ kind: 'rotating' })).status).toBe(503);
    expect((await make()).status).toBe(201);
    const desk = await call<drops.StaffDropsResponse>(world, dean, 'GET', '/api/v1/staff/drops');
    expect(desk.body.signed).toBe(false);
  });
});

describe('a hint', () => {
  it('is a line staff may write, read back only for drops that can still be found', async () => {
    expect((await make({ hint: 7 })).status).toBe(422);
    // Like a name, a hint that runs long is cut at its limit.
    const long = (await make({ name: 'Long', hint: 'x'.repeat(200), startsAt: at(2), endsAt: at(4) })).body;
    expect((await prisma.drop.findUniqueOrThrow({ where: { id: long.id } })).hint).toHaveLength(80);
    const steam = (await make({ hint: '  Behind something that steams. ' })).body;
    await make({ name: 'No hint' });
    await make({ name: 'Later', hint: 'Not yet.', startsAt: at(2), endsAt: at(4) });
    const gone = (await make({ name: 'Gone', hint: 'Too late.' })).body;
    await call(world, dean, 'POST', `/api/v1/staff/drops/${gone.id}/end`, {});
    const now = new Date(world.clock.now);
    expect(await platformRepo.drops.liveHints(TENANT_ID, now)).toEqual([{ dropId: steam.id, name: 'Easton Ave', hint: 'Behind something that steams.' }]);
    await claim(ana, steam.code);
    expect(await platformRepo.drops.liveHints(TENANT_ID, now, ana.userId)).toEqual([]);
    expect(await platformRepo.drops.liveHints(TENANT_ID, now, ben.userId)).toHaveLength(1);
    expect(await platformRepo.drops.liveHints('ten_elsewhere', now)).toEqual([]);
    world.clock.now += 25 * HOUR;
    expect(await platformRepo.drops.liveHints(TENANT_ID, new Date(world.clock.now))).toEqual([]);
    // The page a player sees never carries the hint or the place of another spot.
    expect(JSON.stringify((await see(ben, steam.code)).body)).not.toContain('steams');
  });
});

describe('a hint in the feed', () => {
  const mix = async (p: Player): Promise<feed.MixCard[]> => {
    const cards: feed.MixCard[] = [];
    for (let from: number | null = 0, pages = 0; from !== null && pages < 6; pages++) {
      const res: { body: feed.MixResponse } = await call<feed.MixResponse>(world, p, 'GET', `/api/v1/feed/mix?from=${from}`);
      cards.push(...res.body.cards);
      from = res.body.next;
    }
    return cards;
  };
  const hints = (cards: readonly feed.MixCard[]): feed.HintMixCard[] => cards.filter((c): c is feed.HintMixCard => c.kind === 'hint');

  it('is a card for a drop out now that the reader has not claimed: the hint and the name, never the place or the code', async () => {
    const steam = (await make({ hint: 'Behind something that steams.' })).body;
    await make({ name: 'No hint' });
    await make({ name: 'Later', hint: 'Not yet.', startsAt: at(2), endsAt: at(4) });

    const cards = hints(await mix(ben));
    expect(cards.map((c) => c.drop)).toEqual([{ name: 'Easton Ave', hint: 'Behind something that steams.' }]);
    const sent = JSON.stringify(cards);
    expect(sent).not.toContain(steam.code);
    expect(sent).not.toContain((await prisma.drop.findUniqueOrThrow({ where: { id: steam.id } })).place);

    // Seen once, it is not shown again that day; the day after it may be.
    await call(world, ben, 'POST', `/api/v1/feed/mix/${cards[0]?.id}`, { ms: 1500 });
    expect(hints(await mix(ben))).toHaveLength(1); // the same stored slot
    world.clock.now += 20 * HOUR;
    // Still inside a day of being shown, on the next campus day.
    expect(hints(await mix(ben))).toEqual([]);

    // A player who claimed it gets no hint for it.
    await claim(ana, steam.code);
    expect(hints(await mix(ana))).toEqual([]);
  });
});

describe('a rotating code', () => {
  const now = (): Date => new Date(world.clock.now);

  it('is shown to staff, changes every half minute, and is never the same for two drops', async () => {
    const a = (await make({ kind: 'rotating', name: 'Chess club table' })).body;
    const b = (await make({ kind: 'rotating', name: 'Film club table' })).body;
    expect((await call(world, ana, 'GET', `/api/v1/staff/drops/${a.id}/rotating`)).status).toBe(403);
    const mod = await signIn(world, 'modster');
    await promote(mod, 'moderator');
    const shown = await call<drops.RotatingCode>(world, mod, 'GET', `/api/v1/staff/drops/${a.id}/rotating`);
    expect(shown.status, shown.raw).toBe(200);
    const r = rotatingCode(SECRET, a.id, drops.rotatingStep(now()));
    expect(shown.body.code).toBe(r);
    expect(drops.rotatingUrl('http://afterclass.localhost', a.code, r)).toBe(`http://afterclass.localhost/d/${a.code}?r=${r}`);
    expect(Date.parse(shown.body.nextAt) - world.clock.now).toBeGreaterThan(0);
    expect(Date.parse(shown.body.nextAt) - world.clock.now).toBeLessThanOrEqual(30_000);
    // What is left is given as a length of time, so a phone whose clock is off still turns on time.
    expect(shown.body.leftMs).toBe(Date.parse(shown.body.nextAt) - world.clock.now);
    expect((await call<drops.RotatingCode>(world, dean, 'GET', `/api/v1/staff/drops/${b.id}/rotating`)).body.code).not.toBe(r);
    world.clock.now += 30_000;
    expect((await call<drops.RotatingCode>(world, dean, 'GET', `/api/v1/staff/drops/${a.id}/rotating`)).body.code).not.toBe(shown.body.code);
    // Not for a printed code or a tag.
    const printed = (await make()).body;
    expect((await call(world, dean, 'GET', `/api/v1/staff/drops/${printed.id}/rotating`)).status).toBe(404);
  });

  it('lets everyone in the room claim from the code on the screen, and nobody from an old photo of it', async () => {
    const { id, code } = (await make({ kind: 'rotating', name: 'Chess club table' })).body;
    const r = rotatingCode(SECRET, id, drops.rotatingStep(now()));
    const [a, b] = await Promise.all([tap(ana, code, { r }), tap(ben, code, { r })]);
    expect([a.status, b.status]).toEqual([201, 201]);
    expect((await claim(ana, code, a.body.hold)).status).toBe(201);
    expect((await claim(ben, code, b.body.hold)).status).toBe(201);
    // The photo, a minute on.
    world.clock.now += 60_000;
    const stale = await tap(dean, code, { r });
    expect(stale.status).toBe(409);
    expect(stale.raw).toContain('stale');
    expect((await tap(dean, code, { r: 'zzzzzz' })).status).toBe(409);
    expect((await claim(dean, code)).status).toBe(409);
    expect(await prisma.dropClaim.count()).toBe(2);
  });
});

describe('a rare colour', () => {
  it('needs a second item nobody can buy and odds from 1 in 2 to 1 in 1000', async () => {
    for (const over of [{ rareItemId: 'pin-easton-gold' }, { rareOneIn: 20 }, { rareItemId: 'pin-easton', rareOneIn: 20 }, { rareItemId: 'pin-priced', rareOneIn: 20 }, { rareItemId: 'nothing', rareOneIn: 20 }, { rareItemId: 'pin-easton-gold', rareOneIn: 1 }, { rareItemId: 'pin-easton-gold', rareOneIn: 1001 }, { rareItemId: 'pin-easton-gold', rareOneIn: 2.5 }, { rareItemId: 'pin-easton-gold', rareOneIn: '20' }]) {
      expect((await make(over)).status, JSON.stringify(over)).toBe(422);
    }
    expect((await make({ rareItemId: 'pin-easton-gold', rareOneIn: 20 })).status).toBe(201);
  });

  it('shows the odds the roll uses, and gives each claim exactly one of the two colours', async () => {
    const { code } = (await make({ rareItemId: 'pin-easton-gold', rareOneIn: 2 })).body;
    const page = await see(null, code);
    expect(page.body.rare).toMatchObject({ oneIn: 2, item: { id: 'pin-easton-gold', name: 'Easton Ave pin, gold' } });
    expect(page.body.item.id).toBe('pin-easton');
    const players = [ana, ben, dean];
    for (let i = 0; i < 9; i++) players.push(await signIn(world, `roller${i}`));
    for (const p of players) {
      const got = await claim(p, code);
      expect(got.status).toBe(201);
      const rare = got.body.drop.mine?.rare === true;
      // The page shows the colour the claim got, and the locker holds that one and not the other.
      expect(got.body.drop.item.id).toBe(rare ? 'pin-easton-gold' : 'pin-easton');
      expect(await owns(p)).toEqual([rare ? 'pin-easton-gold' : 'pin-easton']);
      // Claiming again never rolls again.
      expect((await claim(p, code)).body.drop.mine?.rare).toBe(rare);
      expect(await owns(p)).toEqual([rare ? 'pin-easton-gold' : 'pin-easton']);
    }
    const rares = await prisma.dropClaim.count({ where: { rare: true } });
    const desk = await call<drops.StaffDropsResponse>(world, dean, 'GET', '/api/v1/staff/drops');
    expect(desk.body.drops[0]?.rare).toEqual({ oneIn: 2, itemId: 'pin-easton-gold', name: 'Easton Ave pin, gold', found: rares });
  });
});

describe('a season', () => {
  it('is an admin\'s to make, with a bonus nobody can buy and a window of at most sixty days', async () => {
    expect((await season({}, ana)).status).toBe(403);
    for (const over of [{ name: '' }, { bonusItemId: 'pin-priced' }, { bonusItemId: 'nothing' }, { endsAt: at(-3) }, { endsAt: at(24 * 70) }, { startsAt: 'soon' }]) {
      expect((await season(over)).status, JSON.stringify(over)).toBe(422);
    }
    const made = await season();
    expect(made.status, made.raw).toBe(201);
    expect(made.body.state).toBe('live');
  });

  it('takes spots whose window sits inside its own, and none from another campus', async () => {
    const { id } = (await season({ endsAt: at(48) })).body;
    expect((await make({ seasonId: id, endsAt: at(72) })).status).toBe(422);
    expect((await make({ seasonId: 'nothing' })).status).toBe(422);
    expect((await make({ seasonId: id })).status).toBe(201);
  });

  it('shows the set as its items, pays the bonus on the last spot, and pays it once', async () => {
    const { id } = (await season()).body;
    const easton = (await make({ seasonId: id })).body.code;
    const george = (await make({ seasonId: id, name: 'George St', place: 'A counter on George St', itemId: 'pin-george' })).body.code;
    const before = await see(ana, easton);
    expect(before.body.set).toMatchObject({
      id, name: 'Spring 2027 Easton set', hunt: false,
      spots: [{ name: 'Easton Ave', place: 'A counter on Easton Ave', found: false, item: { id: 'pin-easton' } }, { name: 'George St', found: false, item: { id: 'pin-george' } }],
      bonus: { item: { id: 'pin-set' }, earned: false },
    });
    // The set never carries a spot's code.
    expect(JSON.stringify(before.body.set)).not.toContain(george);
    const one = await claim(ana, easton);
    expect(one.body).toMatchObject({ setDone: false, drop: { set: { spots: [{ found: true }, { found: false }], bonus: { earned: false } } } });
    expect(await owns(ana)).toEqual(['pin-easton']);
    const two = await claim(ana, george);
    expect(two.body).toMatchObject({ setDone: true, drop: { set: { spots: [{ found: true }, { found: true }], bonus: { earned: true } } } });
    expect(await owns(ana)).toEqual(['pin-easton', 'pin-george', 'pin-set']);
    expect((await claim(ana, george)).body.setDone).toBe(false);
    expect(await prisma.dropSetClaim.count()).toBe(1);
    expect(await prisma.inventoryItem.count({ where: { itemId: 'pin-set' } })).toBe(1);
    // Someone else's set is their own.
    expect((await see(ben, easton)).body.set).toMatchObject({ spots: [{ found: false }, { found: false }], bonus: { earned: false } });
    // The set is fixed once someone holds it.
    expect((await make({ seasonId: id, name: 'A third' })).status).toBe(409);
    const desk = await call<drops.StaffDropsResponse>(world, dean, 'GET', '/api/v1/staff/drops');
    expect(desk.body.seasons).toMatchObject([{ id, name: 'Spring 2027 Easton set', hunt: false, spots: 2, fullSets: 1, bonus: { id: 'pin-set' } }]);
    expect((await prisma.dailyCounter.aggregate({ where: { metric: 'drops', key: 'set' }, _sum: { n: true } }))._sum.n).toBe(1);
  });

  it('pays the bonus when the last two spots are claimed at the same moment', async () => {
    const { id } = (await season()).body;
    const easton = (await make({ seasonId: id })).body.code;
    const george = (await make({ seasonId: id, name: 'George St', itemId: 'pin-george' })).body.code;
    const both = await Promise.all([claim(ana, easton), claim(ana, george)]);
    expect(both.map((r) => r.status)).toEqual([201, 201]);
    expect(both.filter((r) => r.body.setDone)).toHaveLength(1);
    expect(await owns(ana)).toEqual(['pin-easton', 'pin-george', 'pin-set']);
    expect(await prisma.dropSetClaim.count({ where: { seasonId: id, userId: ana.userId } })).toBe(1);
  });

  it('never takes more spots than its limit, however many are made at once', async () => {
    const { id } = (await season()).body;
    for (let n = 0; n < drops.SEASON_SPOTS_MAX - 1; n++) expect((await make({ seasonId: id, name: `Spot ${n}` })).status).toBe(201);
    const last = await Promise.all([make({ seasonId: id, name: 'One more' }), make({ seasonId: id, name: 'And another' })]);
    expect(last.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.drop.count({ where: { seasonId: id } })).toBe(drops.SEASON_SPOTS_MAX);
  });

  it('drops a spot staff ended from the set, and pays whoever then holds the rest', async () => {
    const { id } = (await season()).body;
    const easton = (await make({ seasonId: id })).body;
    const george = (await make({ seasonId: id, name: 'George St', itemId: 'pin-george' })).body;
    await claim(ana, easton.code);
    expect(await owns(ana)).toEqual(['pin-easton']);
    // The George St tag went missing.
    expect((await call(world, dean, 'POST', `/api/v1/staff/drops/${george.id}/end`, {})).status).toBe(200);
    expect(await owns(ana)).toEqual(['pin-easton', 'pin-set']);
    expect(await owns(ben)).toEqual([]);
    // A set finished this way is counted like one finished by a claim.
    expect((await prisma.dailyCounter.aggregate({ where: { metric: 'drops', key: 'set' }, _sum: { n: true } }))._sum.n).toBe(1);
    expect((await see(ana, easton.code)).body.set).toMatchObject({ spots: [{ name: 'Easton Ave', found: true }], bonus: { earned: true } });
    expect((await claim(ben, easton.code)).body.setDone).toBe(true);
  });

  it('has its own page, readable signed out for a campus the link names', async () => {
    const { id } = (await season()).body;
    await make({ seasonId: id });
    const mine = await call<drops.SeasonResponse>(world, ana, 'GET', '/api/v1/drops/season');
    expect(mine.body).toMatchObject({ campus: 'Rutgers', signedIn: true, season: { id, state: 'live', spots: [{ found: false }] }, crews: [], result: null });
    expect((await call<drops.SeasonResponse>(world, null, 'GET', '/api/v1/drops/season?campus=rutgers')).body).toMatchObject({ signedIn: false, season: { id } });
    expect((await call<drops.SeasonResponse>(world, null, 'GET', '/api/v1/drops/season')).body).toEqual({ campus: '', zone: 'UTC', season: null, crews: [], result: null, signedIn: false });
    expect((await call<drops.SeasonResponse>(world, null, 'GET', '/api/v1/drops/season?campus=nowhere')).body.season).toBeNull();
    // A season is not a hunt.
    expect((await call<drops.SeasonResponse>(world, ana, 'GET', '/api/v1/hunt')).body.season).toBeNull();
  });

  it('is deleted from with the account: claims, sets and spent holds', async () => {
    const { id } = (await season()).body;
    const { code } = (await make({ seasonId: id, kind: 'tag' })).body;
    const h = await tap(ana, code, signed(code, 1));
    await claim(ana, code, h.body.hold);
    expect(await prisma.dropSetClaim.count({ where: { userId: ana.userId } })).toBe(1);
    await prisma.dropClaim.deleteMany({ where: { userId: ana.userId } });
    const tables = await prisma.$queryRaw<{ t: string; rule: string }[]>`
      SELECT c.conrelid::regclass::text AS t, c.confdeltype::text AS rule FROM pg_constraint c
      WHERE c.contype = 'f' AND c.confrelid = '"User"'::regclass AND c.conrelid::regclass::text IN ('drop_claims', 'drop_set_claims', 'drop_holds') ORDER BY 1`;
    expect(tables).toEqual([{ t: 'drop_claims', rule: 'c' }, { t: 'drop_holds', rule: 'c' }, { t: 'drop_set_claims', rule: 'c' }]);
  });
});

describe('The Hunt', () => {
  // Monday 00:00 to Friday 23:00 on the campus clock (UTC-5 in February).
  const WEEK = { name: 'The Hunt: Easton and George', hunt: true, startsAt: '2027-02-15T05:00:00.000Z', endsAt: '2027-02-20T04:00:00.000Z' };
  const spot = (seasonId: string, n: number) => make({ seasonId, kind: 'tag', name: `Spot ${n}`, place: `Counter ${n}`, itemId: n % 2 ? 'pin-easton' : 'pin-george', startsAt: WEEK.startsAt, endsAt: WEEK.endsAt });
  let counter = 0;
  async function find(p: Player, code: string): Promise<drops.DropClaimResponse> {
    const h = await tap(p, code, signed(code, ++counter));
    const got = await claim(p, code, h.body.hold);
    expect(got.status, got.raw).toBe(201);
    return got.body;
  }
  async function crew(name: string, tag: string, owner: Player, members: Player[]): Promise<string> {
    const g = await prisma.guild.create({ data: { tenantId: TENANT_ID, slug: name.toLowerCase(), name, tag, createdByUserId: owner.userId } });
    await prisma.guildMember.createMany({ data: [owner, ...members].map((m, i) => ({ tenantId: TENANT_ID, guildId: g.id, userId: m.userId, role: i === 0 ? 'owner' : 'member' })) });
    return g.id;
  }
  const hunt = (p: Player | null) => call<drops.SeasonResponse>(world, p, 'GET', '/api/v1/hunt');

  it('runs Monday to Friday on the campus clock, one at a time', async () => {
    // Tuesday to Friday, Monday to Saturday, and a Monday to the Friday of the week after.
    for (const over of [{ startsAt: '2027-02-16T05:00:00.000Z' }, { endsAt: '2027-02-21T04:00:00.000Z' }, { endsAt: '2027-02-27T04:00:00.000Z' }]) {
      expect((await season({ ...WEEK, ...over })).status, JSON.stringify(over)).toBe(422);
    }
    expect((await season(WEEK)).status).toBe(201);
    expect((await season(WEEK)).status).toBe(409);
    // A season that is not a hunt may run beside it.
    expect((await season()).status).toBe(201);
  });

  it('shows the week as the spots to find, counts a find as a play, and ranks crews by their finds', async () => {
    const { id } = (await season(WEEK)).body;
    const codes = [];
    for (const n of [1, 2, 3]) codes.push((await spot(id, n)).body.code);
    const cara = await signIn(world, 'cara');
    const owls = await crew('Owls', 'OWL', ana, [ben]);
    const foxes = await crew('Foxes', 'FOX', cara, []);
    const open = await hunt(ana);
    expect(open.body).toMatchObject({ campus: 'Rutgers', signedIn: true, result: null, crews: [], season: { id, hunt: true, state: 'live', spots: [{ name: 'Spot 1', place: 'Counter 1', found: false }, { found: false }, { found: false }], bonus: { earned: false } } });
    await find(ana, codes[0] as string);
    world.clock.now += MINUTE;
    await find(cara, codes[0] as string);
    world.clock.now += MINUTE;
    await find(cara, codes[1] as string);
    world.clock.now += MINUTE;
    await find(ben, codes[1] as string);
    // Two finds each: the crew whose second find came first is ahead.
    expect((await hunt(ana)).body.crews).toEqual([
      { id: foxes, name: 'Foxes', tag: 'FOX', finds: 2, mine: false },
      { id: owls, name: 'Owls', tag: 'OWL', finds: 2, mine: true },
    ]);
    expect((await hunt(ana)).body.season?.spots.map((s) => s.found)).toEqual([true, false, false]);
    // A find is a play of the week's game.
    expect(await prisma.$queryRaw<{ score: number }[]>`SELECT score FROM game_participation WHERE user_id = ${ana.userId} AND game_id = 'hunt' AND instance_id = ${id}`).toEqual([{ score: 1 }]);
    // A load-test account's finds are in no count.
    const bot = await signIn(world, 'loadbot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    await prisma.guildMember.create({ data: { tenantId: TENANT_ID, guildId: owls, userId: bot.userId } });
    await find(bot, codes[2] as string);
    expect((await hunt(ana)).body.crews.find((c) => c.id === owls)?.finds).toBe(2);
  });

  it('settles once on Friday: the counts are stored, with when, and never change after', async () => {
    const { id } = (await season(WEEK)).body;
    const codes = [];
    for (const n of [1, 2]) codes.push((await spot(id, n)).body.code);
    const owls = await crew('Owls', 'OWL', ana, []);
    await find(ana, codes[0] as string);
    const done = await find(ana, codes[1] as string);
    expect(done.setDone).toBe(true);
    await find(ben, codes[0] as string);
    expect((await hunt(ana)).body.result).toBeNull();
    expect(await prisma.dropSeason.count({ where: { settledAt: { not: null } } })).toBe(0);
    // Saturday morning.
    world.clock.now = Date.parse('2027-02-20T14:00:00.000Z');
    const [a, b] = await Promise.all([hunt(ana), hunt(ben)]);
    const want = { settledAt: '2027-02-20T14:00:00.000Z', finders: 2, finds: 3, fullSets: 1, topCrew: { id: owls, name: 'Owls', tag: 'OWL', finds: 2 } };
    expect(a.body.result).toEqual(want);
    expect(b.body.result).toEqual(want);
    expect(a.body.season).toMatchObject({ id, state: 'ended', bonus: { earned: true } });
    // The table of crews is the live one, so it stops with the week: the stored result names the winner.
    expect(a.body.crews).toEqual([]);
    // The stored row is what another part of the site reads for the Friday result.
    const row = await prisma.dropSeason.findUniqueOrThrow({ where: { id } });
    expect(row.settledAt?.toISOString()).toBe(want.settledAt);
    expect(row.result).toEqual({ finders: 2, finds: 3, fullSets: 1, topCrew: want.topCrew });
    // Ana leaves her crew a week later. The result does not move.
    await prisma.guildMember.deleteMany({ where: { userId: ana.userId } });
    world.clock.now += 24 * 7 * HOUR;
    expect((await hunt(ben)).body.result).toEqual(want);
    // A settled hunt takes no new spot, and a tap after Friday is refused.
    expect((await spot(id, 3)).status).toBe(422);
    expect((await tap(ben, codes[1] as string, signed(codes[1] as string, 99))).status).toBe(409);
    // Nor can a spot be ended out of the set now: Ben, who missed it, is paid nothing and the count stands.
    const second = await prisma.drop.findFirstOrThrow({ where: { code: codes[1] as string } });
    expect((await call(world, dean, 'POST', `/api/v1/staff/drops/${second.id}/end`, {})).status).toBe(409);
    expect(await prisma.dropSetClaim.count({ where: { seasonId: id } })).toBe(1);
    expect((await hunt(ben)).body.result).toEqual(want);
  });

  it('opens one hunt for a week when two are made at once, and names the campus clock its days are on', async () => {
    const both = await Promise.all([season(WEEK), season({ ...WEEK, name: 'The Hunt: College Ave' })]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.dropSeason.count({ where: { hunt: true } })).toBe(1);
    expect((await hunt(ana)).body.zone).toBe('America/New_York');
  });

  it('settles a week even when the next hunt was staged before it ended, and clears old holds', async () => {
    const first = (await season(WEEK)).body.id;
    const code = (await spot(first, 1)).body.code;
    await find(ana, code);
    // A tap nobody claimed: its hold is still stored.
    await tap(ben, code, signed(code, ++counter));
    expect(await prisma.dropHold.count()).toBe(2);
    const next = (await season({ ...WEEK, name: 'The Hunt: College Ave', startsAt: '2027-02-22T05:00:00.000Z', endsAt: '2027-02-27T04:00:00.000Z' })).body.id;
    // Saturday: the page now shows the hunt that opens Monday, and last week's is settled all the same.
    world.clock.now = Date.parse('2027-02-20T14:00:00.000Z');
    const page = await hunt(ana);
    expect(page.body.season).toMatchObject({ id: next, state: 'upcoming' });
    expect(page.body.result).toBeNull();
    const row = await prisma.dropSeason.findUniqueOrThrow({ where: { id: first } });
    expect(row.settledAt?.toISOString()).toBe('2027-02-20T14:00:00.000Z');
    expect(row.result).toEqual({ finders: 1, finds: 1, fullSets: 1, topCrew: null });
    expect((await platformRepo.drops.huntResult(TENANT_ID, new Date(world.clock.now)))?.id).toBe(first);
    // The read for the Friday result settles a due hunt by itself, and holds a day old are gone.
    world.clock.now = Date.parse('2027-02-27T14:00:00.000Z');
    expect((await platformRepo.drops.huntResult(TENANT_ID, new Date(world.clock.now)))?.id).toBe(next);
    expect(await prisma.dropHold.count()).toBe(0);
  });

  it('settles a week nobody played as zeros and no crew', async () => {
    const { id } = (await season(WEEK)).body;
    await spot(id, 1);
    world.clock.now = Date.parse('2027-02-20T04:00:00.000Z');
    expect((await hunt(ana)).body.result).toEqual({ settledAt: '2027-02-20T04:00:00.000Z', finders: 0, finds: 0, fullSets: 0, topCrew: null });
  });
});
