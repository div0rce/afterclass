// Valentine through the real app and database (docs/VALENTINE.md §5): the release switch, who may
// play (18 and over), a scene a day on the campus clock, stored whole or not at all, answers that stand, a campus's split shown
// only once it can point at nobody, joining as its own choice, the one pairing on the morning
// matches come out (most alike first, never a blocked pair, never across campuses), what a match is
// shown and stops being shown, leaving, the staff counts, and the deletion when the season ends.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { character, valentine as rules } from '@quad/core';
import { TENANT_ID, call, makeWorld, outsider, platformRepo, prisma, promote, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'valentine-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ valentine: { enabled: true } }));
const release = (on: boolean): void => {
  if (on) process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  else delete process.env['AFTERCLASS_GAMES_FILE'];
};
/** Switch Valentine on with an operator's pinned days. */
const pin = (pins: { firstDay?: string; revealAt?: string }): void => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'valentine-pin-')), 'games.json');
  writeFileSync(file, JSON.stringify({ valentine: { enabled: true, ...pins } }));
  process.env['AFTERCLASS_GAMES_FILE'] = file;
};

// The 2027 season on the campus clock (New York): games January 31 to February 13, matches on
// February 14 at 10:00 (15:00Z), open through February 28.
const SEASON = 20270131;
const DECEMBER = '2026-12-20T15:00:00.000Z';
/** 10:00 campus time on the nth game day (1 to 14). */
const day = (n: number): number => Date.parse('2027-01-31T15:00:00.000Z') + (n - 1) * 86_400_000;
const NIGHT_BEFORE = Date.parse('2027-02-14T05:30:00.000Z');
const REVEAL = Date.parse('2027-02-14T15:00:00.000Z');
const LAST_DAY = Date.parse('2027-02-28T20:00:00.000Z');
const DAY_AFTER = Date.parse('2027-03-01T15:00:00.000Z');

let world: World;

const get = (p: Player | null) => call<rules.ValentineView>(world, p, 'GET', '/api/v1/valentine');
const answer = (p: Player | null, card: string, option: number) => call<rules.AnswerResponse>(world, p, 'POST', '/api/v1/valentine/answer', { card, option });
const scene = (p: Player | null, d: unknown, picks: unknown, had?: number) => call<rules.SceneResponse>(world, p, 'POST', '/api/v1/valentine/scene', { day: d, picks, ...(had === undefined ? {} : { had }) });
/** A day's scene with the same option in every moment. */
const picksOf = (d: number, option = 0): number[] => rules.STORY[d - 1]!.moments.map(() => option);
const join = (p: Player | null, entry: Record<string, unknown>) => call<rules.ValentineView>(world, p, 'POST', '/api/v1/valentine/join', entry);
const leave = (p: Player | null) => call(world, p, 'POST', '/api/v1/valentine/leave');
const sweep = async (): Promise<void> => world.app.runValentine?.();

/** A signed-in player who counts as 18 or over. */
async function adult(name: string): Promise<Player> {
  const p = await signIn(world, name);
  expect((await call(world, p, 'PATCH', '/api/v1/account', { adult: true })).status).toBe(200);
  return p;
}

const entry = (gender: rules.Gender, into: rules.Gender[], over: Record<string, unknown> = {}): Record<string, unknown> => ({
  gender, into, goal: 'open', contact: { kind: 'instagram', value: `@${gender}.handle` }, shown: true, ...over,
});

/** Play the whole short version over HTTP: `pick` chooses the option for each anchor. */
async function survey(p: Player, pick: (card: rules.Card, i: number) => number = () => 0): Promise<void> {
  for (const [i, c] of rules.ANCHORS.entries()) expect((await answer(p, c.id, pick(c, i))).status, c.id).toBe(200);
}

const rowsOf = async (): Promise<number[]> => Promise.all([prisma.valentineEntry.count(), prisma.valentineAnswer.count(), prisma.valentineResult.count(), prisma.valentineRun.count()]);

beforeEach(async () => {
  await world?.app.close();
  await reset();
  await seedWorld();
  release(true);
  world = await makeWorld({ at: new Date(day(1)).toISOString(), sessionTtlSeconds: 120 * 24 * 60 * 60 });
});
afterEach(() => release(false));
afterAll(async () => {
  await world?.app.close();
  await prisma.$disconnect();
});

describe('the release switch', () => {
  it('answers 404 on every player route and pairs nobody while Valentine is off, and still lets a player leave', async () => {
    const ana = await adult('ana');
    const ben = await adult('ben');
    await survey(ana);
    await survey(ben);
    expect((await join(ana, entry('woman', ['man']))).status).toBe(200);
    expect((await join(ben, entry('man', ['woman']))).status).toBe(200);

    release(false);
    expect((await get(ana)).status).toBe(404);
    expect((await get(null)).status).toBe(404);
    expect((await answer(ana, rules.ANCHORS[0]!.id, 0)).status).toBe(404);
    expect((await scene(ana, 1, picksOf(1))).status).toBe(404);
    expect((await call(world, ana, 'POST', '/api/v1/valentine/who', { who: 1 })).status).toBe(404);
    expect((await join(ana, entry('woman', ['man']))).status).toBe(404);
    world.clock.now = REVEAL;
    await sweep();
    expect(await prisma.valentineRun.count()).toBe(0);
    expect(await prisma.valentineResult.count()).toBe(0);

    expect((await leave(ana)).status).toBe(204);
    expect(await prisma.valentineEntry.count({ where: { userId: ana.userId } })).toBe(0);
    expect(await prisma.valentineAnswer.count({ where: { userId: ana.userId } })).toBe(0);
  });

  it('says it is coming in December and takes no answer before the first day', async () => {
    world.clock.now = Date.parse(DECEMBER);
    const ana = await adult('ana');
    const seen = await get(ana);
    expect(seen.status).toBe(200);
    expect(seen.body).toEqual({ phase: 'soon', round: 0, standing: 'player', turnsAt: '2026-12-21T05:00:00.000Z', season: { id: SEASON, firstDay: '2027-01-31', lastDay: '2027-02-13', revealAt: '2027-02-14T15:00:00.000Z', endsDay: '2027-02-28' } });
    expect((await answer(ana, rules.ANCHORS[0]!.id, 0)).status).toBe(409);
    expect((await join(ana, entry('woman', ['man']))).status).toBe(409);
    expect(await rowsOf()).toEqual([0, 0, 0, 0]);
  });

  it('is out of season from March to November, whatever the switch says', async () => {
    world.clock.now = Date.parse('2027-06-01T15:00:00.000Z');
    const ana = await adult('ana');
    expect((await get(ana)).status).toBe(404);
    expect((await answer(ana, rules.ANCHORS[0]!.id, 0)).status).toBe(404);
  });
});

