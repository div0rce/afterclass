// The feed's stored cards through the real app and database (docs/FEED.md §3a): a staff note, an
// event coming up, the reader's crew on the week's board, a finished week of Quad and the reader's
// pixels painted over. Each is read from the rows that already hold it and says only what they say.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { feed } from '@quad/core';
import { ROOM_CATALOG } from '../platform/catalog-room.js';
import { PLATFORM_HOST, TENANT_ID, befriend, call, give, makeWorld, place, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

// A Wednesday; the guild board's week began Monday Jan 18.
const NOW = '2027-01-20T18:00:00.000Z';
const HOUR = 3600_000;
const at = (hours: number): string => new Date(Date.parse(NOW) + hours * HOUR).toISOString();

let world: World;
let canvasId: string;
let ana: Player;
let ben: Player;
let cat: Player;
let admin: Player;

const read = async (p: Player | null, qs = ''): Promise<feed.FeedCard[]> => {
  const res = await call<feed.FeedResponse>(world, p, 'GET', `/api/v1/feed${qs}`);
  expect(res.status, res.raw).toBe(200);
  return res.body.cards;
};
const card = async <K extends feed.FeedCard['kind']>(p: Player | null, kind: K, qs = ''): Promise<Extract<feed.FeedCard, { kind: K }> | undefined> =>
  (await read(p, qs)).find((c): c is Extract<feed.FeedCard, { kind: K }> => c.kind === kind);
const note = (by: Player | null, payload: Record<string, unknown>) => call<{ note: feed.NoteRow; error?: { code: string } }>(world, by, 'POST', '/api/v1/staff/feed/notes', payload);

beforeEach(async () => {
  await world?.app.close();
  await reset();
  canvasId = await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 60 * 24 * 3600 });
  [ana, ben, cat, admin] = await Promise.all(['ana', 'ben', 'cat', 'desk'].map((n) => signIn(world, n)));
  await promote(admin as Player, 'admin');
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('a finished campus bracket', () => {
  const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'feed-bracket-')), 'games.json');
  writeFileSync(gamesFile, JSON.stringify({ bracket: { enabled: true } }));
  beforeEach(() => {
    process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  });
  afterEach(() => {
    delete process.env['AFTERCLASS_GAMES_FILE'];
  });

  const finish = async (over: { settledAt: string; votes: number; voters: number }): Promise<string> => {
    const b = await prisma.campusBracket.create({
      data: { tenantId: TENANT_ID, title: 'Best spot on campus', status: 'done', startDay: '2027-01-11', votes: over.votes, voters: over.voters, settledAt: new Date(over.settledAt), entries: { create: [{ seed: 1, name: 'The Yard', color: '#ffd635' }, { seed: 2, name: 'The Bridge', color: '#19c2a0' }] } },
      include: { entries: true },
    });
    await prisma.campusBracket.update({ where: { id: b.id }, data: { winnerEntryId: b.entries.find((e) => e.seed === 1)?.id ?? null } });
    return b.id;
  };

  it('tells everyone on the campus what won with the stored counts, once', async () => {
    expect(await card(ben, 'bracket')).toBeUndefined();
    const id = await finish({ settledAt: at(-2), votes: 1204, voters: 310 });
    const want = { id: `bracket:${id}`, kind: 'bracket', title: 'Best spot on campus', winner: 'The Yard', votes: 1204, voters: 310 };
    expect(await card(ben, 'bracket')).toEqual(want);
    // A visitor reading the campus is told too: the card names no player.
    expect(await card(null, 'bracket', '?campus=rutgers')).toEqual(want);
    expect((await call(world, ben, 'POST', '/api/v1/feed/seen', { until: NOW })).status).toBeLessThan(300);
    expect(await card(ben, 'bracket')).toBeUndefined();
    expect(await card(ana, 'bracket')).toEqual(want);
    // Where the bracket is off, its page answers nobody, so the card that leads there is not told.
    delete process.env['AFTERCLASS_GAMES_FILE'];
    expect(await card(ana, 'bracket')).toBeUndefined();
  });

  it('says nothing about a bracket nobody voted in, or one that settles after the read', async () => {
    await finish({ settledAt: at(-2), votes: 0, voters: 0 });
    expect(await card(ben, 'bracket')).toBeUndefined();
    await finish({ settledAt: at(1), votes: 9, voters: 4 });
    expect(await card(ben, 'bracket')).toBeUndefined();
  });
});

