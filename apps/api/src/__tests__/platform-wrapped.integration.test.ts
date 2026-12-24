// Semester Wrapped through the real app and database (docs/WRAPPED.md): every number on a card is
// read from stored rows, counts only its own player, campus and term, and stops at the midnight the
// cards open. Rows are written at the edges of the span so an off-by-one in any count fails here.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { wrapped } from '@quad/core';
import { TENANT_ID, call, makeWorld, outsider, place, platformRepo, prisma, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

// Spring 2027 at Rutgers–New Brunswick: classes from Jan 19, the last one on May 3.
const FROM = '2027-01-19T05:00:00.000Z'; // campus midnight, Jan 19 (EST)
const TO = '2027-05-03T04:00:00.000Z'; // campus midnight, May 3 (EDT)
const OPEN = '2027-05-03T16:00:00.000Z';
const before = (iso: string): Date => new Date(Date.parse(iso) - 1);
const day = (d: string): Date => new Date(`${d}T00:00:00.000Z`);

let world: World;
let canvasId: string;
let ana: Player;
let ben: Player;

const see = (p: Player | null) => call<wrapped.WrappedResponse>(world, p, 'GET', '/api/v1/wrapped');
const numberOf = async (p: Player, kind: wrapped.CardKind): Promise<number | undefined> => (await see(p)).body.cards.find((c) => c.kind === kind)?.n;

/** The edges of the span: the instant before it, its first instant, its last, and the first after. */
const EDGES: readonly (readonly [at: Date, counted: boolean])[] = [[before(FROM), false], [new Date(FROM), true], [before(TO), true], [new Date(TO), false]];

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await prisma.item.deleteMany({ where: { id: { startsWith: 'wr-' } } });
  canvasId = await seedWorld();
  world = await makeWorld({ at: '2027-02-10T17:00:00.000Z', sessionTtlSeconds: 200 * 24 * 3600 });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
});
afterAll(async () => {
  // Items stand apart from accounts, so they outlive a reset; the rows that point at them do not.
  await reset();
  await prisma.item.deleteMany({ where: { id: { startsWith: 'wr-' } } });
  await world?.app.close();
  await prisma.$disconnect();
});

describe('who and when', () => {
  it('asks for a sign-in', async () => {
    expect((await see(null)).status).toBe(401);
  });

  it('shows no cards before the last day of classes, only the day it opens', async () => {
    await prisma.activeDay.create({ data: { tenantId: TENANT_ID, userId: ana.userId, day: day('2027-02-01'), firstAt: new Date(), lastAt: new Date() } });
    const early = await see(ana);
    expect(early.status, early.raw).toBe(200);
    expect(early.body).toEqual({ state: 'early', campus: expect.any(String), term: { code: '2027SP', title: 'Spring 2027', opensOn: '2027-05-03' }, cards: [] });
    world.clock.now = Date.parse(TO) - 1;
    expect((await see(ana)).body.state).toBe('early');
    world.clock.now = Date.parse(TO);
    expect((await see(ana)).body).toMatchObject({ state: 'open', cards: [{ kind: 'days', n: 1 }] });
  });

  it('has no Wrapped for the fall before the campus launched, whatever was played then', async () => {
    await prisma.activeDay.create({ data: { tenantId: TENANT_ID, userId: ana.userId, day: day('2026-10-01'), firstAt: new Date(), lastAt: new Date() } });
    world.clock.now = Date.parse('2026-12-23T17:00:00.000Z');
    expect((await see(ana)).body).toEqual({ state: 'none', campus: expect.any(String), term: null, cards: [] });
  });

  it('gives a player who did nothing an open Wrapped with no cards', async () => {
    world.clock.now = Date.parse(OPEN);
    expect((await see(ana)).body).toMatchObject({ state: 'open', term: { title: 'Spring 2027' }, cards: [] });
  });

  it('reads the same numbers all summer: what happens after it opens is not counted', async () => {
    await prisma.activeDay.create({ data: { tenantId: TENANT_ID, userId: ana.userId, day: day('2027-02-01'), firstAt: new Date(), lastAt: new Date() } });
    world.clock.now = Date.parse(OPEN);
    const first = (await see(ana)).body;
    await prisma.activeDay.create({ data: { tenantId: TENANT_ID, userId: ana.userId, day: day('2027-05-03'), firstAt: new Date(), lastAt: new Date() } });
    await prisma.ledgerEntry.create({ data: { userId: ana.userId, delta: 500, balanceAfter: 500, kind: 'daily.score', idempotencyKey: 'late', createdAt: new Date(OPEN) } });
    world.clock.now = Date.parse('2027-07-04T16:00:00.000Z');
    expect((await see(ana)).body).toEqual(first);
  });
});