describe('who may play', () => {
  it('sends a visitor, a player who never said their age and one under 18 only the season, and takes nothing from them', async () => {
    const unsaid = await signIn(world, 'unsaid');
    const minor = await signIn(world, 'minor');
    expect((await call(world, minor, 'PATCH', '/api/v1/account', { adult: false })).status).toBe(200);

    for (const [who, standing] of [[null, 'visitor'], [unsaid, 'age'], [minor, 'minor']] as const) {
      const seen = await get(who);
      expect(seen.status).toBe(200);
      expect(Object.keys(seen.body).sort()).toEqual(['phase', 'round', 'season', 'standing', 'turnsAt']);
      expect(seen.body).toMatchObject({ phase: 'open', round: 1, standing });
    }
    expect((await answer(null, rules.ANCHORS[0]!.id, 0)).status).toBe(401);
    expect((await join(null, entry('woman', ['man']))).status).toBe(401);
    expect((await leave(null)).status).toBe(401);
    for (const who of [unsaid, minor]) {
      const refused = await answer(who, rules.ANCHORS[0]!.id, 0);
      expect(refused.status).toBe(403);
      expect(refused.raw).toContain('18 and over');
      expect((await join(who, entry('woman', ['man']))).status).toBe(403);
    }
    expect(await rowsOf()).toEqual([0, 0, 0, 0]);
  });

  it('opens once a player says they are 18 or over, and closes again if they say they are not', async () => {
    const ana = await signIn(world, 'ana');
    expect((await get(ana)).body.standing).toBe('age');
    await call(world, ana, 'PATCH', '/api/v1/account', { adult: true });
    const seen = (await get(ana)).body;
    expect(seen).toMatchObject({ standing: 'player', entry: null, answers: {} });
    // The side their story is told from and the campus's own bus; the story itself is in the page.
    expect(seen).toMatchObject({ seat: rules.seatOf(ana.userId, SEASON), route: 'LX' });
    expect((await answer(ana, rules.ANCHORS[0]!.id, 1)).status).toBe(200);
    await call(world, ana, 'PATCH', '/api/v1/account', { adult: false });
    expect(Object.keys((await get(ana)).body).sort()).toEqual(['phase', 'round', 'season', 'standing', 'turnsAt']);
    expect((await answer(ana, rules.ANCHORS[1]!.id, 1)).status).toBe(403);
  });
});

describe('a scene a day', () => {
  it('opens one scene each campus day, keeps earlier days open, and takes a key moment on any day', async () => {
    const ana = await adult('ana');
    expect((await scene(ana, 1, picksOf(1))).status).toBe(200);
    // Day 3 is not out on day 1. Its key moment is part of the short version, which is.
    const early = await scene(ana, 3, picksOf(3));
    expect(early.status).toBe(409);
    expect(early.raw).toContain('"early"');
    expect((await answer(ana, rules.ANCHORS[2]!.id, 0)).status).toBe(200);

    world.clock.now = day(3);
    expect((await get(ana)).body.round).toBe(3);
    expect((await scene(ana, 3, picksOf(3))).status).toBe(200);
    expect((await scene(ana, 2, picksOf(2, 1))).status).toBe(200);
    expect(rules.roundsDone((await get(ana)).body.answers ?? {})).toEqual([1, 2, 3]);
    // The campus day turns at midnight in New York, not in UTC: 03:00Z on February 3 is still day 3.
    world.clock.now = Date.parse('2027-02-03T03:00:00.000Z');
    expect((await get(ana)).body.round).toBe(3);
    world.clock.now = Date.parse('2027-02-03T05:00:00.000Z');
    expect((await get(ana)).body.round).toBe(4);
  });

  it('refuses a card or an option the bank does not have', async () => {
    const ana = await adult('ana');
    const card = rules.ANCHORS[0]!;
    for (const bad of [{ card: 'no-such-card', option: 0 }, { card: card.id, option: card.options.length }, { card: card.id, option: -1 }, { card: card.id, option: 0.5 }, { card: card.id, option: '0' }, { card: 7, option: 0 }, {}]) {
      expect((await call(world, ana, 'POST', '/api/v1/valentine/answer', bad)).status, JSON.stringify(bad)).toBe(422);
    }
    expect(await prisma.valentineAnswer.count()).toBe(0);
  });

  it('keeps the first answer to a card', async () => {
    const ana = await adult('ana');
    const card = rules.ANCHORS[0]!.id;
    expect((await answer(ana, card, 1)).body.answers).toEqual({ [card]: 1 });
    const again = await answer(ana, card, 0);
    expect(again.status).toBe(200);
    expect(again.body.answers).toEqual({ [card]: 1 });
    expect((await get(ana)).body.answers).toEqual({ [card]: 1 });
    expect(await prisma.valentineAnswer.count({ where: { userId: ana.userId } })).toBe(1);
  });

  it('shows how the campus split a card only once ten players have answered it, and never counts a load-test player', async () => {
    const card = rules.ANCHORS[0]!.id;
    const players: Player[] = [];
    for (let i = 0; i < 10; i++) players.push(await adult(`player${i}`));
    const bot = await adult('bot');
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    expect((await answer(bot, card, 1)).body.split).toBeNull();
    for (const [i, p] of players.slice(0, 9).entries()) expect((await answer(p, card, i < 3 ? 1 : 0)).body.split, `player ${i}`).toBeNull();
    // The tenth real answer: seven picked the first option, three the second. The load-test answer is not in it.
    expect((await answer(players[9]!, card, 0)).body.split).toEqual([70, 30, 0]);
    expect((await platformRepo.valentine.counts(TENANT_ID, SEASON, card, 2))).toEqual([7, 3]);
  });

  it('records no play, makes no feed card and pays nothing', async () => {
    const ana = await adult('ana');
    await survey(ana);
    expect((await join(ana, entry('woman', ['man']))).status).toBe(200);
    expect(await prisma.gameDay.count({ where: { userId: ana.userId } })).toBe(0);
    expect(await prisma.feedEvent.count()).toBe(0);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, OR: [{ kind: { contains: 'valentine' } }, { refId: { contains: 'valentine' } }] } })).toBe(0);
  });
});