describe('Semester Wrapped opening', () => {
  // Spring 2027 at Rutgers–New Brunswick: the last class is May 3, the day the cards open.
  const OPEN = '2027-05-03T16:00:00.000Z';

  it("tells a player their Wrapped has opened with their own first card, once, and never a visitor", async () => {
    // A session that lasts from January to May.
    await world.app.close();
    world = await makeWorld({ at: NOW, sessionTtlSeconds: 200 * 24 * 3600 });
    const dee = await signIn(world, 'dee');
    // During the term there is nothing to open.
    expect(await card(dee, 'wrapped')).toBeUndefined();
    await place(world, dee, 3, 3, 2);

    world.clock.now = Date.parse(OPEN);
    const page = await call<{ state: string; cards: { kind: string; n: number }[] }>(world, dee, 'GET', '/api/v1/wrapped');
    expect(page.body.state).toBe('open');
    const first = page.body.cards[0];
    expect(first).toBeDefined();
    expect(await card(dee, 'wrapped')).toEqual({ id: 'wrapped:2027SP', kind: 'wrapped', term: 'Spring 2027', first: { kind: first?.kind, n: first?.n } });
    expect(await card(null, 'wrapped', '?campus=rutgers')).toBeUndefined();

    // Caught up on the day it opened: not told again that day or after.
    expect((await call(world, dee, 'POST', '/api/v1/feed/seen', { until: OPEN })).status).toBeLessThan(300);
    expect(await card(dee, 'wrapped')).toBeUndefined();
    world.clock.now = Date.parse(OPEN) + 30 * HOUR;
    expect(await card(dee, 'wrapped')).toBeUndefined();
  });
});

describe('the room of the week', () => {
  const showcase = (p: Player, on: boolean) => call(world, p, 'PUT', '/api/v1/room/showcase', { on });
  const furnish = async (p: Player): Promise<void> => {
    expect((await call(world, p, 'GET', '/api/v1/room')).status).toBe(200);
    for (const itemId of ['fur_fern', 'fur_beanbag', 'fur_floor_lamp']) {
      // The starter set already holds some of these.
      if (!(await prisma.inventoryItem.findFirst({ where: { userId: p.userId, itemId } }))) await prisma.inventoryItem.create({ data: { userId: p.userId, itemId, source: 'purchase', refId: null } });
      expect((await call(world, p, 'PUT', `/api/v1/room/placements/${itemId}`, { auto: true })).status, itemId).toBe(200);
    }
  };

  it('tells a signed-in reader whose room it is, once, and never names an owner the reader may not be shown', async () => {
    await platformRepo.economy.syncCatalog(ROOM_CATALOG);
    expect(await card(ben, 'roomweek')).toBeUndefined();
    await furnish(ana);
    expect((await showcase(ana, true)).status).toBe(200);

    // Monday Jan 18 began the week; nobody has caught up since.
    const got = await card(ben, 'roomweek');
    expect(got).toMatchObject({ id: 'roomweek:2027-01-18', kind: 'roomweek', week: '2027-01-18', owner: { handle: 'ana' }, mine: false });
    expect(got?.owner.displayName ?? null).toBeNull();
    expect(await card(ana, 'roomweek')).toMatchObject({ owner: { handle: 'ana' }, mine: true });
    // A room is visited signed in: a visitor is not told.
    expect(await card(null, 'roomweek', '?campus=rutgers')).toBeUndefined();

    // A block between them, a hidden owner and an owner who said they are under 18 are each no card: the card is the name.
    expect((await call(world, cat, 'PUT', '/api/v1/blocks/ana')).status).toBeLessThan(300);
    expect(await card(cat, 'roomweek')).toBeUndefined();
    await platformRepo.feed.setHidden(ana.userId, true);
    expect(await card(ben, 'roomweek')).toBeUndefined();
    await platformRepo.feed.setHidden(ana.userId, false);
    await prisma.user.update({ where: { id: ana.userId }, data: { minorSaidAt: new Date(NOW) } });
    expect(await card(ben, 'roomweek')).toBeUndefined();
    // Her own card is still hers.
    expect(await card(ana, 'roomweek')).toMatchObject({ mine: true });
    await prisma.user.update({ where: { id: ana.userId }, data: { minorSaidAt: null } });
    // An owner still under the name their account was created with, from before a name was asked for: nobody picked it.
    await prisma.user.update({ where: { id: ana.userId }, data: { publicHandle: 'user_0a1b2c3d4e', handleKey: 'user_0a1b2c3d4e' } });
    expect(await card(ben, 'roomweek')).toBeUndefined();
    await prisma.user.update({ where: { id: ana.userId }, data: { publicHandle: 'ana', handleKey: 'ana' } });

    // Taken down, it is gone; put back up, it is told again until the reader has caught up this week.
    expect((await showcase(ana, false)).status).toBe(200);
    expect(await card(ben, 'roomweek')).toBeUndefined();
    expect((await showcase(ana, true)).status).toBe(200);
    expect(await card(ben, 'roomweek')).toMatchObject({ owner: { handle: 'ana' } });
    expect((await call(world, ben, 'POST', '/api/v1/feed/seen', { until: NOW })).status).toBeLessThan(300);
    expect(await card(ben, 'roomweek')).toBeUndefined();
  });
});

