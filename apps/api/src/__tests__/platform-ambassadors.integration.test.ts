// Campus ambassadors (docs/AMBASSADORS.md): who may apply and decide, that a real sign-up pays once
// and only a real one, that the board is the campus's own, and when a certificate is issued.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { CATALOG } from '../platform/catalog.js';
import { TENANT_ID, call, makeWorld, outsider, place, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

// Fall 2026 at Rutgers: the term ends at midnight New York time on 1 January 2027.
const DURING = '2026-11-10T15:00:00.000Z';
const AFTER = Date.parse('2027-01-03T15:00:00.000Z');
const LONG_SESSION = 90 * 24 * 3600;

let world: World;
let ana: Player;
let admin: Player;
let spot = 0;

const codeOf = async (p: Player): Promise<string> => (await prisma.user.findUniqueOrThrow({ where: { id: p.userId }, select: { referralCode: true } })).referralCode ?? '';
const paid = async (p: Player): Promise<number> => (await prisma.ledgerEntry.aggregate({ where: { userId: p.userId, kind: 'ambassador.signup' }, _sum: { delta: true } }))._sum.delta ?? 0;
const page = (p: Player) => call<platform.AmbassadorsResponse>(world, p, 'GET', '/api/v1/ambassadors');
const apply = (p: Player, reason = 'I run the board game club and want people there to play.') => call(world, p, 'POST', '/api/v1/ambassadors/apply', { reason });
const staffList = (p: Player, status = 'pending') => call<platform.StaffAmbassadorsResponse>(world, p, 'GET', `/api/v1/staff/ambassadors?status=${status}`);
const decide = (p: Player, id: string, action: string, reason?: string) => call(world, p, 'POST', `/api/v1/staff/ambassadors/${id}/${action}`, reason ? { reason } : {});
const play = (p: Player): Promise<number> => place(world, p, spot % 20, Math.floor(spot++ / 20));
const rowOf = async (p: Player): Promise<string> => (await prisma.ambassador.findFirstOrThrow({ where: { userId: p.userId } })).id;
const certificate = (p: Player) => call<platform.AmbassadorCertificate>(world, p, 'GET', '/api/v1/ambassadors/certificate/F26');

/** Apply and be approved. */
async function appoint(p: Player): Promise<string> {
  expect((await apply(p)).status).toBe(201);
  const id = await rowOf(p);
  expect((await decide(admin, id, 'approve')).status).toBe(200);
  return id;
}

/** A new student signs up through someone's link. */
const recruit = async (name: string, code: string): Promise<Player> => signIn(world, name, { ref: code });

async function fresh(rewards?: unknown): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  await platformRepo.economy.syncCatalog(CATALOG.filter((i) => i.id === 'frm_ambassador'));
  spot = 0;
  world = await makeWorld({ at: DURING, sessionTtlSeconds: LONG_SESSION, ...(rewards ? { rewards } : {}) });
  ana = await signIn(world, 'ana');
  admin = await signIn(world, 'dean');
  await promote(admin, 'admin');
}

