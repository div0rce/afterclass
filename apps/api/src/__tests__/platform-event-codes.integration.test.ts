// Invite-only events and their access codes, against a real Postgres and the real app
// (docs/EVENTS.md §3a): codes are stored hashed, used at most as often as they allow, expire, can be
// revoked, and many players racing for the last use get exactly that many entries.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform as contracts } from '@quad/core';
import { call, makeWorld, prisma, promote, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const NOW = '2026-12-01T18:00:00.000Z';
const TIMES = {
  registrationOpensAt: '2026-12-02T00:00:00.000Z',
  registrationClosesAt: '2026-12-04T00:00:00.000Z',
  startsAt: '2026-12-05T00:00:00.000Z',
  endsAt: '2026-12-07T00:00:00.000Z',
};
const OPEN = '2026-12-03T12:00:00.000Z';

type Err = { error?: { code: string; details?: { reason?: string } } };

let world: World;
let admin: Player;
let mod: Player;
let players: Player[];

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 90 * 24 * 3600 });
  admin = await signIn(world, 'ada');
  mod = await signIn(world, 'moe');
  await promote(admin, 'admin');
  await promote(mod, 'moderator');
  players = [];
  for (const name of ['ana', 'ben', 'cat', 'dan', 'eve', 'fay']) players.push(await signIn(world, name));
});
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const goto = (iso: string): void => {
  world.clock.now = Date.parse(iso);
};

async function inviteOnlyEvent(inviteOnly = true): Promise<string> {
  const made = await call<{ slug: string }>(world, admin, 'POST', '/api/v1/staff/events', {
    title: 'Secret Rush', description: 'Bring your code.', format: 'leaderboard', entryKind: 'solo', gameId: 'quad', ...TIMES, prizes: [{ rank: 1, tickets: 50 }], inviteOnly,
  });
  expect(made.status, made.raw).toBe(201);
  expect((await call(world, admin, 'POST', `/api/v1/staff/events/${made.body.slug}/publish`)).status).toBe(200);
  return made.body.slug;
}

const makeCode = (slug: string, maxUses: number, expiresAt = '2026-12-03T18:00:00.000Z', by: Player = mod) =>
  call<contracts.StaffEventCodeCreated & Err>(world, by, 'POST', `/api/v1/staff/events/${slug}/codes`, { maxUses, expiresAt });
const enter = (p: Player, slug: string, code?: string) => call<Err>(world, p, 'POST', `/api/v1/events/${slug}/enter`, code === undefined ? undefined : { code });
const reason = (res: { body: Err }): string | undefined => res.body.error?.details?.reason;

