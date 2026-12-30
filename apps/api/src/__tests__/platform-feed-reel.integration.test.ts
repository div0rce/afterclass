// The feed as the iPhone app reads it (docs/FEED.md §12) through the real app and database: the same
// cards the site is sent, finished, and the words of what a played card did. The site's own answers
// carry none of it.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { feed, moments, quick } from '@quad/core';
import { TENANT_ID, call, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, useGameHost, type Player, type World } from './harness.js';

useGameHost();

const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'reel-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ quad: { enabled: true }, daily: { enabled: true }, rps: { enabled: true } }));

let world: World;
let ana: Player;
let ben: Player;

beforeEach(async () => {
  process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  await world?.app.close();
  await reset();
  await seedWorld();
  world = await makeWorld({ at: '2027-01-19T15:00:00.000Z', sessionTtlSeconds: 60 * 24 * 3600 });
  [ana, ben] = [await signIn(world, 'ana'), await signIn(world, 'ben')];
});
afterEach(() => { delete process.env['AFTERCLASS_GAMES_FILE']; });
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

const get = async <T>(p: Player | null, url: string): Promise<T> => {
  const res = await call<T>(world, p, 'GET', url);
  expect(res.status, res.raw).toBe(200);
  return res.body;
};

/** A day's five approved prompts, so there is a Daily to play. */
async function bank(): Promise<void> {
  const answers = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo', 'lima', 'mike'].map((n) => ({ label: `${n} station`, aliases: [n] }));
  const ids = await platformRepo.daily.createPrompts(TENANT_ID, Array.from({ length: 5 }, (_, i) => ({ kind: i === 4 ? 'opinion' as const : 'fact' as const, text: `Prompt ${i}: name one`, answers })), ana.userId);
  for (const id of ids) await platformRepo.daily.setStatus(TENANT_ID, id, 'approved', ana.userId, new Date('2027-01-19T14:00:00.000Z'));
}

describe('GET /api/v1/feed?as=reel', () => {
  it('opens on the arcade on a day without a Daily', async () => {
    const reel = await get<feed.ReelResponse>(ana, '/api/v1/feed?as=reel');
    expect(reel.cards[0]).toMatchObject({ id: 'today', face: { room: 'games', word: 'Arcade', line: 'Pick a game.', key: { href: '/arcade' }, scene: { art: 'cabinet' } } });
  });

  it('sends every card of the catch-up finished, and the site what it always was', async () => {
    await bank();
    const site = await get<feed.FeedResponse>(ana, '/api/v1/feed');
    const reel = await get<feed.ReelResponse>(ana, '/api/v1/feed?as=reel');
    expect(site).not.toHaveProperty('tag');
    expect(site.cards[0]).not.toHaveProperty('face');
    expect(reel.until).toBe(site.until);
    for (const card of site.cards.filter((c) => c.kind !== 'standing')) expect(reel.cards.map((c) => c.id)).toContain(card.id);
    expect(reel.cards[0]).toMatchObject({ id: 'today', kind: 'today', face: { room: 'daily', word: 'Daily', line: "Today's five are up.", key: { label: 'Give me five', href: '/daily' }, people: [], scene: { art: 'today.open' } } });
  });

  it("leads into this week's game on the host it was asked on", async () => {
    const reel = await get<feed.ReelResponse>(ana, '/api/v1/feed?as=reel');
    const week = reel.cards.find((c) => c.kind === 'week');
    expect(week?.face.scene.art).toMatch(/^cover\./);
    expect(week?.face.key?.href).toMatch(/^https?:\/\//);
  });
});

describe('GET /api/v1/feed/mix?as=reel', () => {
  it('is the page the site is sent, card for card', async () => {
    await platformRepo.moments.offer({ tenantId: TENANT_ID, game: 'daily', type: 'beat', ownerUserId: ben.userId, about: '2027-01-19', facts: { score: 312 }, play: {}, expiresAt: new Date(world.clock.now + 86_400_000) });
    const site = await get<feed.MixResponse>(ana, '/api/v1/feed/mix?from=0');
    const reel = await get<feed.ReelMixResponse>(ana, '/api/v1/feed/mix?from=0&as=reel');
    expect(reel.next).toBe(site.next);
    expect(reel.cards.map((c) => c.id)).toEqual(site.cards.map((c) => c.id));
    expect(site.cards.length).toBeGreaterThan(0);
    expect(reel.cards.every((c) => c.face.line !== '' && c.mix === true)).toBe(true);
    const beat = reel.cards.find((c) => c.kind === 'moment');
    expect(beat).toMatchObject({ face: { line: "Beat @ben's 312 today.", scene: { art: 'moment.glad', words: { plate: '312' } } }, moment: { throws: 0, key: "Play today's five", href: '/daily' } });
    // By handle only, as on the site (ADR-0030).
    expect(Object.keys(beat?.face.people[0] ?? {})).not.toContain('displayName');
  });

  it('needs an account, as the mix does', async () => {
    expect((await call(world, null, 'GET', '/api/v1/feed/mix?as=reel')).status).toBe(401);
  });
});

describe('what a played card did, in words', () => {
  const HAND = ['rock', 'rock', 'rock'];

  it('a quick match', async () => {
    expect((await call<quick.QuickResponse>(world, ben, 'POST', '/api/v1/quick', { moves: ['scissors', 'scissors', 'scissors'] })).body).not.toHaveProperty('told');
    const { body } = await call<quick.QuickResponse & { told: feed.Told }>(world, ana, 'POST', '/api/v1/quick?as=reel', { moves: HAND });
    expect(body.state).toBe('played');
    expect(body.told).toEqual({ line: 'You beat @ben, 3 to 0', sub: expect.stringMatching(/left today$/) as string });
  });

  it('a hand that waits', async () => {
    const { body } = await call<quick.QuickResponse & { told: feed.Told }>(world, ana, 'POST', '/api/v1/quick?as=reel', { moves: HAND });
    expect(body).toMatchObject({ state: 'waiting', told: { line: 'Locked in. The next player meets it.' } });
  });

  it('a try at a moment', async () => {
    const cat = await signIn(world, 'cat');
    for (const p of [cat, await signIn(world, 'dee'), await signIn(world, 'eve')]) await call(world, p, 'POST', '/api/v1/quick', { moves: ['scissors', 'scissors', 'scissors'] });
    // Ben wins three in a row: a streak to end.
    for (let i = 0; i < 3; i++) await call(world, ben, 'POST', '/api/v1/quick', { moves: HAND });
    const held = await prisma.moment.findFirst({ where: { ownerUserId: ben.userId, game: 'quick', endedAt: null } });
    if (!held) throw new Error('no streak was offered');
    const { body, status, raw } = await call<moments.TryResponse & { told: feed.Told }>(world, ana, 'POST', `/api/v1/moments/${held.id}/try?as=reel`, { moves: ['paper', 'paper', 'paper'] });
    expect(status, raw).toBe(200);
    expect(body).toMatchObject({ outcome: 'beat', told: { line: "You ended @ben's streak.", sub: '1 player tried. 1 beat it.' } });
  });
});