beforeEach(() => fresh());
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('applying and deciding', () => {
  it('a player applies once per term with a reason; only an admin of the campus decides', async () => {
    expect((await call(world, null, 'POST', '/api/v1/ambassadors/apply', { reason: 'Let me in please, I know everyone.' })).status).toBe(401);
    expect((await apply(ana, 'pls')).status).toBe(422);
    expect((await apply(ana)).status).toBe(201);
    expect((await apply(ana)).status).toBe(409);
    expect((await page(ana)).body.me).toMatchObject({ status: 'pending' });
    expect((await page(ana)).body.me?.link).toBeUndefined();

    const id = await rowOf(ana);
    const mod = await signIn(world, 'mona');
    await promote(mod, 'moderator');
    for (const who of [ana, mod]) {
      expect((await staffList(who)).status).toBe(403);
      expect((await decide(who, id, 'approve')).status).toBe(403);
    }
    // An admin of another university cannot reach it: it is not theirs.
    await prisma.ambassador.create({ data: { tenantId: 'ten_other', userId: await outsider('olga'), term: 'F26', termStartsAt: new Date('2026-09-01'), termEndsAt: new Date('2027-01-01'), reason: 'Elsewhere entirely.' } });
    const theirs = (await prisma.ambassador.findFirstOrThrow({ where: { tenantId: 'ten_other' } })).id;
    expect((await decide(admin, theirs, 'approve')).status).toBe(404);

    const list = await staffList(admin);
    expect(list.body.ambassadors.map((a) => [a.card.handle, a.reason])).toEqual([['ana', 'I run the board game club and want people there to play.']]);
    expect((await decide(admin, id, 'decline')).status).toBe(422); // declining needs a reason
    expect((await decide(admin, id, 'approve')).status).toBe(200);
    expect((await decide(admin, id, 'approve')).status).toBe(404); // a double click acts once
    expect((await page(ana)).body.me).toMatchObject({ status: 'active', numbers: { opens: 0, signups: 0, played: 0 } });
    expect((await page(ana)).body.me?.link).toMatch(/\/r\/[0-9A-F]+$/);
    expect(await prisma.notification.count({ where: { userId: ana.userId, type: 'ambassador.approved' } })).toBe(1);
    expect(await prisma.staffAction.count({ where: { action: 'ambassador.approve', targetId: ana.userId } })).toBe(1);

    // The badge shows while active and goes with a removal.
    const ben = await signIn(world, 'ben');
    const seen = async () => (await call<platform.PlayerProfile>(world, ben, 'GET', '/api/v1/players/ana')).body.ambassador;
    expect(await seen()).toEqual({ term: 'Fall 2026' });
    expect((await decide(admin, id, 'remove', 'Spammed the dining hall group chat.')).status).toBe(200);
    expect(await seen()).toBeUndefined();
    expect((await page(ana)).body.me?.link).toBeUndefined();
  });

  it('a load-test account cannot apply', async () => {
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    expect((await apply(ana)).status).toBe(403);
  });
});