describe('joining', () => {
  it('is its own choice: a player who answered everything and never joined is in no pool and gets no match', async () => {
    const ana = await adult('ana');
    const ben = await adult('ben');
    await survey(ana);
    await survey(ben);
    expect((await join(ben, entry('man', ['woman']))).status).toBe(200);
    expect((await get(ana)).body.entry).toBeNull();
    world.clock.now = REVEAL;
    await sweep();
    expect(await platformRepo.valentine.run(TENANT_ID, SEASON)).toMatchObject({ pool: 1, pairs: 0, nobody: 1 });
    expect((await get(ana)).body.match).toEqual({ state: 'out' });
    expect((await get(ben)).body.match).toEqual({ state: 'none', reason: 'nobody' });
  });

  it('asks who they are, who they are into, what they want and one contact, and that they saw where it goes', async () => {
    const ana = await adult('ana');
    const good = entry('woman', ['man', 'nonbinary'], { goal: 'serious', contact: { kind: 'phone', value: '(732) 555-0100' } });
    for (const [bad, says] of [
      [{ ...good, gender: 'robot' }, 'who you are'],
      [{ ...good, into: [] }, 'who you are into'],
      [{ ...good, into: ['man', 'anyone'] }, 'who you are into'],
      [{ ...good, into: 'man' }, 'who you are into'],
      [{ ...good, goal: 'money' }, 'looking for'],
      [{ ...good, contact: { kind: 'email', value: 'a@b.co' } }, 'one way to reach you'],
      [{ ...good, contact: { kind: 'instagram', value: 'not a handle!' } }, 'one way to reach you'],
      [{ ...good, contact: undefined }, 'one way to reach you'],
      [{ ...good, shown: false }, 'hands your contact to your match'],
      [{ ...good, shown: undefined }, 'hands your contact to your match'],
    ] as const) {
      const refused = await join(ana, bad as Record<string, unknown>);
      expect(refused.status, JSON.stringify(bad)).toBe(422);
      expect(refused.raw).toContain(says);
    }
    expect(await prisma.valentineEntry.count()).toBe(0);

    const joined = await join(ana, good);
    expect(joined.status).toBe(200);
    expect(joined.body.entry).toEqual({ gender: 'woman', into: ['man', 'nonbinary'], goal: 'serious', contact: { kind: 'phone', value: '+17325550100' } });
    // Joining again changes what was joined with, and keeps one entry.
    const changed = await join(ana, entry('woman', ['woman'], { contact: { kind: 'snapchat', value: '@Ana.Snaps' } }));
    expect(changed.body.entry).toEqual({ gender: 'woman', into: ['woman'], goal: 'open', contact: { kind: 'snapchat', value: 'ana.snaps' } });
    expect(await prisma.valentineEntry.count()).toBe(1);
  });

  it('closes when the games end: nobody joins or answers on the night before matches', async () => {
    const ana = await adult('ana');
    world.clock.now = NIGHT_BEFORE;
    const seen = (await get(ana)).body;
    expect(seen).toMatchObject({ phase: 'matching', round: 0, entry: null });
    // The days are over: what an open page waits for now is the reveal.
    expect(seen.turnsAt).toBeUndefined();
    // What they played can still be looked back on, from the side they played it.
    expect(seen.seat).toBe(rules.seatOf(ana.userId, SEASON));
    expect(seen.match).toBeUndefined();
    const late = await join(ana, entry('woman', ['man']));
    expect(late.status).toBe(409);
    expect(late.raw).toContain('"closed"');
    expect((await answer(ana, rules.ANCHORS[0]!.id, 0)).status).toBe(409);
    await sweep();
    expect(await prisma.valentineRun.count()).toBe(0);
  });
});

