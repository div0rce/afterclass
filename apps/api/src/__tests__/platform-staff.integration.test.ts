// What the staff desk reads: the report queue with the reported thing in it, who is removed from
// which board, and the record of what staff did. Every endpoint is tried as every kind of caller.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform as contracts } from '@quad/core';
import { TENANT_ID, call, give, makeWorld, outsider, platformRepo, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let admin: Player;
let mod: Player;
let ana: Player;
let ben: Player;

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld();
  admin = await signIn(world, 'ada');
  mod = await signIn(world, 'moe');
  await promote(admin, 'admin');
  await promote(mod, 'moderator');
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const DRAWING = { type: 'pixels', palette: ['#ffd635'], rows: ['00', '00'] };
const reports = async (p: Player, status = 'open') => (await call<contracts.StaffReportsResponse>(world, p, 'GET', `/api/v1/staff/reports?status=${status}`)).body.reports;
const activity = async (p: Player) => (await call<contracts.StaffActivityResponse>(world, p, 'GET', '/api/v1/staff/activity')).body.entries;
const exclusions = async (p: Player) => (await call<contracts.StaffExclusionsResponse>(world, p, 'GET', '/api/v1/staff/scores/exclusions')).body.exclusions;
const report = (p: Player, targetType: string, target: string, reason: string, note?: string) =>
  call(world, p, 'POST', '/api/v1/reports/content', { targetType, target, reason, ...(note ? { note } : {}) });

async function foundGuild(owner: Player): Promise<string> {
  await give(owner, 100);
  const res = await call<{ slug: string }>(world, owner, 'POST', '/api/v1/guilds', { name: 'Night Owls', tag: 'OWL', description: 'We place at night.' });
  expect(res.status, res.raw).toBe(201);
  return res.body.slug;
}

describe('the report queue', () => {
  it('shows the player, the guild or the item that was reported', async () => {
    const owls = await foundGuild(ana);
    await platformRepo.economy.syncCatalog([{ id: 'hat', kind: 'avatar', name: 'Hat', rarity: 'common', price: 100, art: DRAWING }]);
    expect((await report(ben, 'player', 'ana', 'impersonation', 'Pretends to be staff.')).status).toBe(202);
    expect((await report(ben, 'guild', owls, 'abuse')).status).toBe(202);
    expect((await report(ben, 'item', 'hat', 'copyright')).status).toBe(202);

    const queue = await reports(mod);
    expect(queue.map((r) => [r.targetType, r.target, r.label, r.reason, r.reporter])).toEqual([
      ['player', 'ana', '@ana', 'impersonation', 'ben'], ['guild', owls, 'Night Owls', 'abuse', 'ben'], ['item', 'hat', 'Hat', 'copyright', 'ben'],
    ]);
    expect(queue[0]).toMatchObject({ note: 'Pretends to be staff.', card: { handle: 'ana', guildTag: 'OWL' } });
    expect(queue[0]?.guild ?? queue[0]?.item).toBeUndefined();
    expect(queue[1]?.guild).toEqual({ name: 'Night Owls', tag: 'OWL', description: 'We place at night.', status: 'active' });
    expect(queue[2]?.item).toEqual({ kind: 'avatar', name: 'Hat', art: DRAWING, status: 'active', source: 'catalog' });

    // Acting on the guild answers its report and shows the new standing on the closed one.
    expect((await call(world, mod, 'POST', `/api/v1/staff/guilds/${owls}/suspend`, { reason: 'Abusive description.' })).status).toBe(200);
    expect((await reports(mod)).map((r) => r.targetType)).toEqual(['player', 'item']);
    expect((await reports(mod, 'resolved'))[0]?.guild?.status).toBe('suspended');

    const [first, second] = await reports(mod);
    expect((await call(world, mod, 'POST', `/api/v1/staff/reports/${first?.id}`, { status: 'dismissed' })).status).toBe(200);
    expect((await call(world, mod, 'POST', `/api/v1/staff/reports/${second?.id}`, { status: 'resolved' })).status).toBe(200);
    expect((await call(world, mod, 'POST', `/api/v1/staff/reports/${second?.id}`, { status: 'resolved' })).status).toBe(404);
    expect(await reports(mod)).toEqual([]);
    expect((await reports(mod, 'dismissed')).map((r) => r.target)).toEqual(['ana']);
  });
});

describe('the list of removed players', () => {
  it('shows who is off which board, why and by whom, until it is lifted', async () => {
    expect(await exclusions(mod)).toEqual([]);
    expect((await call(world, mod, 'PUT', '/api/v1/staff/scores/exclusions/ana', { board: 'quad.placed', reason: 'Scripted placements.' })).status).toBe(200);
    expect((await call(world, admin, 'PUT', '/api/v1/staff/scores/exclusions/ben', { reason: 'Many accounts.' })).status).toBe(200);
    const listed = await exclusions(mod);
    expect(listed.map((e) => [e.handle, e.board, e.reason, e.by]).sort()).toEqual([
      ['ana', 'quad.placed', 'Scripted placements.', 'moe'], ['ben', '*', 'Many accounts.', 'ada'],
    ]);
    expect(listed.every((e) => !Number.isNaN(Date.parse(e.at)))).toBe(true);

    expect((await call(world, mod, 'DELETE', '/api/v1/staff/scores/exclusions/ana', { board: 'quad.placed', reason: 'Cleared on review.' })).status).toBe(200);
    expect((await exclusions(admin)).map((e) => e.handle)).toEqual(['ben']);
  });

  it('never lists another university\'s players', async () => {
    const stranger = await outsider('zed');
    await prisma.leaderboardExclusion.create({ data: { tenantId: 'ten_other', userId: stranger, boardId: '*', reason: 'Elsewhere.', createdByUserId: stranger } });
    expect(await exclusions(admin)).toEqual([]);
  });
});

describe('the record of what staff did', () => {
  it('lists every kind of action, newest first, with who and why', async () => {
    const owls = await foundGuild(ana);
    expect((await report(ben, 'player', 'ana', 'spam')).status).toBe(202);
    const [open] = await reports(mod);

    expect((await call(world, mod, 'POST', `/api/v1/staff/reports/${open?.id}`, { status: 'dismissed' })).status).toBe(200);
    expect((await call(world, mod, 'POST', `/api/v1/staff/guilds/${owls}/suspend`, { reason: 'Under review.' })).status).toBe(200);
    expect((await call(world, mod, 'POST', `/api/v1/staff/guilds/${owls}/restore`, { reason: 'Cleared.' })).status).toBe(200);
    expect((await call(world, mod, 'PUT', '/api/v1/staff/scores/exclusions/ben', { reason: 'Botting.' })).status).toBe(200);
    expect((await call(world, mod, 'DELETE', '/api/v1/staff/scores/exclusions/ben', { reason: 'Mistake.' })).status).toBe(200);
    const adjust = { handle: 'ana', delta: 40, reason: 'Make-good for an outage.' };
    expect((await call(world, admin, 'POST', '/api/v1/staff/tickets', adjust, { 'idempotency-key': 'adj-1' })).status).toBe(200);
    // The same adjustment sent again is the same adjustment: one record.
    expect((await call(world, admin, 'POST', '/api/v1/staff/tickets', adjust, { 'idempotency-key': 'adj-1' })).status).toBe(200);
    const sent = await call<{ id: string }>(world, ben, 'POST', '/api/v1/workshop', { kind: 'avatar', name: 'Sun Hat', price: 100, art: DRAWING });
    expect((await call(world, mod, 'POST', `/api/v1/staff/workshop/${sent.body.id}/reject`, { note: 'Too plain.' })).status).toBe(200);

    const entries = await activity(mod);
    expect(entries.map((e) => [e.action, e.target, e.by, e.reason ?? null])).toEqual([
      ['workshop.reject', 'Sun Hat', 'moe', 'Too plain.'],
      ['tickets.adjust', '@ana', 'ada', 'Make-good for an outage.'],
      ['scores.restore', '@ben', 'moe', 'Mistake.'],
      ['scores.exclude', '@ben', 'moe', 'Botting.'],
      ['guild.restore', 'Night Owls', 'moe', 'Cleared.'],
      ['guild.suspend', 'Night Owls', 'moe', 'Under review.'],
      ['report.dismiss', 'a report', 'moe', null],
    ]);
    expect(entries.every((e) => !Number.isNaN(Date.parse(e.at)) && e.id.length > 0)).toBe(true);
    expect(JSON.stringify(entries)).not.toMatch(/@rutgers\.edu/);
  });

  it('records a refund, and nothing for a request that was refused', async () => {
    await platformRepo.economy.syncCatalog([{ id: 'hat', kind: 'avatar', name: 'Hat', rarity: 'common', price: 100, art: DRAWING }]);
    await give(ana, 100);
    expect((await call(world, ana, 'POST', '/api/v1/shop/hat/buy', undefined, { 'idempotency-key': 'buy-1' })).status).toBe(201);
    expect((await call(world, mod, 'POST', '/api/v1/staff/refunds', { handle: 'ana', itemId: 'hat', reason: 'Bought by mistake.' })).status).toBe(403);
    expect((await call(world, admin, 'POST', '/api/v1/staff/refunds', { handle: 'ben', itemId: 'hat', reason: 'Does not own it.' })).status).toBe(404);
    expect(await activity(admin)).toEqual([]);
    expect((await call(world, admin, 'POST', '/api/v1/staff/refunds', { handle: 'ana', itemId: 'hat', reason: 'Bought by mistake.' })).status).toBe(200);
    expect((await activity(admin)).map((e) => [e.action, e.target, e.by, e.reason])).toEqual([['tickets.refund', '@ana', 'ada', 'Bought by mistake.']]);
  });

  it('shows only what happened at this university', async () => {
    const stranger = await outsider('zed');
    await platformRepo.staff.audit({ tenantId: 'ten_other', actorId: stranger, action: 'guild.suspend', targetType: 'guild', targetId: 'gld_elsewhere', details: { label: 'Elsewhere' } });
    // Our own admin acting at another university: theirs to see, not ours.
    await platformRepo.staff.audit({ tenantId: 'ten_other', actorId: admin.userId, action: 'guild.disband', targetType: 'guild', targetId: 'gld_elsewhere', details: { label: 'Elsewhere' } });
    // Platform-wide work (schools) belongs to no university's desk.
    await platformRepo.staff.audit({ actorId: admin.userId, action: 'school.approve', targetType: 'school', targetId: 'sch_1' });
    expect((await call(world, mod, 'PUT', '/api/v1/staff/scores/exclusions/ben', { reason: 'Botting.' })).status).toBe(200);
    expect((await activity(admin)).map((e) => e.action)).toEqual(['scores.exclude']);
    expect(await prisma.staffAction.findFirstOrThrow({ where: { action: 'scores.exclude' }, select: { tenantId: true } })).toEqual({ tenantId: TENANT_ID });
  });

  it('records an action once, and nothing when it changed nothing', async () => {
    const owls = await foundGuild(ana);
    for (let i = 0; i < 2; i++) {
      expect((await call(world, mod, 'POST', `/api/v1/staff/guilds/${owls}/suspend`, { reason: 'Under review.' })).status).toBe(200);
      expect((await call(world, mod, 'PUT', '/api/v1/staff/scores/exclusions/ben', { reason: 'Botting.' })).status).toBe(200);
    }
    expect((await call(world, mod, 'DELETE', '/api/v1/staff/scores/exclusions/ana', { reason: 'Never removed.' })).status).toBe(404);
    expect((await call(world, mod, 'POST', '/api/v1/staff/reports/none', { status: 'resolved' })).status).toBe(404);
    expect((await activity(mod)).map((e) => e.action)).toEqual(['scores.exclude', 'guild.suspend']);
    expect(await prisma.staffAction.count({ where: { tenantId: TENANT_ID } })).toBe(2);
  });

  it('pages the record and the removals with a cursor', async () => {
    for (const handle of ['ana', 'ben', 'moe']) {
      expect((await call(world, admin, 'PUT', `/api/v1/staff/scores/exclusions/${handle}`, { reason: 'Botting.' })).status).toBe(200);
    }
    const page = async <T extends { nextCursor: string | null }>(url: string, pick: (r: T) => readonly unknown[]) => {
      const seen: unknown[] = [];
      let next: string | null = '';
      while (next !== null) {
        const res = await call<T>(world, mod, 'GET', `${url}?limit=2${next ? `&before=${encodeURIComponent(next)}` : ''}`);
        expect(res.status, res.raw).toBe(200);
        expect(pick(res.body).length).toBeLessThanOrEqual(2);
        seen.push(...pick(res.body));
        next = res.body.nextCursor;
      }
      return seen;
    };
    expect(await page<contracts.StaffActivityResponse>('/api/v1/staff/activity', (r) => r.entries.map((e) => e.target))).toEqual(['@moe', '@ben', '@ana']);
    expect(await page<contracts.StaffExclusionsResponse>('/api/v1/staff/scores/exclusions', (r) => r.exclusions.map((e) => e.handle))).toEqual(['moe', 'ben', 'ana']);
    // The largest page, as the full list asks for it, still says there is more.
    await prisma.staffAction.createMany({ data: Array.from({ length: 100 }, (_, i) => ({ tenantId: TENANT_ID, actorId: mod.userId, action: 'scores.exclude', targetType: 'user', targetId: `u${i}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)) })) });
    const full = await call<contracts.StaffActivityResponse>(world, mod, 'GET', '/api/v1/staff/activity?limit=100');
    expect(full.body.entries).toHaveLength(100);
    expect(full.body.nextCursor).not.toBeNull();
    const rest = await call<contracts.StaffActivityResponse>(world, mod, 'GET', `/api/v1/staff/activity?limit=100&before=${encodeURIComponent(full.body.nextCursor ?? '')}`);
    expect([rest.body.entries.length, rest.body.nextCursor]).toEqual([3, null]);
    expect((await call(world, mod, 'GET', '/api/v1/staff/activity?before=yesterday')).status).toBe(422);
    expect((await call(world, mod, 'GET', '/api/v1/staff/scores/exclusions?before=yesterday')).status).toBe(422);
  });

  it('holds each staff account to a budget on the desk', async () => {
    let last = 0;
    for (let i = 0; i < 121; i++) last = (await call(world, mod, 'GET', '/api/v1/staff/activity')).status;
    expect(last).toBe(429);
    // The budget is the account's: another moderator still reads.
    expect((await call(world, admin, 'GET', '/api/v1/staff/scores/exclusions')).status).toBe(200);
  });
});

describe('only staff', () => {
  it('reach the desk, and only admins reach tickets and text counts', async () => {
    const owls = await foundGuild(ana);
    type Try = readonly ['GET' | 'POST' | 'PUT' | 'DELETE', string, unknown, 'moderator' | 'admin'];
    const tries: Try[] = [
      ['GET', '/api/v1/staff/reports', undefined, 'moderator'],
      ['POST', '/api/v1/staff/reports/none', { status: 'resolved' }, 'moderator'],
      ['POST', `/api/v1/staff/guilds/${owls}/suspend`, { reason: 'Why not.' }, 'moderator'],
      ['GET', '/api/v1/staff/activity', undefined, 'moderator'],
      ['GET', '/api/v1/staff/scores/exclusions', undefined, 'moderator'],
      ['PUT', '/api/v1/staff/scores/exclusions/ben', { reason: 'Why not.' }, 'moderator'],
      ['DELETE', '/api/v1/staff/scores/exclusions/ben', { reason: 'Why not.' }, 'moderator'],
      ['GET', '/api/v1/staff/workshop', undefined, 'moderator'],
      ['GET', '/api/v1/staff/events', undefined, 'moderator'],
      ['GET', '/api/v1/staff/ledger?handle=ana', undefined, 'admin'],
      ['POST', '/api/v1/staff/tickets', { handle: 'ana', delta: 5, reason: 'Why not.' }, 'admin'],
      ['POST', '/api/v1/staff/refunds', { handle: 'ana', itemId: 'hat', reason: 'Why not.' }, 'admin'],
      ['GET', '/api/v1/staff/texts/stats', undefined, 'admin'],
    ];
    const headers = { 'idempotency-key': 'role-check' };
    for (const [method, url, payload, need] of tries) {
      expect((await call(world, null, method, url, payload, headers)).status, `signed out ${method} ${url}`).toBe(401);
      expect((await call(world, ben, method, url, payload, headers)).status, `player ${method} ${url}`).toBe(403);
      if (need === 'admin') expect((await call(world, mod, method, url, payload, headers)).status, `moderator ${method} ${url}`).toBe(403);
    }
    // None of it happened.
    expect(await prisma.staffAction.count()).toBe(0);
    expect(await prisma.leaderboardExclusion.count()).toBe(0);
    expect(await prisma.guild.findFirstOrThrow({ select: { status: true } })).toEqual({ status: 'active' });
    expect(await prisma.ledgerEntry.count({ where: { kind: 'adjustment' } })).toBe(0);

    for (const [method, url, payload, need] of tries) {
      const res = await call(world, need === 'admin' ? admin : mod, method, url, payload, headers);
      expect([401, 403], `${need} ${method} ${url}: ${res.raw}`).not.toContain(res.status);
    }
  });
});