describe('each number, from its own rows', () => {
  it('days: campus days with a play, from the first day of classes to the day before it opens', async () => {
    const days = ['2027-01-18', '2027-01-19', '2027-03-01', '2027-05-02', '2027-05-03'];
    await prisma.activeDay.createMany({ data: days.map((d) => ({ tenantId: TENANT_ID, userId: ana.userId, day: day(d), firstAt: new Date(), lastAt: new Date() })) });
    await prisma.activeDay.create({ data: { tenantId: TENANT_ID, userId: ben.userId, day: day('2027-03-02'), firstAt: new Date(), lastAt: new Date() } });
    world.clock.now = Date.parse(OPEN);
    expect(await numberOf(ana, 'days')).toBe(3);
    expect(await numberOf(ben, 'days')).toBe(1);
  });

  it('streak: the longest run of those days, and no card for a run of one', async () => {
    const run = ['2027-02-01', '2027-02-02', '2027-02-03', '2027-02-04', '2027-02-10', '2027-02-11'];
    await prisma.activeDay.createMany({ data: run.map((d) => ({ tenantId: TENANT_ID, userId: ana.userId, day: day(d), firstAt: new Date(), lastAt: new Date() })) });
    // A run that starts before classes counts only its days inside the term.
    await prisma.activeDay.createMany({ data: ['2027-01-16', '2027-01-17', '2027-01-18', '2027-01-19', '2027-01-20'].map((d) => ({ tenantId: TENANT_ID, userId: ben.userId, day: day(d), firstAt: new Date(), lastAt: new Date() })) });
    world.clock.now = Date.parse(OPEN);
    expect(await numberOf(ana, 'streak')).toBe(4);
    expect(await numberOf(ben, 'streak')).toBe(2);
    const cy = await signIn(world, 'cyrus');
    await prisma.activeDay.create({ data: { tenantId: TENANT_ID, userId: cy.userId, day: day('2027-02-01'), firstAt: new Date(), lastAt: new Date() } });
    expect(await numberOf(cy, 'streak')).toBeUndefined();
  });

  it('daily: Daily games played to the end on a day inside the term', async () => {
    const run = (userId: string, d: string, finished: boolean) => ({ tenantId: TENANT_ID, userId, day: day(d), finishedAt: finished ? new Date() : null, provisional: finished ? 12 : null });
    await prisma.dailyRun.createMany({
      data: [run(ana.userId, '2027-01-18', true), run(ana.userId, '2027-01-19', true), run(ana.userId, '2027-02-01', false), run(ana.userId, '2027-05-02', true), run(ana.userId, '2027-05-03', true), run(ben.userId, '2027-02-01', true)],
    });
    // The settlement closes a run the player walked away from: a closing time and no score of their own.
    await prisma.dailyRun.create({ data: { tenantId: TENANT_ID, userId: ana.userId, day: day('2027-02-03'), finishedAt: new Date() } });
    // A guest's run belongs to nobody until an account claims it.
    await prisma.dailyRun.create({ data: { tenantId: TENANT_ID, day: day('2027-02-02'), guestKey: 'g'.repeat(64), finishedAt: new Date(), provisional: 9 } });
    world.clock.now = Date.parse(OPEN);
    expect(await numberOf(ana, 'daily')).toBe(2);
    expect(await numberOf(ben, 'daily')).toBe(1);
  });

  it('pixels: placements on the Quad, a Burst counted once, from the canvas log', async () => {
    // What the game itself writes for a placement is the row this count looks for. (The log stamps it
    // with the database's own clock, so the rows inside the term are written below.)
    expect(await place(world, ana, 1, 1)).toBe(201);
    expect(await prisma.pixelEvent.findFirstOrThrow({ where: { actorUserId: ana.userId }, select: { type: true, burstOf: true, tenantId: true } })).toEqual({ type: 'PixelPlaced', burstOf: null, tenantId: TENANT_ID });
    const seqFrom = 100;
    const row = (i: number, over: Record<string, unknown>) => ({ tenantId: TENANT_ID, canvasId, actorUserId: ana.userId, type: 'PixelPlaced', seq: seqFrom + i, x: 5, y: 5, newColor: 2, idempotencyKey: `wr-${i}`, ...over });
    await prisma.pixelEvent.createMany({
      data: [
        ...EDGES.map(([createdAt], i) => row(i, { createdAt })),
        // The other cells of a Burst are not plays of their own; a rollback is not a placement.
        row(10, { createdAt: new Date('2027-03-01T12:00:00Z'), burstOf: seqFrom + 1 }),
        row(11, { createdAt: new Date('2027-03-01T12:00:00Z'), type: 'PixelRolledBack' }),
        row(12, { createdAt: new Date('2027-03-01T12:00:00Z'), actorUserId: ben.userId }),
      ],
    });
    world.clock.now = Date.parse(OPEN);
    expect(await numberOf(ana, 'pixels')).toBe(2);
    expect(await numberOf(ben, 'pixels')).toBe(1);
  });

  it('matches: quick matches won, as the feed recorded them, on either side of the table', async () => {
    const won = (i: number, at: Date, winner: string, loser: string) => ({ tenantId: TENANT_ID, kind: 'quick.won', actorUserId: winner, subjectUserId: loser, ref: `wr-${i}`, at });
    await prisma.feedEvent.createMany({
      data: [
        ...EDGES.map(([at], i) => won(i, at, ana.userId, ben.userId)),
        won(10, new Date('2027-03-01T12:00:00Z'), ben.userId, ana.userId),
        // Being named in someone else's news is not a win, and other news is not a match.
        { tenantId: TENANT_ID, kind: 'daily.finished', actorUserId: ana.userId, ref: 'wr-d', at: new Date('2027-03-01T12:00:00Z') },
      ],
    });
    world.clock.now = Date.parse(OPEN);
    expect(await numberOf(ana, 'matches')).toBe(2);
    expect(await numberOf(ben, 'matches')).toBe(1);
  });

  it('drops and items: claims and locker items dated inside the term', async () => {
    const ids = EDGES.map((_, i) => `wr-pin-${i}`);
    await prisma.item.createMany({ data: [...ids, 'wr-shop'].map((id) => ({ id, kind: 'collectible', name: id, price: null, art: {} })) });
    for (const [i, [at]] of EDGES.entries()) {
      const drop = await prisma.drop.create({ data: { tenantId: TENANT_ID, code: `wr0000000${i}00`, name: 'd', place: 'p', itemId: ids[i] as string, startsAt: before(FROM), endsAt: new Date(OPEN), createdByUserId: ben.userId } });
      await prisma.dropClaim.create({ data: { dropId: drop.id, userId: ana.userId, tenantId: TENANT_ID, claimedAt: at } });
      await prisma.inventoryItem.create({ data: { userId: ana.userId, itemId: ids[i] as string, source: 'grant', acquiredAt: at } });
      if (i === 1) await prisma.dropClaim.create({ data: { dropId: drop.id, userId: ben.userId, tenantId: TENANT_ID, claimedAt: at } });
    }
    // An item that did not come from a drop still came into the locker.
    await prisma.inventoryItem.create({ data: { userId: ana.userId, itemId: 'wr-shop', source: 'purchase', acquiredAt: new Date('2027-03-01T12:00:00Z') } });
    world.clock.now = Date.parse(OPEN);
    expect(await numberOf(ana, 'drops')).toBe(2);
    expect(await numberOf(ana, 'items')).toBe(3);
    expect(await numberOf(ben, 'drops')).toBe(1);
    expect(await numberOf(ben, 'items')).toBeUndefined();
  });

  it('tickets: what came in through the ledger, with spending and refunds left out', async () => {
    let balance = 0;
    const entry = (i: number, delta: number, kind: string, createdAt: Date, userId = ana.userId) => ({ userId, delta, balanceAfter: (balance += delta), kind, idempotencyKey: `wr-${i}`, createdAt });
    const mid = new Date('2027-03-01T12:00:00Z');
    await prisma.ledgerEntry.createMany({
      data: [
        ...EDGES.map(([at], i) => entry(i, 100, 'daily.score', at)),
        entry(10, 45, 'streak.daily', mid),
        entry(11, -60, 'shop.purchase', mid),
        entry(12, 60, 'shop.refund', mid),
        entry(13, 7, 'daily.score', mid, ben.userId),
      ],
    });
    world.clock.now = Date.parse(OPEN);
    expect(await numberOf(ana, 'tickets')).toBe(245);
    expect(await numberOf(ben, 'tickets')).toBe(7);
  });
});