describe('leaving while the games are open', () => {
  /** An answer or a join as a page sends it: with how much it knew the player had given. */
  const answerFrom = (p: Player, card: string, had: number) => call<rules.AnswerResponse>(world, p, 'POST', '/api/v1/valentine/answer', { card, option: 0, had });
  const nothingOf = async (p: Player): Promise<number[]> => Promise.all([prisma.valentineEntry.count({ where: { userId: p.userId } }), prisma.valentineAnswer.count({ where: { userId: p.userId } })]);

  it('takes back the answers of a player who only played', async () => {
    const ana = await adult('ana');
    expect((await answer(ana, rules.ANCHORS[0]!.id, 0)).status).toBe(200);
    expect((await leave(ana)).status).toBe(204);
    expect(await nothingOf(ana)).toEqual([0, 0]);
    expect((await get(ana)).body).toMatchObject({ answers: {}, entry: null });
  });

  it('stores nothing more from a page that loaded before the player left, and takes them back when they start again', async () => {
    const ana = await adult('ana');
    await survey(ana);
    expect((await join(ana, entry('woman', ['man']))).status).toBe(200);
    const had = rules.givenOf((await get(ana)).body.answers ?? {}, (await get(ana)).body.entry ?? null);
    expect(had).toBe(rules.ANCHORS.length + 1);
    // Still there: a page that knows as much, or less, goes on as before.
    expect((await answerFrom(ana, rules.ANCHORS[1]!.id, had)).status).toBe(200);
    expect((await answerFrom(ana, rules.ANCHORS[2]!.id, 3)).status).toBe(200);

    // Left in another tab: the first tab still has everything on it.
    expect((await leave(ana)).status).toBe(204);
    const late = await answerFrom(ana, rules.ANCHORS[3]!.id, had);
    expect(late.status).toBe(409);
    expect(late.raw).toContain('"left"');
    expect(late.raw).toContain('You left Valentine after this page loaded');
    const back = await join(ana, { ...entry('woman', ['man']), had });
    expect(back.status).toBe(409);
    expect(back.raw).toContain('"left"');
    expect(await nothingOf(ana)).toEqual([0, 0]);

    // A page that knows they left is a player starting again.
    expect((await answerFrom(ana, rules.ANCHORS[0]!.id, 0)).status).toBe(200);
    expect((await join(ana, { ...entry('woman', ['man']), had: 1 })).status).toBe(200);
    expect(await nothingOf(ana)).toEqual([1, 1]);
  });

  it('keeps nothing of an answer or a join that was on its way when the player left', async () => {
    const ana = await adult('ana');
    const at = new Date(day(1));
    for (let i = 0; i < 12; i += 1) {
      const given = { tenantId: TENANT_ID, userId: ana.userId, season: SEASON, counted: true, now: at };
      expect(await platformRepo.valentine.answer({ ...given, cardId: rules.ANCHORS[0]!.id, option: 0, had: 0 })).toBe('stored');
      // All three at once: whichever the database takes first, leaving is the last word.
      const [left] = await Promise.all([
        platformRepo.valentine.leave(TENANT_ID, ana.userId, SEASON),
        platformRepo.valentine.answer({ ...given, cardId: rules.ANCHORS[1]!.id, option: 0, had: 1 }),
        platformRepo.valentine.join({ ...given, entry: rules.readEntry(entry('woman', ['man'])) as rules.Entry, had: 1 }),
      ]);
      expect(left).toBe(true);
      expect(await nothingOf(ana), `round ${i}`).toEqual([0, 0]);
    }
  });
});