describe('stamps on the reader\'s wall', () => {
  const stamp = (p: Player, handle: string, mark: string) => call(world, p, 'POST', `/api/v1/rooms/${handle}/stamp`, { stamp: mark });

  it('counts the stamps left since the reader caught up, names who may be named, and is gone once seen', async () => {
    await platformRepo.economy.syncCatalog(ROOM_CATALOG);
    expect((await call(world, ana, 'GET', '/api/v1/room')).status).toBe(200);
    expect(await card(ana, 'stamped')).toBeUndefined();
    const dee = await signIn(world, 'dee');
    for (const friend of [ben, cat, dee]) await befriend(world, ana, friend);
    // cat said they are under 18: counted on the card, never named (§4).
    await prisma.user.update({ where: { id: cat.userId }, data: { minorSaidAt: new Date(NOW) } });
    expect((await stamp(ben, 'ana', 'flame')).status).toBe(201);
    expect((await stamp(cat, 'ana', 'star')).status).toBe(201);
    expect((await stamp(dee, 'ana', 'heart')).status).toBe(201);

    const got = await card(ana, 'stamped');
    expect(got).toMatchObject({ kind: 'stamped', count: 3 });
    expect(got?.people.map((p) => p.handle).sort()).toEqual(['ben', 'dee']);
    expect(got?.people.every((p) => !p.displayName)).toBe(true);
    expect([...(got?.stamps ?? [])].sort()).toEqual(['flame', 'heart', 'star']);
    // The same for an account still under the name it was created with, which nobody picked.
    await prisma.user.update({ where: { id: dee.userId }, data: { publicHandle: 'user_0a1b2c3d4e', handleKey: 'user_0a1b2c3d4e' } });
    expect(await card(ana, 'stamped')).toMatchObject({ count: 3, people: [expect.objectContaining({ handle: 'ben' })] });
    await prisma.user.update({ where: { id: dee.userId }, data: { publicHandle: 'dee', handleKey: 'dee' } });
    // It is the owner's card: a visitor and the campus never get it.
    expect(await card(ben, 'stamped')).toBeUndefined();
    expect(await card(null, 'stamped', '?campus=rutgers')).toBeUndefined();

    // A stamp from someone the reader then blocks is not theirs to see.
    expect((await call(world, ana, 'PUT', '/api/v1/blocks/dee')).status).toBeLessThan(300);
    expect(await card(ana, 'stamped')).toMatchObject({ count: 2, people: [expect.objectContaining({ handle: 'ben' })] });

    // More stamps than one card reads: the count is still of every visitor the reader may see, wherever a blocked one falls.
    const crowd = Array.from({ length: 60 }, (_, i) => ({ id: `crowd_${i}`, email: `crowd_${i}@rutgers.edu`, status: 'active' }));
    await prisma.user.createMany({ data: crowd });
    const home = await prisma.room.findFirstOrThrow({ where: { userId: ana.userId } });
    await prisma.roomStamp.createMany({ data: crowd.map((u, i) => ({ roomId: home.id, visitorUserId: u.id, stamp: 'snow', at: new Date(Date.parse(NOW) - (i + 1) * 1000) })) });
    expect((await card(ana, 'stamped'))?.count).toBe(62);
    await platformRepo.social.block(TENANT_ID, ana.userId, 'crowd_59', new Date(NOW)); // the oldest, outside the newest fifty
    expect((await card(ana, 'stamped'))?.count).toBe(61);
    // A load-test account's stamp is no visit to tell the owner about.
    await prisma.user.update({ where: { id: 'crowd_58' }, data: { isSynthetic: true } });
    expect((await card(ana, 'stamped'))?.count).toBe(60);

    const feedNow = await call<feed.FeedResponse>(world, ana, 'GET', '/api/v1/feed');
    expect((await call(world, ana, 'POST', '/api/v1/feed/seen', { until: feedNow.body.until })).status).toBeLessThan(300);
    expect(await card(ana, 'stamped')).toBeUndefined();
  });
});

