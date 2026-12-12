// Release alerts, end to end (docs/NOTIFICATIONS.md §13): the schedule from @quad/config/games, the
// timed pass run as the server's timer runs it, the inbox and the captured mail.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { platform as contracts } from '@quad/core';
import { call, makeWorld, prisma, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

let world: World;
let ana: Player;
let ben: Player;

// Week 01 is Quad, enabled by default: it comes out at 22:00 UTC on Dec 1.
const WEEK1 = '2026-12-01T22:00:00.000Z';
const env = process.env;
const saved = { week1: env['AFTERCLASS_WEEK1_AT'], file: env['AFTERCLASS_GAMES_FILE'] };

const at = (iso: string): void => {
  world.clock.now = Date.parse(iso);
};
const run = async (): Promise<void> => {
  await (world.app as unknown as { runReleaseAlerts: () => Promise<void> }).runReleaseAlerts();
};
const lines = (who: Player) => prisma.notification.findMany({ where: { userId: who.userId, type: 'release.out' } });
const mailTo = (who: Player) => world.mail.messages.filter((m) => m.to === who.email);
const optIn = async (who: Player): Promise<void> => {
  expect((await call(world, who, 'PATCH', '/api/v1/account', { consents: { releaseEmail: true } })).status).toBe(200);
};

/** A player with a verified number (from the reserved 555-01xx range) and the "Weekly release" text switch as given. */
let numbers = 0;
async function texter(name: string, release: boolean): Promise<Player> {
  const p = await signIn(world, name);
  expect((await call(world, p, 'POST', '/api/v1/account/phone', { phone: `+1201555${String(100 + (numbers += 1)).padStart(4, '0')}` })).status).toBe(200);
  const code = /code: (\d{6})/.exec(world.sms.sent.at(-1)?.body ?? '')?.[1] ?? '';
  expect((await call(world, p, 'POST', '/api/v1/account/phone/verify', { code })).status).toBe(200);
  const texts = { game: false, event: false, social: false, release };
  expect((await call(world, p, 'PUT', '/api/v1/notifications/preferences', { texts, consent: true, disclosure: contracts.TEXT_DISCLOSURE.version })).status).toBe(200);
  return p;
}

async function open(over: { hashSecret?: null } = {}): Promise<void> {
  await world?.app.close();
  await reset();
  await seedWorld();
  env['AFTERCLASS_WEEK1_AT'] = WEEK1;
  delete env['AFTERCLASS_GAMES_FILE'];
  world = await makeWorld({ at: '2026-11-30T15:00:00Z', sessionTtlSeconds: 60 * 24 * 3600, ...over });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
}

beforeEach(() => open());
afterAll(async () => {
  for (const [key, value] of [['AFTERCLASS_WEEK1_AT', saved.week1], ['AFTERCLASS_GAMES_FILE', saved.file]] as const) {
    if (value === undefined) delete env[key];
    else env[key] = value;
  }
  await world?.app.close();
  await reset();
  await prisma.$disconnect();
});

describe('release alerts', () => {
  it('sends each opted-in player exactly one alert per release, however often and however many passes run', async () => {
    await optIn(ana);
    const syn = await signIn(world, 'syn');
    await optIn(syn);
    await prisma.user.update({ where: { id: syn.userId }, data: { isSynthetic: true } });

    at('2026-12-01T21:59:00Z'); // a minute before Quad comes out
    await run();
    expect(await prisma.notification.count({ where: { type: 'release.out' } })).toBe(0);

    at('2026-12-01T22:05:00Z');
    await Promise.all([run(), run(), run()]); // two servers' timers and a third at once
    await run(); // and the next minute's pass
    at('2026-12-02T12:00:00Z');
    await run();

    const mine = await lines(ana);
    expect(mine).toHaveLength(1);
    expect(mine[0]?.data).toEqual({ gameId: 'quad', name: 'QUAD', tagline: 'One campus. One canvas.' });
    const [sent, ...more] = mailTo(ana);
    expect(more).toHaveLength(0);
    expect(sent?.subject).toBe('QUAD is out on Afterclass');
    expect(sent?.headers?.['List-Unsubscribe']).toContain('/api/v1/email/unsubscribe?token=');
    // Not opted in, or a load-test account: nothing at all.
    expect(await lines(ben)).toHaveLength(0);
    expect(await lines(syn)).toHaveLength(0);
    expect(world.mail.messages).toHaveLength(1);
    const rows = await prisma.releaseAlert.findMany();
    expect(rows.map((r) => [r.gameId, r.userId, r.releaseAt.toISOString(), r.emailedAt !== null])).toEqual([['quad', ana.userId, WEEK1, true]]);
  });

  it('sends nothing stale: a release more than a day old, or an opt-in after that', async () => {
    at('2026-12-02T22:00:00Z'); // exactly a day after Quad came out
    await optIn(ana);
    await run();
    expect(await prisma.notification.count({ where: { type: 'release.out' } })).toBe(0);
    expect(world.mail.messages).toHaveLength(0);
  });

  it('falls back to the inbox line alone when mail fails, and does not retry the email', async () => {
    await optIn(ana);
    world.mail.failing = true;
    at('2026-12-01T22:05:00Z');
    await run();
    world.mail.failing = false;
    await run();
    expect(await lines(ana)).toHaveLength(1);
    expect(world.mail.messages).toHaveLength(0);
    expect((await prisma.releaseAlert.findFirstOrThrow()).emailedAt).toBeNull();
  });

  it('sends the inbox line alone when mail cannot carry an unsubscribe link', async () => {
    await open({ hashSecret: null });
    await optIn(ana);
    at('2026-12-01T22:05:00Z');
    await run();
    expect(await lines(ana)).toHaveLength(1);
    expect(world.mail.messages).toHaveLength(0);
  });

  it('holds a release an operator pinned inside winter break', async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ac-releases-')), 'games.json');
    writeFileSync(file, JSON.stringify({ quad: { releaseAt: '2026-12-29T22:00:00Z' } }));
    env['AFTERCLASS_GAMES_FILE'] = file;
    await optIn(ana);
    await texter('cyrus', true);
    at('2026-12-29T22:05:00Z');
    await run();
    expect(await lines(ana)).toHaveLength(0);
    expect(world.mail.messages).toHaveLength(0);
    expect(await prisma.textMessage.count({ where: { category: 'release' } })).toBe(0);
  });

  it('sends no inbox line, email or text while launch is not set, a pinned date included', async () => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'ac-releases-')), 'games.json');
    writeFileSync(file, JSON.stringify({ quad: { releaseAt: '2026-12-01T22:00:00Z' } }));
    env['AFTERCLASS_GAMES_FILE'] = file;
    for (const unset of [undefined, '', 'not a date']) {
      if (unset === undefined) delete env['AFTERCLASS_WEEK1_AT'];
      else env['AFTERCLASS_WEEK1_AT'] = unset;
      await optIn(ana);
      await texter(`cy${numbers}`, true);
      at('2026-12-01T22:05:00Z');
      await run();
      at('2026-12-08T22:05:00Z');
      await run();
    }
    expect(await prisma.notification.count({ where: { type: 'release.out' } })).toBe(0);
    expect(await prisma.releaseAlert.count()).toBe(0);
    expect(world.mail.messages).toHaveLength(0);
    expect(await prisma.textMessage.count({ where: { category: 'release' } })).toBe(0);
  });

  it('texts each player with the "Weekly release" text switch on exactly once, and nobody else', async () => {
    const cy = await texter('cyrus', true);
    const dee = await texter('deena', false);
    const syn = await texter('synth', true);
    await prisma.user.update({ where: { id: syn.userId }, data: { isSynthetic: true } });

    at('2026-12-01T22:05:00Z');
    await Promise.all([run(), run(), run()]);
    at('2026-12-01T22:06:00Z');
    await run();

    const texts = await prisma.textMessage.findMany({ where: { dedupeKey: 'release:quad' } });
    expect(texts.map((t) => [t.userId, t.kind])).toEqual([[cy.userId, 'weekly_release']]);
    expect(texts[0]?.body).toContain('QUAD');
    // The text switch is its own opt-in: no inbox line or email without the release-alert box.
    expect(await lines(cy)).toHaveLength(0);
    expect(await prisma.textMessage.count({ where: { userId: { in: [dee.userId, syn.userId] }, category: 'release' } })).toBe(0);
  });

  it('stops with the one-click unsubscribe, which withdraws the opt-in', async () => {
    await optIn(ana);
    at('2026-12-01T22:05:00Z');
    await run();
    const link = /<([^>]+)>/.exec(mailTo(ana)[0]?.headers?.['List-Unsubscribe'] ?? '')?.[1] ?? '';
    const url = new URL(link);
    const res = await world.app.inject({
      method: 'POST', url: `${url.pathname}${url.search}`,
      headers: { host: 'afterclass.localhost', 'content-type': 'application/x-www-form-urlencoded' }, payload: 'List-Unsubscribe=One-Click',
    });
    expect(res.json()).toEqual({ status: 'unsubscribed', kind: 'release' });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ana.userId } })).releaseEmailOptInAt).toBeNull();
  });
});