describe('the pairing', () => {
  it('pairs the two most alike players who fit each other, and tells everyone else the truth', async () => {
    // ana and ben agree on every card. cat fits ben too but disagrees with him throughout. dev is into men only, and no man here is into men.
    const [ana, ben, cat, dev] = [await adult('ana'), await adult('ben'), await adult('cat'), await adult('dev')];
    await survey(ana, () => 0);
    await survey(ben, () => 0);
    await survey(cat, () => 1);
    await survey(dev, () => 0);
    await join(ana, entry('woman', ['man'], { contact: { kind: 'instagram', value: '@Ana.Gram' } }));
    await join(ben, entry('man', ['woman'], { contact: { kind: 'phone', value: '732-555-0100' } }));
    expect((await call(world, ben, 'PUT', '/api/v1/account/character', { look: character.STARTERS[4] })).status).toBe(200);
    await join(cat, entry('woman', ['man']));
    await join(dev, entry('man', ['man']));

    world.clock.now = REVEAL - 60_000;
    await sweep();
    expect(await prisma.valentineRun.count()).toBe(0);
    expect((await get(ana)).body.match).toBeUndefined();

    world.clock.now = REVEAL;
    // The page can be opened before the minute's pass has run: no match is shown yet, and none is invented.
    expect((await get(ana)).body).toMatchObject({ phase: 'revealed' });
    expect((await get(ana)).body.match).toBeUndefined();
    await sweep();

    const hers = (await get(ana)).body.match;
    const his = (await get(ben)).body.match;
    expect(hers).toMatchObject({ state: 'matched', handle: 'ben', contact: { kind: 'phone', value: '+17325550100' }, shared: 14, agreed: 14 });
    expect(his).toMatchObject({ state: 'matched', handle: 'ana', contact: { kind: 'instagram', value: 'ana.gram' }, shared: 14, agreed: 14 });
    // What a match is shown is exactly this, and every shared pick is one both of them stored.
    expect(Object.keys(hers ?? {}).sort()).toEqual(['agreed', 'both', 'contact', 'handle', 'look', 'shared', 'state']);
    // The character each is seen as everywhere: the one a player made, or the one they were given.
    expect(hers).toMatchObject({ look: character.STARTERS[4] });
    expect(his).toMatchObject({ look: character.called('ana') });
    const both = hers?.state === 'matched' ? hers.both : [];
    expect(both).toHaveLength(rules.BOTH_MAX);
    for (const line of both) {
      const card = rules.ANCHORS.find((c) => c.prompt === line.prompt && c.options[0] === line.answer);
      expect(card, line.prompt).toBeDefined();
    }
    expect(JSON.stringify(hers)).not.toMatch(/"into"|"gender"|"goal"|"answers"/);

    expect((await get(cat)).body.match).toEqual({ state: 'none', reason: 'low' });
    expect((await get(dev)).body.match).toEqual({ state: 'none', reason: 'nobody' });
    expect(await platformRepo.valentine.run(TENANT_ID, SEASON)).toMatchObject({ engine: rules.ENGINE_VERSION, bank: rules.BANK_VERSION, pool: 4, pairs: 1, nobody: 1, low: 1, taken: 0, purgedAt: null });

    // Once: a second pass changes nothing, and nobody joins a pool that has been paired.
    const before = await prisma.valentineResult.findMany({ orderBy: { userId: 'asc' } });
    await sweep();
    expect(await prisma.valentineResult.findMany({ orderBy: { userId: 'asc' } })).toEqual(before);
    expect(await prisma.valentineRun.count()).toBe(1);
    expect(await platformRepo.valentine.join({ tenantId: TENANT_ID, userId: cat.userId, season: SEASON, entry: rules.readEntry(entry('woman', ['woman'])) as rules.Entry, counted: true, had: 0, now: new Date(REVEAL) })).toBe('closed');
  });

  it('takes the better pair first when a third player fits both', async () => {
    // eve agrees with fox on 14 of 14 and with gus on 10 of 14: eve and fox are the pair, and gus hears his close one was closer to someone else.
    const [eve, fox, gus] = [await adult('eve'), await adult('fox'), await adult('gus')];
    await survey(eve, () => 0);
    await survey(fox, () => 0);
    await survey(gus, (_c, i) => (i < 10 ? 0 : 1));
    await join(eve, entry('woman', ['man']));
    await join(fox, entry('man', ['woman']));
    await join(gus, entry('man', ['woman']));
    world.clock.now = REVEAL;
    await sweep();
    expect((await get(eve)).body.match).toMatchObject({ state: 'matched', handle: 'fox' });
    expect((await get(fox)).body.match).toMatchObject({ state: 'matched', handle: 'eve' });
    expect((await get(gus)).body.match).toEqual({ state: 'none', reason: 'taken' });
  });

  it('pairs a player who played every day with one who only did the short version', async () => {
    const [ana, ben] = [await adult('ana'), await adult('ben')];
    world.clock.now = day(14);
    for (const s of rules.STORY) expect((await scene(ana, s.day, picksOf(s.day))).body.counted, s.name).toBe(true);
    await survey(ben, () => 0);
    await join(ana, entry('woman', ['man']));
    await join(ben, entry('man', ['woman']));
    expect(Object.keys((await get(ana)).body.answers ?? {})).toHaveLength(rules.CARD_SIZES.size);
    world.clock.now = REVEAL;
    await sweep();
    expect((await get(ana)).body.match).toMatchObject({ state: 'matched', handle: 'ben', shared: 14, agreed: 14 });
    expect((await get(ben)).body.match).toMatchObject({ state: 'matched', handle: 'ana', shared: 14, agreed: 14 });
  });

  it('never pairs two players when either blocked the other', async () => {
    const [ana, ben] = [await adult('ana'), await adult('ben')];
    await survey(ana);
    await survey(ben);
    await join(ana, entry('woman', ['man']));
    await join(ben, entry('man', ['woman']));
    expect((await call(world, ben, 'PUT', '/api/v1/blocks/ana')).status).toBeLessThan(300);
    world.clock.now = REVEAL;
    await sweep();
    expect((await get(ana)).body.match).toEqual({ state: 'none', reason: 'nobody' });
    expect((await get(ben)).body.match).toEqual({ state: 'none', reason: 'nobody' });
  });

  it('leaves out a joined player who did not finish the short version, a load-test account, a closed account and one who said under 18', async () => {
    const [ana, half, bot, gone, kid] = [await adult('ana'), await adult('half'), await adult('bot'), await adult('gone'), await adult('kid')];
    await survey(ana);
    for (const c of rules.ANCHORS.slice(0, 13)) await answer(half, c.id, 0);
    await prisma.user.update({ where: { id: bot.userId }, data: { isSynthetic: true } });
    for (const p of [bot, gone, kid]) await survey(p);
    await join(ana, entry('woman', ['man']));
    for (const p of [half, bot, gone, kid]) expect((await join(p, entry('man', ['woman']))).status).toBe(200);
    await prisma.user.update({ where: { id: gone.userId }, data: { status: 'suspended' } });
    await call(world, kid, 'PATCH', '/api/v1/account', { adult: false });

    world.clock.now = REVEAL;
    await sweep();
    // ana fit all four on paper. None of them is in the pool, so she is told nobody fits, not handed one of them.
    expect(await platformRepo.valentine.run(TENANT_ID, SEASON)).toMatchObject({ pool: 1, pairs: 0, nobody: 1 });
    expect((await get(ana)).body.match).toEqual({ state: 'none', reason: 'nobody' });
    expect((await get(half)).body.match).toEqual({ state: 'out' });
    expect((await get(half)).body.entry).not.toBeNull();
    expect((await get(bot)).body.match).toEqual({ state: 'out' });
  });

  it('never pairs across campuses', async () => {
    const ana = await adult('ana');
    await survey(ana);
    await join(ana, entry('woman', ['man']));
    const away = await outsider('away');
    await prisma.user.update({ where: { id: away }, data: { adultAttestedAt: new Date(day(1)) } });
    await prisma.valentineEntry.create({ data: { tenantId: 'ten_other', userId: away, season: SEASON, gender: 'man', into: ['woman'], goal: 'open', contactKind: 'instagram', contactValue: 'away', joinedAt: new Date(day(1)), updatedAt: new Date(day(1)) } });
    await prisma.valentineAnswer.createMany({ data: rules.ANCHORS.map((c) => ({ tenantId: 'ten_other', userId: away, season: SEASON, cardId: c.id, option: 0, at: new Date(day(1)) })) });
    world.clock.now = REVEAL;
    await sweep();
    expect((await get(ana)).body.match).toEqual({ state: 'none', reason: 'nobody' });
    expect(await prisma.valentineResult.count({ where: { userId: away } })).toBe(0);
  });
});

