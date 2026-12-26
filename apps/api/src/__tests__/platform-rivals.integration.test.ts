// Rival pushes and the weekly campus standing, end to end: real placements on Quad, the timed pass
// run as the server's timer runs it, the inbox and the captured mail, and the one-click unsubscribe.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { platform } from '@quad/core';
import { createPlacementRepository } from '@quad/db';
import { TENANT_ID, call, makeWorld, outsider, place, prisma, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let ana: Player;
let ben: Player;
let cy: Player;

const at = (iso: string): void => {
  world.clock.now = Date.parse(iso);
};
const run = async (): Promise<void> => {
  const pass = (world.app as unknown as { runRivals: () => Promise<void> }).runRivals;
  await pass();
};
/**
 * Place pixels at the test clock's time. The event log stamps `created_at` with the database's own
 * clock, so the new events are moved to the test clock (with the append-only trigger held off).
 */
const paint = async (who: Player, cells: Array<[number, number]>): Promise<void> => {
  const [last] = await prisma.$queryRaw<Array<{ seq: number }>>`SELECT coalesce(max(seq), 0)::int AS seq FROM pixel_events`;
  for (const [x, y] of cells) expect(await place(world, who, x, y)).toBe(201);
  await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" DISABLE TRIGGER USER');
  try {
    await prisma.$executeRaw`UPDATE pixel_events SET created_at = ${new Date(world.clock.now)} WHERE seq > ${last?.seq ?? 0}`;
  } finally {
    await prisma.$executeRawUnsafe('ALTER TABLE "pixel_events" ENABLE TRIGGER USER');
  }
};
const row = (y: number, n: number, from = 0): Array<[number, number]> => Array.from({ length: n }, (_, i) => [from + i, y]);
const rivalLines = (who: Player) => prisma.notification.findMany({ where: { userId: who.userId, type: 'rival.push' } });
const mailTo = (who: Player) => world.mail.messages.filter((m) => m.to === who.email);
const synthetic = (who: Player) => prisma.user.update({ where: { id: who.userId }, data: { isSynthetic: true } });

async function open(over: { hashSecret?: null } = {}): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: '2026-12-07T15:00:00Z', sessionTtlSeconds: 30 * 24 * 3600, ...over }); // Monday
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
  cy = await signIn(world, 'cyd');
}