describe('The Hunt, settled', () => {
  const season = (settledAt: string | null, result: unknown) =>
    prisma.dropSeason.create({ data: { id: 'hunt_1', tenantId: TENANT_ID, name: 'Easton Hunt', bonusItemId: BONUS, hunt: true, startsAt: new Date(at(-24 * 5)), endsAt: new Date(at(-2)), createdByUserId: admin.userId, ...(settledAt ? { settledAt: new Date(settledAt), result: result as never } : {}) } });
  const BONUS = 'feed_hunt_bonus';
  beforeEach(async () => {
    await prisma.item.upsert({ where: { id: BONUS }, create: { id: BONUS, kind: 'collectible', name: 'Hunt pin', price: null, art: { type: 'pixels', palette: ['#19c2a0'], rows: ['0'] } }, update: { status: 'active' } });
  });

  it('is told to the whole campus with its stored counts, once, and only when somebody found a spot', async () => {
    expect(await card(ana, 'hunt')).toBeUndefined();
    const stored = { finders: 41, finds: 120, fullSets: 9, topCrew: { id: 'g1', name: 'Night Owls', tag: 'OWL', finds: 31 } };
    await season(at(-1), stored);
    const got = await card(ana, 'hunt');
    expect(got).toEqual({ id: 'hunt:hunt_1', kind: 'hunt', result: { settledAt: at(-1), ...stored } });
    expect(await card(null, 'hunt', '?campus=rutgers')).toEqual(got);

    // Caught up after it settled: it is not told again.
    expect((await call(world, ana, 'POST', '/api/v1/feed/seen', { until: NOW })).status).toBeLessThan(300);
    expect(await card(ana, 'hunt')).toBeUndefined();
    expect(await card(ben, 'hunt')).toBeDefined();

    await prisma.dropSeason.update({ where: { id: 'hunt_1' }, data: { result: { finders: 0, finds: 0, fullSets: 0, topCrew: null } } });
    expect(await card(ben, 'hunt')).toBeUndefined();
  });

  it('settles a hunt that has ended when the feed is read, and counts nobody when nobody played', async () => {
    await season(null, null);
    expect(await card(ana, 'hunt')).toBeUndefined();
    const row = await prisma.dropSeason.findUniqueOrThrow({ where: { id: 'hunt_1' } });
    expect(row.settledAt).not.toBeNull();
    expect(row.result).toMatchObject({ finders: 0, finds: 0 });
  });
});