describe('after matches are out', () => {
  async function matched(): Promise<[Player, Player]> {
    const [ana, ben] = [await adult('ana'), await adult('ben')];
    await survey(ana);
    await survey(ben);
    await join(ana, entry('woman', ['man']));
    await join(ben, entry('man', ['woman']));
    world.clock.now = REVEAL;
    await sweep();
    expect((await get(ana)).body.match).toMatchObject({ state: 'matched', handle: 'ben' });
    return [ana, ben];
  }

  it('stops showing a match their contact the moment that player leaves, and deletes everything they gave', async () => {
    const [ana, ben] = await matched();
    expect((await leave(ben)).status).toBe(204);
    expect((await get(ana)).body.match).toEqual({ state: 'gone' });
    expect(JSON.stringify((await get(ana)).body)).not.toContain('ben');
    expect((await get(ben)).body).toMatchObject({ entry: null, answers: {}, match: { state: 'out' } });
    expect(await prisma.valentineEntry.count({ where: { userId: ben.userId } })).toBe(0);
    expect(await prisma.valentineAnswer.count({ where: { userId: ben.userId } })).toBe(0);
    expect(await prisma.valentineResult.count({ where: { userId: ben.userId } })).toBe(0);
    expect((await prisma.valentineResult.findFirst({ where: { userId: ana.userId } }))?.partnerUserId).toBeNull();
    // Leaving twice is fine.
    expect((await leave(ben)).status).toBe(204);
  });

  it('hides both from each other when either blocks the other, and shows them again if the block is lifted', async () => {
    const [ana, ben] = await matched();
    expect((await call(world, ana, 'PUT', '/api/v1/blocks/ben')).status).toBeLessThan(300);
    expect((await get(ana)).body.match).toEqual({ state: 'gone' });
    expect((await get(ben)).body.match).toEqual({ state: 'gone' });
    expect((await call(world, ana, 'DELETE', '/api/v1/blocks/ben')).status).toBeLessThan(300);
    expect((await get(ben)).body.match).toMatchObject({ state: 'matched', handle: 'ana' });
  });

  it('hides a match whose account was closed or deleted', async () => {
    const [ana, ben] = await matched();
    await prisma.user.update({ where: { id: ben.userId }, data: { status: 'suspended' } });
    expect((await get(ana)).body.match).toEqual({ state: 'gone' });
    await prisma.user.update({ where: { id: ben.userId }, data: { status: 'active' } });
    expect((await get(ana)).body.match).toMatchObject({ state: 'matched', handle: 'ben' });

    // Ben deletes his account in Settings: everything he gave goes with it, and Ana is told he is gone.
    expect((await call(world, ben, 'DELETE', '/api/v1/account', { confirm: 'ben' })).status).toBe(204);
    expect((await get(ana)).body.match).toEqual({ state: 'gone' });
    expect(await prisma.valentineEntry.count({ where: { userId: ben.userId } })).toBe(0);
    expect(await prisma.valentineAnswer.count({ where: { userId: ben.userId } })).toBe(0);
    expect(await prisma.valentineResult.count({ where: { OR: [{ userId: ben.userId }, { partnerUserId: ben.userId }] } })).toBe(0);
    // Her own result stays hers, with nobody on it.
    expect(await prisma.valentineResult.findFirst({ where: { userId: ana.userId }, select: { matched: true, partnerUserId: true } })).toEqual({ matched: true, partnerUserId: null });
  });

  it('deletes everything players gave the day after the season ends, and keeps only the counts', async () => {
    const [ana] = await matched();
    world.clock.now = LAST_DAY;
    await sweep();
    expect((await get(ana)).body.match).toMatchObject({ state: 'matched' });
    expect((await rowsOf()).slice(0, 3)).toEqual([2, 28, 2]);

    world.clock.now = DAY_AFTER;
    expect((await get(ana)).status).toBe(404);
    await sweep();
    expect(await rowsOf()).toEqual([0, 0, 0, 1]);
    const run = await platformRepo.valentine.run(TENANT_ID, SEASON);
    expect(run).toMatchObject({ pool: 2, pairs: 1 });
    expect(run?.purgedAt?.getTime()).toBe(DAY_AFTER);
    // The deletion does not wait for the switch: a season that was turned off is emptied all the same.
    await sweep();
    expect(await prisma.valentineRun.count()).toBe(1);
  });

  it('deletes an ended season even when Valentine has been switched off', async () => {
    await matched();
    release(false);
    world.clock.now = DAY_AFTER;
    await sweep();
    expect(await rowsOf()).toEqual([0, 0, 0, 1]);
  });
});