beforeEach(() => open());
afterAll(async () => {
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

describe('rival pushes', () => {
  /** Monday: ana 10 pixels (row 0), ben 3 (row 1), cy 10 (row 2). */
  async function monday(): Promise<void> {
    at('2026-12-07T15:00:00Z');
    await paint(ana, row(0, 10));
    await paint(ben, row(1, 3));
    await paint(cy, row(2, 10));
  }

  it('tells a player who was passed and painted over, once, with the true numbers', async () => {
    await monday();
    at('2026-12-08T15:00:00Z'); // Tuesday: ben paints over all 10 of ana's pixels and passes her
    await paint(ben, row(0, 10));
    at('2026-12-09T01:00:00Z'); // an hour after Tuesday closed (UTC)
    await run();

    const lines = await rivalLines(ana);
    expect(lines).toHaveLength(1);
    expect(lines[0]?.data).toEqual({ passed: 1, was: 1, rank: 2, painted: 10, painters: 1 });
    const [sent, ...more] = mailTo(ana);
    expect(more).toHaveLength(0);
    expect(sent?.subject).toBe('1 player passed you on Quad');
    expect(sent?.text).toContain("1 player passed you on Quad's weekly board in the day to 7 PM EST. You are #2 now, down from #1.");
    expect(sent?.text).toContain('10 of your pixels were painted over in the day to 7 PM EST, by 1 other player.');
    expect(sent?.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    // cy was also passed by ben (13 > 10) but nothing of hers was painted over.
    expect((await rivalLines(cy))[0]?.data).toEqual({ passed: 1, was: 1, rank: 2 });
    // ben passed people and lost nothing: nothing for him.
    expect(await rivalLines(ben)).toHaveLength(0);
    expect(mailTo(ben)).toHaveLength(0);

    // Later passes, and a pass that forgot it had finished, send nothing again.
    await run();
    await prisma.$executeRawUnsafe('DELETE FROM rival_runs');
    await run();
    expect(await rivalLines(ana)).toHaveLength(1);
    expect(mailTo(ana)).toHaveLength(1);
  });

  it('does not count a pixel painted over by a placement a moderator rolled back', async () => {
    at('2026-12-07T15:00:00Z');
    await paint(ana, row(0, 11));
    await paint(ben, row(1, 3));
    at('2026-12-08T15:00:00Z');
    await paint(ben, row(0, 11)); // 11 of ana's pixels painted over...
    const canvas = await prisma.canvas.findFirstOrThrow({ where: { tenantId: TENANT_ID } });
    const rolled = await createPlacementRepository(prisma).rollbackPixel({
      tenantId: TENANT_ID, canvasId: canvas.id, actorUserId: cy.userId, x: 0, y: 0, reason: 'vandalism', idempotencyKey: 'rival-rollback',
    });
    expect(rolled.kind).toBe('rolledBack'); // ...and one of them taken back off
    at('2026-12-09T01:00:00Z');
    await run();
    expect((await rivalLines(ana))[0]?.data).toMatchObject({ painted: 10, painters: 1 });
  });

  it('sends nothing for a day on a campus break, and does not save it for later', async () => {
    at('2026-11-25T15:00:00Z'); // the Wednesday before Thanksgiving recess
    await paint(ana, row(0, 10));
    await paint(ben, row(1, 3));
    at('2026-11-26T15:00:00Z'); // Thanksgiving: ben paints over all 10 of ana's pixels and passes her
    await paint(ben, row(0, 10));
    at('2026-11-27T01:00:00Z'); // an hour after the day closed, during the recess
    await run();
    at('2026-11-27T02:00:00Z');
    await run();
    expect(await rivalLines(ana)).toHaveLength(0);
    expect(world.mail.messages).toHaveLength(0);
  });

  it('stays quiet below the threshold, and when the day is no longer fresh', async () => {
    await monday();
    at('2026-12-08T15:00:00Z');
    await paint(ben, row(0, 6)); // 6 of ana's: under the threshold, and ben (9) stays behind her (10) and cy (10)
    at('2026-12-09T01:00:00Z');
    await run();
    expect(await prisma.notification.count({ where: { type: 'rival.push' } })).toBe(0);

    at('2026-12-09T15:00:00Z'); // Wednesday: ben paints 10 more of ana's and passes both
    await paint(ben, [...row(0, 4, 6), ...row(2, 6)]);
    at('2026-12-10T09:00:00Z'); // nine hours after Wednesday closed: too late to say
    await run();
    expect(await prisma.notification.count({ where: { type: 'rival.push' } })).toBe(0);
    expect(world.mail.messages).toHaveLength(0);
  });

  it('leaves load-test accounts out of every count and sends them nothing', async () => {
    await monday();
    const syn = await signIn(world, 'syn');
    await synthetic(syn);
    await synthetic(ben);
    at('2026-12-08T15:00:00Z');
    await paint(syn, row(2, 10)); // all of cy's
    await paint(ben, row(0, 10)); // all of ana's, but ben is synthetic too
    await paint(cy, row(5, 1));
    await prisma.user.update({ where: { id: ana.userId }, data: { isSynthetic: true } });
    at('2026-12-09T01:00:00Z');
    await run();
    expect(await prisma.notification.count({ where: { type: 'rival.push' } })).toBe(0);
    expect(world.mail.messages).toHaveLength(0);
  });

  it('honours the one-click unsubscribe at once, and each switch on its own', async () => {
    await monday();
    await paint(ana, [...row(3, 10), ...row(4, 10)]); // more of ana's, for the days after
    at('2026-12-08T15:00:00Z');
    await paint(ben, row(0, 10));
    at('2026-12-09T01:00:00Z');
    await run();
    const link = /<([^>]+)>/.exec(mailTo(ana)[0]?.headers?.['List-Unsubscribe'] ?? '')?.[1] ?? '';
    const url = new URL(link);
    // What a mail app sends: a form post with no cookie and no origin.
    const res = await world.app.inject({
      method: 'POST', url: `${url.pathname}${url.search}`,
      headers: { host: 'afterclass.localhost', 'content-type': 'application/x-www-form-urlencoded' }, payload: 'List-Unsubscribe=One-Click',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'unsubscribed', kind: 'rival' });
    const account = await call<Extract<platform.AccountResponse, { authenticated: true }>>(world, ana, 'GET', '/api/v1/account');
    expect(account.body.mail).toEqual({ rivalEmail: false, rivalInbox: true, weeklyEmail: true, offers: true });
    // The same post sent as multipart (RFC 8058 allows it), and a mail app that opens the address instead.
    const multipart = await world.app.inject({
      method: 'POST', url: `${url.pathname}${url.search}`,
      headers: { host: 'afterclass.localhost', 'content-type': 'multipart/form-data; boundary=x' },
      payload: '--x\r\nContent-Disposition: form-data; name="List-Unsubscribe"\r\n\r\nOne-Click\r\n--x--\r\n',
    });
    expect(multipart.statusCode).toBe(200);
    const opened = await world.app.inject({ method: 'GET', url: `${url.pathname}${url.search}`, headers: { host: 'afterclass.localhost' } });
    expect(opened.statusCode).toBe(302);
    expect(new URL(opened.headers.location ?? '').pathname).toBe('/unsubscribe');
    expect(new URL(opened.headers.location ?? '').searchParams.get('token')).toBe(url.searchParams.get('token'));
    // A forged or altered token changes nothing.
    expect((await call(world, null, 'POST', '/api/v1/email/unsubscribe', { token: url.searchParams.get('token')?.replace('rival', 'weekly') })).status).toBe(422);

    // Wednesday ana is painted over again: the inbox line comes, the email does not.
    at('2026-12-09T15:00:00Z');
    await paint(cy, row(3, 10));
    at('2026-12-10T01:00:00Z');
    await run();
    expect(await rivalLines(ana)).toHaveLength(2);
    expect(mailTo(ana)).toHaveLength(1);

    // And with the inbox switch off too, nothing at all.
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { mail: { rivalInbox: false } })).status).toBe(200);
    expect((await call(world, ana, 'PATCH', '/api/v1/account', { mail: { nope: true } })).status).toBe(422);
    at('2026-12-10T15:00:00Z');
    await paint(ben, row(4, 10));
    at('2026-12-11T01:00:00Z');
    await run();
    expect(await rivalLines(ana)).toHaveLength(2);
    expect(mailTo(ana)).toHaveLength(1);
  });

  it('sends no email when the server has no key to sign an unsubscribe link', async () => {
    await open({ hashSecret: null });
    await monday();
    at('2026-12-08T15:00:00Z');
    await paint(ben, row(0, 10));
    at('2026-12-09T01:00:00Z');
    await run();
    expect(await rivalLines(ana)).toHaveLength(1);
    expect(world.mail.messages).toHaveLength(0);
  });
});