describe('invite-only events', () => {
  it('needs a code to enter, and says so on the page', async () => {
    const slug = await inviteOnlyEvent();
    goto(OPEN);
    const page = await call<contracts.EventDetail>(world, players[0]!, 'GET', `/api/v1/events/${slug}`);
    expect(page.body.inviteOnly).toBe(true);
    expect(page.body.viewer).toMatchObject({ canEnter: false, refusal: 'code_required' });
    expect(reason(await enter(players[0]!, slug))).toBe('code_required');
    expect(reason(await enter(players[0]!, slug, 'not a code'))).toBe('code_invalid');
    expect(reason(await enter(players[0]!, slug, 'ABCD-EFGH-JKMN'))).toBe('code_invalid');
  });

  it('stores only a hash, shows the code once, and lets it in however it is typed', async () => {
    const slug = await inviteOnlyEvent();
    const made = await makeCode(slug, 1);
    expect(made.status, made.raw).toBe(201);
    expect(made.body.code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    const stored = await prisma.eventAccessCode.findMany();
    expect(JSON.stringify(stored)).not.toContain(made.body.code.replace(/-/g, ''));
    const listed = await call<contracts.StaffEventCodesResponse>(world, mod, 'GET', `/api/v1/staff/events/${slug}/codes`);
    expect(listed.raw).not.toContain(made.body.code);
    expect(listed.body.codes).toEqual([expect.objectContaining({ id: made.body.id, maxUses: 1, uses: 0 })]);
    expect(JSON.stringify(await prisma.staffAction.findFirst({ where: { action: 'event.code.create' } }))).not.toContain(made.body.code);

    goto(OPEN);
    const typed = ` ${made.body.code.toLowerCase().replace(/-/g, ' ')} `;
    expect((await enter(players[0]!, slug, typed)).status).toBe(201);
    expect((await prisma.eventAccessCode.findUniqueOrThrow({ where: { id: made.body.id } })).uses).toBe(1);
  });

  it('a single-use code lets one player in; a player who withdraws comes back without a second use', async () => {
    const slug = await inviteOnlyEvent();
    const { code, id } = (await makeCode(slug, 1)).body;
    goto(OPEN);
    expect((await enter(players[0]!, slug, code)).status).toBe(201);
    expect(reason(await enter(players[1]!, slug, code))).toBe('code_used_up');
    expect((await call(world, players[0]!, 'DELETE', `/api/v1/events/${slug}/enter`)).status).toBe(200);
    expect((await enter(players[0]!, slug)).status).toBe(201);
    expect((await prisma.eventAccessCode.findUniqueOrThrow({ where: { id } })).uses).toBe(1);
    const page = await call<contracts.EventDetail>(world, players[0]!, 'GET', `/api/v1/events/${slug}`);
    expect(page.body.viewer.status).toBe('registered');
  });

  it('expires, and a revoked code opens nothing (players already in stay in)', async () => {
    const slug = await inviteOnlyEvent();
    const early = (await makeCode(slug, 5, '2026-12-03T00:00:00.000Z')).body;
    const group = (await makeCode(slug, 5)).body;
    goto(OPEN);
    expect(reason(await enter(players[0]!, slug, early.code))).toBe('code_expired');
    expect((await enter(players[1]!, slug, group.code)).status).toBe(201);
    expect((await call(world, mod, 'POST', `/api/v1/staff/events/${slug}/codes/${group.id}/revoke`)).status).toBe(200);
    expect(reason(await enter(players[2]!, slug, group.code))).toBe('code_invalid');
    const page = await call<contracts.EventDetail>(world, players[1]!, 'GET', `/api/v1/events/${slug}`);
    expect(page.body.viewer.status).toBe('registered');
    expect((await prisma.staffAction.findMany({ where: { action: { startsWith: 'event.code.' } } })).map((a) => a.action).sort()).toEqual(['event.code.create', 'event.code.create', 'event.code.revoke']);
  });

  it('never spends a code on an entry another rule refuses', async () => {
    const slug = await inviteOnlyEvent();
    const { code, id } = (await makeCode(slug, 3)).body;
    expect(reason(await enter(players[0]!, slug, code))).toBe('not_open');
    goto(OPEN);
    expect((await enter(players[0]!, slug, code)).status).toBe(201);
    expect(reason(await enter(players[0]!, slug, code))).toBe('entered');
    expect((await prisma.eventAccessCode.findUniqueOrThrow({ where: { id } })).uses).toBe(1);
  });

  it('players racing for a multi-use code get exactly as many entries as it allows', async () => {
    const slug = await inviteOnlyEvent();
    const { code, id } = (await makeCode(slug, 2)).body;
    goto(OPEN);
    const results = await Promise.all(players.map((p) => enter(p, slug, code)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect(results.filter((r) => reason(r) === 'code_used_up')).toHaveLength(4);
    expect((await prisma.eventAccessCode.findUniqueOrThrow({ where: { id } })).uses).toBe(2);
    expect(await prisma.eventEntry.count({ where: { accessCodeId: id, status: 'registered' } })).toBe(2);
  });

  it('holds code guessing to a few tries per account', async () => {
    const slug = await inviteOnlyEvent();
    goto(OPEN);
    const tries = [];
    for (let i = 0; i < 11; i++) tries.push((await enter(players[0]!, slug, `AAAA-AAAA-AA${String(i).padStart(2, '0')}`)).status);
    expect(tries.slice(0, 10).every((s) => s === 403)).toBe(true);
    expect(tries[10]).toBe(429);
    // Counted per player, not per address: a campus shares a few IPs, so the next player still gets to try.
    expect((await enter(players[1]!, slug, 'AAAA-AAAA-AAAA')).status).toBe(403);
  });

  it('only staff make codes, only for invite-only events, within limits', async () => {
    const open = await inviteOnlyEvent(false);
    expect((await makeCode(open, 1)).status).toBe(409);
    const slug = (await call<{ slug: string }>(world, admin, 'POST', '/api/v1/staff/events', {
      title: 'Second Secret', description: 'x', format: 'leaderboard', entryKind: 'solo', gameId: 'quad', ...TIMES, prizes: [], inviteOnly: true,
    })).body.slug;
    expect((await makeCode(slug, 1, undefined, players[0]!)).status).toBe(403);
    expect((await makeCode(slug, 0)).status).toBe(422);
    expect((await makeCode(slug, 1, '2026-11-30T00:00:00.000Z')).status).toBe(422);
    expect((await makeCode(slug, 1)).status).toBe(201);
    expect((await call(world, players[0]!, 'GET', `/api/v1/staff/events/${slug}/codes`)).status).toBe(403);
  });
});