describe('a staff note', () => {
  it('is written by an admin only, for their own campus, and shows between its two times', async () => {
    const mod = await signIn(world, 'modder');
    await promote(mod, 'moderator');
    expect((await note(null, { line: 'Hi', endsAt: at(24) })).status).toBe(401);
    expect((await note(ana, { line: 'Hi', endsAt: at(24) })).status).toBe(403);
    expect((await note(mod, { line: 'Hi', endsAt: at(24) })).status).toBe(403);
    // A moderator may read the desk's list.
    expect((await call(world, mod, 'GET', '/api/v1/staff/feed/notes')).status).toBe(200);
    expect((await call(world, ana, 'GET', '/api/v1/staff/feed/notes')).status).toBe(403);

    for (const bad of [
      { endsAt: at(24) },
      { line: 'x'.repeat(81), endsAt: at(24) },
      { line: 'Hi' },
      { line: 'Hi', endsAt: at(-1) },
      { line: 'Hi', endsAt: at(24 * 15) },
      { line: 'Hi', endsAt: at(24), href: 'https://example.com/win' },
      { line: 'Hi', endsAt: at(24), href: '//example.com' },
      { line: 'Hi', endsAt: at(2), startsAt: at(3) },
    ]) expect((await note(admin, bad)).status, JSON.stringify(bad)).toBe(422);
    expect(await prisma.feedNote.count()).toBe(0);

    const later = await note(admin, { line: 'Move-in week starts Monday', href: '/events', startsAt: at(2), endsAt: at(26) });
    expect(later.status, later.raw).toBe(201);
    expect(later.body.note).toMatchObject({ line: 'Move-in week starts Monday', href: '/events', endedAt: null });
    expect(await prisma.staffAction.count({ where: { action: 'feed.note', targetId: later.body.note.id, actorId: admin.userId } })).toBe(1);
    // Not yet.
    expect(await card(ana, 'note')).toBeUndefined();
    world.clock.now += 3 * HOUR;
    expect(await card(ana, 'note')).toEqual({ id: `note:${later.body.note.id}`, kind: 'note', line: 'Move-in week starts Monday', href: '/events', at: at(2) });
    // A visitor on this campus reads it too; another campus never does.
    expect(await card(null, 'note', '?campus=rutgers')).toMatchObject({ line: 'Move-in week starts Monday' });
    expect(await platformRepo.feed.openNotes('ten_other', new Date(world.clock.now), 5)).toEqual([]);

    // One at a time: the newest.
    const newer = await note(admin, { line: 'Quad ends Friday at 5', endsAt: at(30) });
    expect(newer.status, newer.raw).toBe(201);
    expect((await read(ana)).filter((c) => c.kind === 'note').map((c) => (c.kind === 'note' ? c.line : ''))).toEqual(['Quad ends Friday at 5']);

    // Taken down by hand, once; then the older one shows until it runs out.
    expect((await call(world, ana, 'POST', `/api/v1/staff/feed/notes/${newer.body.note.id}/end`)).status).toBe(403);
    expect((await call(world, admin, 'POST', `/api/v1/staff/feed/notes/${newer.body.note.id}/end`)).status).toBe(204);
    expect((await call(world, admin, 'POST', `/api/v1/staff/feed/notes/${newer.body.note.id}/end`)).status).toBe(404);
    expect((await call(world, admin, 'POST', '/api/v1/staff/feed/notes/nope/end')).status).toBe(404);
    expect((await card(ana, 'note'))?.line).toBe('Move-in week starts Monday');
    world.clock.now = Date.parse(at(27));
    expect(await card(ana, 'note')).toBeUndefined();
    const listed = await call<{ notes: feed.NoteRow[] }>(world, admin, 'GET', '/api/v1/staff/feed/notes');
    expect(listed.body.notes.map((n) => [n.line, n.endedAt !== null])).toEqual([['Quad ends Friday at 5', true], ['Move-in week starts Monday', false]]);
  });
});