describe('real sign-ups and their reward', () => {
  it('pays once per real sign-up who plays, through the ledger, with the frame, however the plays race', async () => {
    await appoint(ana);
    const code = await codeOf(ana);
    // Two opens of the link by visitors.
    for (let i = 0; i < 2; i++) await call(world, null, 'POST', '/api/v1/visits', { source: 'invite', medium: 'link' }, { cookie: `ac_ref=${code}` });
    const ben = await recruit('ben', code);
    const cal = await recruit('cal', code);
    expect((await page(ana)).body.me?.numbers).toEqual({ opens: 2, signups: 2, played: 0 });
    expect(await paid(ana)).toBe(0);

    const statuses = await Promise.all([0, 1, 2, 3, 4].map(() => play(ben)));
    expect(statuses).toContain(201);
    expect(await paid(ana)).toBe(100);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'ambassador.signup' } })).toBe(1);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId, itemId: 'frm_ambassador' } })).toBe(1);
    expect((await page(ana)).body.me?.numbers).toEqual({ opens: 2, signups: 2, played: 1 });

    await play(cal);
    await play(cal);
    expect(await paid(ana)).toBe(200);
    expect(await prisma.inventoryItem.count({ where: { userId: ana.userId, itemId: 'frm_ambassador' } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: ana.userId, type: 'ambassador.signup' } })).toBe(2);
    // The ordinary invite payment is still paid as always.
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, kind: 'referral.platform' } })).toBe(2);
  });

  it('pays nothing for a sign-up before approval, a load-test account, or yourself', async () => {
    expect((await apply(ana)).status).toBe(201);
    const code = await codeOf(ana);
    const early = await recruit('early', code); // signed up while ana was only pending
    world.clock.now += 60_000;
    await decide(admin, await rowOf(ana), 'approve');
    await play(early);

    const bot = await recruit('bot', code);
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    await play(bot);

    // Her own second address through her own link.
    const self = await signIn(world, 'ana2', { email: ana.email.replace('@rutgers.edu', '@scarletmail.rutgers.edu'), ref: code });
    await play(self);

    expect(await paid(ana)).toBe(0);
    expect((await page(ana)).body.me?.numbers).toEqual({ opens: 0, signups: 0, played: 0 }); // before approval, load-test, or yourself: none is one

    // A real sign-up that is later found to be a load-test account stops counting.
    const dan = await recruit('dan', code);
    await play(dan);
    expect((await page(ana)).body.me?.numbers?.played).toBe(1);
    await prisma.user.update({ where: { id: dan.userId }, data: { isSynthetic: true } });
    expect((await page(ana)).body.me?.numbers?.played).toBe(0);

    // An ambassador later found to be a load-test account is paid nothing more.
    const eve = await recruit('eve', code);
    expect(await paid(ana)).toBe(100); // dan's, paid while he still looked real
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    await play(eve);
    expect(await prisma.platformReferral.count({ where: { referredUserId: eve.userId, status: 'qualified' } })).toBe(1);
    expect(await paid(ana)).toBe(100);
  });

  it('stops paying at the term cap but keeps counting', async () => {
    await fresh({ ambassador: { termCap: 1 } });
    await appoint(ana);
    const code = await codeOf(ana);
    for (const name of ['ben', 'cal']) await play(await recruit(name, code));
    expect(await paid(ana)).toBe(100);
    expect((await page(ana)).body.me?.numbers?.played).toBe(2);
  });

  it('keeps the cap on bonuses paid: a paid account later marked as a load-test one frees no slot', async () => {
    await fresh({ ambassador: { termCap: 1 } });
    await appoint(ana);
    const code = await codeOf(ana);
    const ben = await recruit('ben', code);
    await play(ben);
    expect(await paid(ana)).toBe(100);
    await prisma.user.update({ where: { id: ben.userId }, data: { isSynthetic: true } });
    await play(await recruit('cal', code));
    expect(await paid(ana)).toBe(100);
    expect((await page(ana)).body.me?.numbers?.played).toBe(1); // cal counts; ben, now a load-test account, does not
  });

  it('stops counting for the program when staff remove the ambassador', async () => {
    const id = await appoint(ana);
    const code = await codeOf(ana);
    await play(await recruit('ben', code));
    world.clock.now += 60_000;
    expect((await decide(admin, id, 'remove', 'Asked to step down.')).status).toBe(200);
    world.clock.now += 60_000;
    await play(await recruit('cal', code)); // after removal: an ordinary invite now
    const [row] = (await staffList(admin, 'removed')).body.ambassadors;
    expect(row?.numbers).toMatchObject({ signups: 1, played: 1 });
  });

  it('pays nothing once the term is over', async () => {
    await appoint(ana);
    const ben = await recruit('ben', await codeOf(ana));
    world.clock.now = AFTER;
    await play(ben);
    expect(await prisma.platformReferral.count({ where: { referrerUserId: ana.userId, status: 'qualified' } })).toBe(1);
    expect(await paid(ana)).toBe(0);
    // Nor does it count: the sign-up played after the term was over.
    expect((await page(ana)).body.past).toEqual([{ term: 'F26', name: 'Fall 2026', played: 0, certificate: false }]);
  });
});

describe('the staff list', () => {
  it('lists one term at a time, the current one by default, and names every term with applications', async () => {
    await appoint(ana);
    const old = await signIn(world, 'olga');
    await prisma.ambassador.create({
      data: { tenantId: (await prisma.ambassador.findFirstOrThrow({ where: { userId: ana.userId } })).tenantId, userId: old.userId, term: 'S26', termStartsAt: new Date('2026-01-01T05:00:00Z'), termEndsAt: new Date('2026-06-01T04:00:00Z'), status: 'active', reason: 'Spring.', appliedAt: new Date('2026-02-01T00:00:00Z'), approvedAt: new Date('2026-02-02T00:00:00Z') },
    });
    const now = (await staffList(admin, 'active')).body;
    expect(now.term).toBe('F26');
    expect(now.terms).toEqual(['F26', 'S26']);
    expect(now.ambassadors.map((a) => a.term)).toEqual(['F26']);
    const spring = (await call<platform.StaffAmbassadorsResponse>(world, admin, 'GET', '/api/v1/staff/ambassadors?status=active&term=S26')).body;
    expect(spring.ambassadors.map((a) => a.term)).toEqual(['S26']);
  });
});