describe('a pinned season', () => {
  it('plays a whole season in December under its own name, and leaves the calendar\'s season untouched', async () => {
    // A test site: games from December 10, matches the morning of December 24, open through January 7.
    pin({ firstDay: '2026-12-10' });
    world.clock.now = Date.parse('2026-12-10T15:00:00.000Z');
    const [ana, ben] = [await adult('ana'), await adult('ben')];
    expect((await get(ana)).body).toMatchObject({ phase: 'open', round: 1, season: { id: 20261210, firstDay: '2026-12-10', lastDay: '2026-12-23', revealAt: '2026-12-24T15:00:00.000Z', endsDay: '2027-01-07' } });
    await survey(ana);
    await survey(ben);
    await join(ana, entry('woman', ['man']));
    await join(ben, entry('man', ['woman']));
    world.clock.now = Date.parse('2026-12-24T15:00:00.000Z');
    await sweep();
    expect((await get(ana)).body.match).toMatchObject({ state: 'matched', handle: 'ben' });
    expect(await platformRepo.valentine.run(TENANT_ID, 20261210)).toMatchObject({ pool: 2, pairs: 1 });

    // The day after it ends: its answers are deleted, the pin is spent, and February's season is the one coming.
    world.clock.now = Date.parse('2027-01-08T15:00:00.000Z');
    await sweep();
    expect(await rowsOf()).toEqual([0, 0, 0, 1]);
    expect((await get(ana)).body).toMatchObject({ phase: 'soon', season: { id: SEASON } });

    // February's season is its own: the same two players play, join and are paired again.
    world.clock.now = day(1);
    expect((await get(ana)).body).toMatchObject({ phase: 'open', round: 1, answers: {}, entry: null });
    await survey(ana);
    await survey(ben);
    await join(ana, entry('woman', ['man']));
    await join(ben, entry('man', ['woman']));
    world.clock.now = REVEAL;
    await sweep();
    expect((await get(ben)).body.match).toMatchObject({ state: 'matched', handle: 'ana' });
    expect(await prisma.valentineRun.count()).toBe(2);
  });

  it('does not delete a running season because an operator moved the pin, and lets a player leave it all the same', async () => {
    const ana = await adult('ana');
    await survey(ana);
    await join(ana, entry('woman', ['man']));
    // Day 6 of the calendar's season, and the pin now names another one.
    world.clock.now = day(6);
    pin({ firstDay: '2027-02-20' });
    await sweep();
    expect(await rowsOf()).toEqual([1, 14, 0, 0]);
    // The room shows the season the campus is now in, where she has given nothing.
    expect((await get(ana)).body).toMatchObject({ phase: 'soon', season: { id: 20270220 } });
    // Leaving still deletes what the other season holds of hers.
    expect((await leave(ana)).status).toBe(204);
    expect(await rowsOf()).toEqual([0, 0, 0, 0]);
  });

  it('deletes a season an operator moved away from once its own days are over', async () => {
    const ana = await adult('ana');
    await survey(ana);
    await join(ana, entry('woman', ['man']));
    pin({ firstDay: '2027-02-20' });
    world.clock.now = LAST_DAY;
    await sweep();
    expect(await rowsOf()).toEqual([1, 14, 0, 0]);
    world.clock.now = DAY_AFTER;
    await sweep();
    expect(await rowsOf()).toEqual([0, 0, 0, 0]);
  });
});

describe('the staff desk', () => {
  it('is for staff, and holds counts and nothing that names a player, an answer or a pair', async () => {
    const [ana, ben, cat] = [await adult('ana'), await adult('ben'), await adult('cat')];
    await survey(ana);
    await survey(ben);
    await answer(cat, rules.ANCHORS[0]!.id, 0);
    await join(ana, entry('woman', ['man']));
    await join(cat, entry('woman', ['man']));
    expect((await call(world, null, 'GET', '/api/v1/staff/valentine')).status).toBe(401);
    expect((await call(world, ana, 'GET', '/api/v1/staff/valentine')).status).toBe(403);

    const staff = await signIn(world, 'staffer');
    await promote(staff, 'moderator');
    const open = await call<rules.ValentineDesk>(world, staff, 'GET', '/api/v1/staff/valentine');
    expect(open.status).toBe(200);
    expect(open.body).toEqual({ enabled: true, phase: 'open', season: expect.objectContaining({ id: SEASON }), played: 3, joined: 2, ready: 1, run: null });

    await join(ben, entry('man', ['woman']));
    world.clock.now = REVEAL;
    await sweep();
    const out = await call<rules.ValentineDesk>(world, staff, 'GET', '/api/v1/staff/valentine');
    expect(out.body).toMatchObject({ phase: 'revealed', played: 3, joined: 3, ready: 2, run: { at: new Date(REVEAL).toISOString(), engine: rules.ENGINE_VERSION, pool: 2, pairs: 1, nobody: 0, low: 0, taken: 0 } });
    for (const p of [ana, ben, cat]) {
      expect(out.raw).not.toContain(p.userId);
      expect(out.raw).not.toContain(p.handle);
    }
    expect(out.raw).not.toMatch(/handle|contact|woman|"man"|instagram/);

    // Off, the desk still answers, and says so.
    release(false);
    expect((await call<rules.ValentineDesk>(world, staff, 'GET', '/api/v1/staff/valentine')).body).toMatchObject({ enabled: false, joined: 3 });
  });
});

describe('who the story is with', () => {
  const who = (p: Player | null, pick: unknown, had?: number) => call<rules.WhoResponse>(world, p, 'POST', '/api/v1/valentine/who', { who: pick, ...(had === undefined ? {} : { had }) });

  it('is picked once, kept beside the answers, and gone with them', async () => {
    const ana = await adult('ana');
    const picked = await who(ana, 1);
    expect([picked.status, picked.body]).toEqual([200, { answers: { [rules.WHO]: 1 } }]);
    expect((await who(ana, 4)).body.answers).toEqual({ [rules.WHO]: 1 });
    expect((await get(ana)).body.answers).toEqual({ [rules.WHO]: 1 });
    expect((await leave(ana)).status).toBe(204);
    expect((await get(ana)).body.answers).toEqual({});
    // From a page that still shows the pick she took back.
    expect((await who(ana, 4, 1)).status).toBe(409);
    expect(await prisma.valentineAnswer.count()).toBe(0);
  });

  it('is one of the nine, from a signed-in player of 18 and over, while the days are on', async () => {
    const ana = await adult('ana');
    for (const bad of [-1, rules.CAST.length, 0.5, '1', null, undefined]) expect((await who(ana, bad)).status, String(bad)).toBe(422);
    expect((await who(null, 1)).status).toBe(401);
    const kid = await signIn(world, 'kid');
    expect((await who(kid, 1)).status).toBe(403);
    world.clock.now = NIGHT_BEFORE;
    expect((await who(ana, 1)).status).toBe(409);
    expect(await prisma.valentineAnswer.count()).toBe(0);
  });

  it('is never counted as playing, never compared, and never told to a match or the desk', async () => {
    const [ana, ben, cat] = [await adult('ana'), await adult('ben'), await adult('cat')];
    for (const [p, pick] of [[ana, 4], [ben, 4], [cat, 0]] as const) await who(p, pick);
    for (const p of [ana, ben]) await survey(p);
    await join(ana, entry('woman', ['man']));
    await join(ben, entry('man', ['woman']));
    const staff = await signIn(world, 'staffer');
    await promote(staff, 'moderator');
    expect((await call<rules.ValentineDesk>(world, staff, 'GET', '/api/v1/staff/valentine')).body).toMatchObject({ played: 2, ready: 2 });
    world.clock.now = REVEAL;
    await sweep();
    const match = await get(ana);
    expect(match.body.match).toMatchObject({ state: 'matched', shared: 14, agreed: 14 });
    expect(JSON.stringify(match.body.match)).not.toMatch(/Dre|"who"/);
  });
});