describe('an event coming up', () => {
  const TIMES = { registrationOpensAt: at(-24), registrationClosesAt: at(48), startsAt: at(72), endsAt: at(96) };
  const make = async (over: Record<string, unknown> = {}, publish = true): Promise<string> => {
    const made = await call<{ slug: string }>(world, admin, 'POST', '/api/v1/staff/events', { title: 'Pixel Rush', description: 'Place the most pixels while it runs.', format: 'leaderboard', entryKind: 'solo', gameId: 'quad', ...TIMES, prizes: [{ rank: 1, tickets: 50 }], ...over });
    expect(made.status, made.raw).toBe(201);
    if (publish) expect((await call(world, admin, 'POST', `/api/v1/staff/events/${made.body.slug}/publish`)).status).toBe(200);
    return made.body.slug;
  };

  it('shows the next published event inside a week, and whether sign-ups are open', async () => {
    await make({ title: 'A draft' }, false);
    expect(await card(ana, 'event')).toBeUndefined();
    await make({ title: 'Far off', registrationClosesAt: at(24 * 19), startsAt: at(24 * 20), endsAt: at(24 * 21) });
    expect(await card(ana, 'event')).toBeUndefined();
    const slug = await make();
    expect(await card(ana, 'event')).toEqual({ id: `event:${slug}`, kind: 'event', slug, title: 'Pixel Rush', startsAt: TIMES.startsAt, open: true });
    // Below the catch-up the same event is a card of the mix, in the place a crew with a seat would take.
    const mixed: feed.MixCard[] = [];
    for (let from = 0, pages = 0; pages < 8; pages++) {
      const page = (await call<feed.MixResponse>(world, ana, 'GET', `/api/v1/feed/mix?from=${from}`)).body;
      mixed.push(...page.cards);
      if (page.next === null) break;
      from = page.next;
    }
    expect(mixed.find((c) => c.kind === 'event')).toMatchObject({ kind: 'event', event: { slug, title: 'Pixel Rush', open: true } });
    expect(mixed.filter((c) => c.kind === 'event')).toHaveLength(1);
    world.clock.now = Date.parse(at(60));
    expect(await card(ana, 'event')).toMatchObject({ slug, open: false });
    // Started: it is not coming up any more.
    world.clock.now = Date.parse(at(73));
    expect(await card(ana, 'event')).toBeUndefined();
  });
});

describe("the reader's crew on the week's board", () => {
  const found = async (owner: Player, name: string, tag: string): Promise<void> => {
    await give(owner, 100);
    expect((await call(world, owner, 'POST', '/api/v1/guilds', { name, tag })).status).toBe(201);
  };
  // Both day tallies, as a play writes them: the crew standing reads the campus one.
  const play = async (p: Player, score: number) => {
    const data = { userId: p.userId, gameId: 'quad', day: new Date('2027-01-19T00:00:00.000Z'), tenantId: TENANT_ID, score };
    await prisma.gameDay.create({ data });
    await prisma.campusDay.create({ data });
  };

  it('says where it stands among the crews that scored, and nothing when it has no score', async () => {
    await found(ana, 'Night Owls', 'OWL');
    await found(ben, 'Day Shift', 'DAY');
    await found(cat, 'No Shows', 'NON');
    await prisma.guildMember.updateMany({ data: { joinedAt: new Date('2026-01-01T00:00:00Z') } });
    expect(await card(ana, 'standing')).toBeUndefined();
    await play(ana, 10);
    await play(ben, 40);
    const mine = await card(ana, 'standing');
    expect(mine).toMatchObject({ id: 'standing:2027-01-18', kind: 'standing', gameId: 'quad', rank: 2, of: 2, guild: { slug: 'night-owls', name: 'Night Owls', weekScore: 10 } });
    expect(await card(ben, 'standing')).toMatchObject({ rank: 1, of: 2, guild: { slug: 'day-shift' } });
    // In a crew with no score, in no crew, and signed out: no card.
    expect(await card(cat, 'standing')).toBeUndefined();
    expect(await card(admin, 'standing')).toBeUndefined();
    expect(await card(null, 'standing', '?campus=rutgers')).toBeUndefined();
    // A suspended crew holds no place, as on the guild board.
    await prisma.guild.updateMany({ where: { slug: 'day-shift' }, data: { status: 'suspended' } });
    expect(await card(ana, 'standing')).toMatchObject({ rank: 1, of: 1 });
  });
});