describe('campus rivalry', () => {
  const rivalry = async () => (await call<platform.RivalryResponse>(world, null, 'GET', '/api/v1/rivalry')).body;
  /** Points at another campus, as `recordPlay` stores them. */
  async function elsewhere(handle: string, points: number, day = '2026-12-07'): Promise<string> {
    const id = await outsider(handle);
    await prisma.gameDay.create({ data: { userId: id, gameId: 'quad', day: new Date(day), tenantId: 'ten_other', score: points } });
    return id;
  }

  it('shows nothing while only one campus plays', async () => {
    await paint(ana, row(0, 5));
    const body = await rivalry();
    expect(body.campuses).toEqual([]);
    expect(body.weekStart).toBe('2026-12-07T00:00:00.000Z');
  });

  it('ranks the campuses from real play and leaves load-test accounts out', async () => {
    await paint(ana, row(0, 5));
    await paint(ben, row(1, 2));
    const id = await elsewhere('ola', 4);
    expect((await rivalry()).campuses).toEqual([
      { slug: 'rutgers', name: 'Rutgers', rank: 1, points: 7, players: 2 },
      { slug: 'other', name: 'Other U', rank: 2, points: 4, players: 1 },
    ]);

    // The other campus's only player is a load-test account: there is no rival to show.
    await prisma.user.update({ where: { id }, data: { isSynthetic: true } });
    await world.app.close();
    world = await makeWorld({ at: '2026-12-08T15:00:00Z' });
    expect((await rivalry()).campuses).toEqual([]);
  });

  it('emails the final standing once when the week closes, to real players who scored', async () => {
    await paint(ana, row(0, 5));
    await paint(ben, row(1, 2));
    await signIn(world, 'dee'); // signed up, never scored: no email
    const syn = await signIn(world, 'syn');
    await paint(syn, row(3, 9));
    await synthetic(syn);
    await elsewhere('ola', 4);
    await prisma.user.update({ where: { id: ben.userId }, data: { weeklyEmailOffAt: new Date() } });

    at('2026-12-14T02:00:00Z'); // Monday after
    await run();
    await run();
    const to = world.mail.messages.map((m) => m.to).sort();
    expect(to).toEqual([ana.email, 'ola@other.example'].sort());
    const [mine] = mailTo(ana);
    expect(mine?.subject).toBe('Rutgers finished #1 of 2 campuses');
    expect(mine?.text).toContain('1. Rutgers: 7 points from 2 players');
    expect(mine?.text).toContain('2. Other U: 4 points from 1 player');
    expect(mine?.text).toContain('You scored 5 of Rutgers');
    expect(mine?.headers?.['List-Unsubscribe']).toContain('/api/v1/email/unsubscribe?token=');
  });

  it('skips the weekly email on a campus that is on a break, and still sends it elsewhere', async () => {
    at('2026-12-21T15:00:00Z'); // finals week
    await paint(ana, row(0, 5));
    await elsewhere('ola', 4, '2026-12-21');
    at('2026-12-28T02:00:00Z'); // the Monday after, in Rutgers' winter break
    await run();
    expect(mailTo(ana)).toHaveLength(0);
    expect(world.mail.messages.map((m) => m.to)).toEqual(['ola@other.example']);
  });
});

describe('the standing with one campus', () => {
  it('sends no weekly email', async () => {
    await paint(ana, row(0, 5));
    at('2026-12-14T02:00:00Z');
    await run();
    expect(world.mail.messages).toHaveLength(0);
    expect(TENANT_ID).toBe('ten_rutgers');
  });
});