describe('a scene', () => {
  const FIRST = [0, 1, 1, 0, 2, 1];
  const OTHER = [1, 0, 2, 1, 0, 2];
  const told = rules.sceneAnswers(rules.STORY[0]!, FIRST);
  const stored = async (p: Player): Promise<Record<string, number>> =>
    Object.fromEntries((await prisma.valentineAnswer.findMany({ where: { userId: p.userId } })).map((r) => [r.cardId, r.option]));

  it('is for signed-in players of 18 and over, and shut once the days are over', async () => {
    expect((await scene(null, 1, FIRST)).status).toBe(401);
    const kid = await signIn(world, 'kid');
    expect((await call(world, kid, 'PATCH', '/api/v1/account', { adult: false })).status).toBe(200);
    expect((await scene(kid, 1, FIRST)).status).toBe(403);
    const ana = await adult('ana');
    world.clock.now = NIGHT_BEFORE;
    expect((await scene(ana, 1, FIRST)).status).toBe(409);
    expect(await prisma.valentineAnswer.count()).toBe(0);
  });

  it('is stored whole and once: a second changes nothing and says so, also when two arrive together', async () => {
    const ana = await adult('ana');
    const first = await scene(ana, 1, FIRST);
    expect([first.status, first.body]).toEqual([200, { answers: told, counted: true, split: null }]);
    const second = await scene(ana, 1, OTHER);
    expect([second.status, second.body]).toMatchObject([200, { answers: told, counted: false }]);
    expect(await stored(ana)).toEqual(told);

    const ben = await adult('ben');
    const both = await Promise.all([scene(ben, 1, FIRST), scene(ben, 1, OTHER)]);
    expect(both.map((r) => r.body.counted).sort()).toEqual([false, true]);
    expect(await stored(ben)).toEqual(rules.sceneAnswers(rules.STORY[0]!, both[0].body.counted ? FIRST : OTHER));
  });

  it('refuses half a scene, a day there is none of, and a moment sent as a card, and stores nothing of any', async () => {
    world.clock.now = day(14);
    const ana = await adult('ana');
    for (const bad of [undefined, [], FIRST.slice(0, 5), [...FIRST.slice(0, 5), 9], 'scene', picksOf(2)]) expect((await scene(ana, 1, bad)).status, JSON.stringify(bad)).toBe(422);
    for (const bad of [0, 15, 1.5, '1', null, undefined]) expect((await scene(ana, bad, FIRST)).status, String(bad)).toBe(422);
    for (const s of rules.STORY) for (const id of rules.sceneOnly(s).slice(0, 1)) expect((await answer(ana, id, 0)).status, id).toBe(409);
    expect(await stored(ana)).toEqual({});
  });

  it('keeps a key moment where the short version first answered it, and takes the rest of the day', async () => {
    const ana = await adult('ana');
    expect((await answer(ana, 'tempo', 2)).status).toBe(200);
    expect((await scene(ana, 1, FIRST)).body).toMatchObject({ answers: { ...told, tempo: 2 }, counted: true });
  });

  it("says how the campus did the day's key moment, once enough have", async () => {
    for (let i = 0; i < 9; i++) expect((await scene(await adult(`rider${i}`), 1, i < 3 ? OTHER : FIRST)).body.split).toBeNull();
    expect((await scene(await adult('tenth'), 1, FIRST)).body.split).toEqual([70, 30, 0]);
  });

  it('stores nothing from a page that loaded before its player left', async () => {
    const ana = await adult('ana');
    expect((await answer(ana, rules.ANCHORS[0]!.id, 0)).status).toBe(200);
    expect((await leave(ana)).status).toBe(204);
    expect((await scene(ana, 1, FIRST, 1)).status).toBe(409);
    expect(await stored(ana)).toEqual({});
  });

  it('matches two players on the same choices made from different sides', async () => {
    // Signed in until there is one on each side, and a third who plays the other way.
    const people: Player[] = [];
    for (let i = 0; i < 12 && new Set(people.map((p) => rules.seatOf(p.userId, SEASON))).size < 2; i++) people.push(await adult(`rider${i}`));
    const on = people.find((p) => rules.seatOf(p.userId, SEASON) === 'on')!;
    const sat = people.find((p) => rules.seatOf(p.userId, SEASON) === 'sat')!;
    const far = await adult('far');
    for (const [p, picks] of [[on, FIRST], [sat, FIRST], [far, OTHER]] as const) {
      await survey(p, (c, i) => (c.id === 'tempo' ? picks[0]! : i % 2));
      expect((await scene(p, 1, picks)).body.counted).toBe(true);
      expect((await join(p, entry('nonbinary', ['nonbinary']))).status).toBe(200);
    }
    world.clock.now = REVEAL;
    await sweep();
    const match = (await get(on)).body.match;
    expect(match).toMatchObject({ state: 'matched', shared: 19, agreed: 19 });
    expect(await prisma.valentineResult.findFirst({ where: { userId: on.userId } })).toMatchObject({ partnerUserId: sat.userId });
    // What the two share is told in words that are true of both sides.
    const words = rules.ROUNDS.flatMap((r) => r.cards.flatMap((c) => c.options));
    for (const l of match?.state === 'matched' ? match.both : []) expect(words).toContain(l.answer);
  });
});