describe('Quad', () => {
  it('tells the campus how a finished week went, naming its top painter by handle unless they are hidden', async () => {
    for (const [p, cells] of [[ana, [[1, 1], [2, 1]]], [ben, [[5, 5]]]] as const) for (const [x, y] of cells) expect(await place(world, p, x, y)).toBe(201);
    expect(await card(cat, 'result')).toBeUndefined();
    world.clock.now += HOUR;
    await prisma.canvas.update({ where: { id: canvasId }, data: { status: 'archived', archivedAt: new Date(world.clock.now) } });
    world.clock.now += HOUR;
    const told = await card(cat, 'result');
    expect(told).toMatchObject({ id: 'result:F26', kind: 'result', game: 'quad', term: 'F26', placements: 3, players: 2, top: { player: { handle: 'ana' }, placed: 2 } });
    expect(JSON.stringify(told)).not.toContain('displayName":"');
    expect(await card(null, 'result', '?campus=rutgers')).toMatchObject({ placements: 3 });
    // Hidden from the feed: the totals stay, the name goes.
    expect((await call(world, ana, 'PUT', '/api/v1/feed/me', { hidden: true })).status).toBeLessThan(300);
    expect(await card(cat, 'result')).toMatchObject({ placements: 3, players: 2, top: null });
    // The film: the canvas at moments of its own log, ending on how the week ended.
    const film = await call<feed.TimelapseResponse>(world, null, 'GET', '/api/v1/feed/timelapse/F26?campus=rutgers');
    expect(film.status, film.raw).toBe(200);
    expect(film.body).toMatchObject({ term: 'F26', width: 20, height: 20 });
    expect(film.body.frames).toHaveLength(3);
    const painted = film.body.frames.map((f) => [...Buffer.from(f, 'base64')].filter((b) => b !== 0).length);
    expect(painted).toEqual([1, 2, 3]);
    expect(film.body.palette[0]).toBe('');
    expect(film.body.palette.slice(1).every((c) => /^#[0-9a-f]{6}$/i.test(c))).toBe(true);
    // The campus can come from the session, so no shared cache may keep it; the reader's browser does.
    const again = await world.app.inject({ method: 'GET', url: '/api/v1/feed/timelapse/F26?campus=rutgers', headers: { host: PLATFORM_HOST } });
    expect(again.headers['cache-control']).toBe('private, max-age=86400, immutable');
    expect(again.json()).toEqual(film.body);
    expect((await call(world, cat, 'GET', '/api/v1/feed/timelapse/NOPE')).status).toBe(404);
    expect((await call(world, null, 'GET', '/api/v1/feed/timelapse/F26')).status).toBe(404);
    // Caught up after it ended: it is not news twice.
    expect((await call(world, cat, 'POST', '/api/v1/feed/seen', {})).status).toBe(204);
    world.clock.now += HOUR;
    expect(await card(cat, 'result')).toBeUndefined();
  });

  it("counts the reader's pixels painted over since they caught up", async () => {
    // The canvas keeps the database's own time, so this one runs on the real clock.
    const tick = () => new Promise((done) => setTimeout(done, 25));
    expect(await place(world, ana, 3, 3)).toBe(201);
    expect(await place(world, ana, 4, 3)).toBe(201);
    await tick();
    world.clock.now = Date.now();
    expect((await call(world, ana, 'POST', '/api/v1/feed/seen', {})).status).toBe(204);
    expect(await card(ana, 'territory')).toBeUndefined();
    await tick();
    expect(await place(world, ben, 3, 3, 5)).toBe(201);
    expect(await place(world, cat, 4, 3, 5)).toBe(201);
    world.clock.now = Date.now() + HOUR;
    expect(await card(ana, 'territory')).toEqual({ id: 'territory', kind: 'territory', cells: 2, painters: 2, where: 'top-left' });
    // Nobody else's card, and never a visitor's.
    expect(await card(ben, 'territory')).toBeUndefined();
    expect(await card(null, 'territory', '?campus=rutgers')).toBeUndefined();
    const order = (await read(ana)).map((c) => c.kind);
    expect(order[0]).toBe('today');
    expect(order[1]).toBe('territory');
  });
});