describe('the campus board', () => {
  it('ranks this campus\'s active ambassadors by real sign-ups who played, and nobody else', async () => {
    const bo = await signIn(world, 'bob');
    const cy = await signIn(world, 'cyd');
    await appoint(ana);
    await appoint(bo);
    expect((await apply(cy)).status).toBe(201); // pending: not on the board
    for (const name of ['bb1', 'bb2']) await play(await recruit(name, await codeOf(bo)));
    await play(await recruit('aa1', await codeOf(ana)));
    // Another campus's ambassador with plenty of sign-ups.
    await prisma.ambassador.create({ data: { tenantId: 'ten_other', userId: await outsider('olga'), term: 'F26', termStartsAt: new Date('2026-09-01'), termEndsAt: new Date('2027-01-01'), reason: 'Elsewhere entirely.', status: 'active', approvedAt: new Date('2026-09-02') } });

    const board = (await page(ana)).body.board;
    expect(board.map((b) => [b.card.handle, b.played, b.me])).toEqual([['bob', 2, false], ['ana', 1, true]]);
    const synthetic = await signIn(world, 'synth');
    await appoint(synthetic);
    await prisma.user.update({ where: { id: synthetic.userId }, data: { isSynthetic: true } });
    expect((await page(ana)).body.board.map((b) => b.card.handle)).toEqual(['bob', 'ana']);

    // The same gate as every board: taken off the boards, suspended, or blocked, and they are not on it.
    await prisma.leaderboardExclusion.create({ data: { tenantId: TENANT_ID, userId: bo.userId, reason: 'Paid for sign-ups.', createdByUserId: admin.userId } });
    expect((await page(ana)).body.board.map((b) => b.card.handle)).toEqual(['ana']);
    await prisma.leaderboardExclusion.deleteMany({});
    await prisma.membership.updateMany({ where: { userId: bo.userId }, data: { status: 'suspended' } });
    expect((await page(ana)).body.board.map((b) => b.card.handle)).toEqual(['ana']);
  });
});

describe('the certificate', () => {
  it('is issued only for an ended term, to an ambassador still in good standing with a real sign-up', async () => {
    const bo = await signIn(world, 'bob');
    const cy = await signIn(world, 'cyd');
    await appoint(ana);
    const boId = await appoint(bo);
    await appoint(cy); // no sign-ups
    for (const name of ['aa1', 'aa2']) await play(await recruit(name, await codeOf(ana)));
    await play(await recruit('bb1', await codeOf(bo)));
    await decide(admin, boId, 'remove', 'Paid people to sign up.');

    expect((await certificate(ana)).status).toBe(404); // the term has not ended
    world.clock.now = AFTER;
    const cert = await certificate(ana);
    expect(cert.status).toBe(200);
    expect(cert.body).toMatchObject({
      term: 'F26', termName: 'Fall 2026', numbers: { signups: 2, played: 2 }, resumeLine: 'Campus Ambassador, Afterclass — brought 2 students who played', from: '2026-11-10', to: '2026-12-31',
    });
    expect((await certificate(bo)).status).toBe(404);
    expect((await certificate(cy)).status).toBe(404);
    expect((await page(ana)).body.past).toEqual([{ term: 'F26', name: 'Fall 2026', played: 2, certificate: true }]);
    expect((await page(cy)).body.past).toEqual([{ term: 'F26', name: 'Fall 2026', played: 0, certificate: false }]);
    // A new term: Spring 2027, and nobody is an ambassador of it yet.
    expect((await page(ana)).body).toMatchObject({ term: { label: 'S27', name: 'Spring 2027' }, me: null, board: [] });
  });
});