describe('one campus, one player', () => {
  it('never counts another campus\'s rows', async () => {
    const other = await outsider('zed');
    await prisma.activeDay.create({ data: { tenantId: 'ten_other', userId: ana.userId, day: day('2027-02-01'), firstAt: new Date(), lastAt: new Date() } });
    await prisma.feedEvent.create({ data: { tenantId: 'ten_other', kind: 'quick.won', actorUserId: ana.userId, ref: 'wr-x', at: new Date('2027-03-01T12:00:00Z') } });
    await prisma.dailyRun.create({ data: { tenantId: 'ten_other', userId: ana.userId, day: day('2027-02-01'), finishedAt: new Date(), provisional: 9 } });
    world.clock.now = Date.parse(OPEN);
    expect((await see(ana)).body.cards).toEqual([]);
    // The reader itself, asked for the other campus, finds only what is stored there.
    const stats = await platformRepo.wrapped.stats({ userId: other, tenantId: 'ten_other', from: new Date(FROM), to: new Date(TO), startsOn: '2027-01-19', opensOn: '2027-05-03' });
    expect(stats).toEqual({ days: [], dailies: 0, pixels: 0, matchesWon: 0, drops: 0, items: 0, tickets: 0 });
  });

  it('puts all eight numbers on one player\'s cards, in order', async () => {
    await prisma.activeDay.createMany({ data: ['2027-02-01', '2027-02-02'].map((d) => ({ tenantId: TENANT_ID, userId: ana.userId, day: day(d), firstAt: new Date(), lastAt: new Date() })) });
    await prisma.dailyRun.create({ data: { tenantId: TENANT_ID, userId: ana.userId, day: day('2027-02-01'), finishedAt: new Date(), provisional: 9 } });
    await prisma.pixelEvent.create({ data: { tenantId: TENANT_ID, canvasId, actorUserId: ana.userId, type: 'PixelPlaced', seq: 1, x: 1, y: 1, newColor: 3, idempotencyKey: 'wr-all', createdAt: new Date('2027-02-02T12:00:00Z') } });
    await prisma.feedEvent.create({ data: { tenantId: TENANT_ID, kind: 'quick.won', actorUserId: ana.userId, subjectUserId: ben.userId, ref: 'wr-all', at: new Date('2027-02-02T12:00:00Z') } });
    await prisma.item.create({ data: { id: 'wr-all', kind: 'collectible', name: 'pin', price: null, art: {} } });
    const drop = await prisma.drop.create({ data: { tenantId: TENANT_ID, code: 'wr0000000a11', name: 'd', place: 'p', itemId: 'wr-all', startsAt: before(FROM), endsAt: new Date(OPEN), createdByUserId: ben.userId } });
    await prisma.dropClaim.create({ data: { dropId: drop.id, userId: ana.userId, tenantId: TENANT_ID, claimedAt: new Date('2027-02-02T12:00:00Z') } });
    await prisma.inventoryItem.create({ data: { userId: ana.userId, itemId: 'wr-all', source: 'reward', acquiredAt: new Date('2027-02-02T12:00:00Z') } });
    await prisma.ledgerEntry.create({ data: { userId: ana.userId, delta: 30, balanceAfter: 30, kind: 'daily.score', idempotencyKey: 'wr-all', createdAt: new Date('2027-02-02T12:00:00Z') } });
    world.clock.now = Date.parse(OPEN);
    const cards = (await see(ana)).body.cards;
    expect(cards.map((c) => c.kind)).toEqual(['days', 'streak', 'daily', 'pixels', 'matches', 'drops', 'items', 'tickets']);
    expect(cards.find((c) => c.kind === 'days')?.n).toBe(2);
  });
});
