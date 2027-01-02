// Common Ground through the real app and database (docs/GROUND.md): closed until an operator turns it
// on, two players matched on a campus, the promise before the options, the same wood never spent twice
// however many requests carry it, the night, a betrayal, a partner who stops, a block, a deleted
// account, and what the campus is told.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ground as g, type feed } from '@quad/core';
import { TENANT_ID, call, makeWorld, platformRepo, prisma, reset, seedWorld, signIn, type Player, type World } from './harness.js';

const NOW = '2027-02-01T18:00:00.000Z';
const gamesFile = path.join(mkdtempSync(path.join(tmpdir(), 'ground-')), 'games.json');
writeFileSync(gamesFile, JSON.stringify({ ground: { enabled: true } }));
const SECOND = 1000;
const HOUR = 3_600_000;

let world: World;
let ana: Player;
let ben: Player;

beforeEach(async () => {
  process.env['AFTERCLASS_GAMES_FILE'] = gamesFile;
  await reset();
  await seedWorld();
  world = await makeWorld({ at: NOW, sessionTtlSeconds: 90 * 86_400 });
  ana = await signIn(world, 'ana');
  ben = await signIn(world, 'ben');
});
afterAll(async () => {
  delete process.env['AFTERCLASS_GAMES_FILE'];
  await prisma.$disconnect();
});

type Refused = { error: { details?: { reason?: string } } };
const look = async (p: Player): Promise<g.View> => (await call<g.View>(world, p, 'GET', '/api/v1/ground')).body;
const send = (p: Player, act: string, input: Record<string, unknown> = {}) => call<g.View & g.SetOutResponse & Refused>(world, p, 'POST', `/api/v1/ground/${act}`, input);
const wait = (ms: number): void => void (world.clock.now += ms);

/** Both look, and meet. */
async function meet(a = ana, b = ben): Promise<void> {
  await send(a, 'find');
  expect((await send(b, 'find')).body.at).toBe('camp');
}
/** The camp as it is stored, and a way to put it somewhere else: what a hundred turns would have led to. */
const stored = async (): Promise<{ id: string; state: g.Camp; seatA: string | null; seatB: string | null }> => {
  const row = await prisma.groundCamp.findFirstOrThrow({ where: { endedAt: null }, orderBy: { startedAt: 'desc' } });
  return { id: row.id, state: row.state as unknown as g.Camp, seatA: row.seatA, seatB: row.seatB };
};
async function rig(change: (camp: g.Camp) => g.Camp): Promise<void> {
  const { id, state } = await stored();
  await prisma.groundCamp.update({ where: { id }, data: { state: change(state) as object } });
}
const seatOf = async (p: Player): Promise<g.SeatNo> => ((await stored()).seatA === p.userId ? 0 : 1);
const edit = async (p: Player, change: (s: g.Seat) => Partial<g.Seat>): Promise<void> => {
  const seat = await seatOf(p);
  await rig((camp) => ({ ...camp, seats: camp.seats.map((s, i) => (i === seat ? { ...s, ...change(s) } : s)) as unknown as g.Camp['seats'] }));
};

/** Out and back with nothing, in the time it takes. */
async function gather(p: Player, day: number): Promise<g.View> {
  expect((await send(p, 'gather', { day })).status).toBe(200);
  wait(20 * SECOND);
  const back = await send(p, 'haul', { day, trail: { turns: [], end: 400 } });
  expect(back.status).toBe(200);
  return back.body;
}
/** A whole turn. `deed`, when given, is put in the player's first option once the real two are drawn. */
async function turn(p: Player, over: { answer?: g.Answer; deed?: g.Option } = {}): Promise<g.View> {
  const day = (await look(p)).camp!.day;
  await gather(p, day);
  expect((await send(p, 'answer', { day, answer: over.answer ?? 'no' })).status).toBe(200);
  await edit(p, (s) => ({ turn: { ...s.turn, options: [over.deed ?? { do: 'chop' }, { do: 'rest' }] } }));
  expect((await send(p, 'choose', { day, pick: 0 })).status).toBe(200);
  // The evening before the wolves there is nothing left to ask.
  if ((await look(p)).camp?.step !== 'ask') return look(p);
  const asked = await send(p, 'ask', { day, ask: { good: 'wood', n: 2 } });
  expect(asked.status).toBe(200);
  return asked.body;
}

describe('the door', () => {
  it('is shut until an operator opens it, and is for signed-in players', async () => {
    expect((await call(world, null, 'GET', '/api/v1/ground')).status).toBe(401);
    expect((await call(world, null, 'POST', '/api/v1/ground/find', {})).status).toBe(401);
    expect(await look(ana)).toMatchObject({ open: true, at: 'start', best: 0, me: null });
    delete process.env['AFTERCLASS_GAMES_FILE'];
    expect((await look(ana)).open).toBe(false);
    for (const act of ['find', 'gather', 'haul', 'deal', 'answer', 'choose', 'ask', 'on']) expect((await send(ana, act, { day: 1 })).status, act).toBe(404);
    expect(await prisma.groundLife.count()).toBe(0);
  });
});

describe('meeting somebody', () => {
  it('puts the next two waiting together, and each sees only a username and a character', async () => {
    expect((await send(ana, 'find')).body).toMatchObject({ at: 'looking', camp: null });
    const seen = (await send(ben, 'find')).body;
    expect(seen.camp!.partner).toEqual({ card: { handle: 'ana', look: expect.anything() as unknown }, computer: false });
    expect((await look(ana)).camp).toMatchObject({ day: 1, step: 'gather', partner: { card: { handle: 'ben' } }, myAsk: seen.camp!.theirAsk });
    expect((await look(ana)).me).toMatchObject({ wood: 6, food: 6, health: 10, day: 1, huts: 0 });
  });

  it('seats the computer after eight seconds, and always says so', async () => {
    await send(ana, 'find');
    wait(5 * SECOND);
    expect((await look(ana)).at).toBe('looking');
    wait(3 * SECOND);
    const seen = await look(ana);
    expect(seen.camp!.partner).toEqual({ card: null, computer: true });
    // It has taken its turn: its answer is there to hear, and nothing else of it is.
    expect(g.ANSWERS).toContain(seen.camp!.theirAnswer);
    expect(seen.camp!).toMatchObject({ theyAreDone: true, morning: null });
  });

  it('never puts two together who blocked each other, and never somebody who shut the page', async () => {
    await call(world, ana, 'PUT', '/api/v1/blocks/ben');
    await send(ana, 'find');
    expect((await send(ben, 'find')).body.at).toBe('looking');
    const cat = await signIn(world, 'cat');
    wait(7 * SECOND);
    expect((await send(cat, 'find')).body.at).toBe('looking');
    // Ana comes back a while later: she was not there, so she is asked to press again.
    wait(HOUR);
    expect((await look(ana)).at).toBe('start');
  });

  it('two presses at once make one camp', async () => {
    await send(ana, 'find');
    await Promise.all([send(ben, 'find'), look(ana), send(ben, 'find'), look(ana)]);
    expect(await prisma.groundCamp.count()).toBe(1);
    expect([(await look(ana)).at, (await look(ben)).at]).toEqual(['camp', 'camp']);
  });
});

describe('a turn', () => {
  beforeEach(() => meet());

  it('sends no options before the promise is locked, however the page asks', async () => {
    const raws: string[] = [];
    const keep = async (r: Promise<{ raw: string }>): Promise<void> => void raws.push((await r).raw);
    await keep(call(world, ana, 'GET', '/api/v1/ground'));
    await keep(send(ana, 'gather', { day: 1 }));
    wait(20 * SECOND);
    await keep(send(ana, 'choose', { day: 1, pick: 0 }));
    await keep(send(ana, 'haul', { day: 1, trail: { turns: [], end: 400 } }));
    await keep(send(ana, 'choose', { day: 1, pick: 0 }));
    await keep(send(ana, 'ask', { day: 1, ask: { good: 'wood', n: 1 } }));
    await keep(call(world, ana, 'GET', '/api/v1/ground'));
    for (const raw of raws) {
      expect(raw).not.toContain('"do"');
      expect(raw).not.toContain('"options":[');
      expect(raw).not.toContain('"had"');
    }
    // And they are in no table either: they do not exist yet.
    expect((await stored()).state.seats[await seatOf(ana)].turn.options).toBeNull();
    const answered = (await send(ana, 'answer', { day: 1, answer: 'okay' })).body;
    expect(answered.camp!.options).toHaveLength(2);
    // The other one hears the word at once, and nothing of what it was worth.
    const heard = await call<g.View>(world, ben, 'GET', '/api/v1/ground');
    expect(heard.body.camp).toMatchObject({ theirAnswer: 'okay', options: null, morning: null });
    expect(heard.raw).not.toContain('"do"');
  });

  it('spends the same wood once, however many times it is sent', async () => {
    await gather(ana, 1);
    await send(ana, 'answer', { day: 1, answer: 'okay' });
    await edit(ana, (s) => ({ wood: 6, turn: { ...s.turn, options: [{ do: 'send', good: 'wood', n: 6 }, { do: 'hut' }] } }));
    const tries = await Promise.all([0, 1, 0, 1, 0].map((pick) => send(ana, 'choose', { day: 1, pick })));
    expect(tries.map((t) => t.status).sort()).toEqual([200, 409, 409, 409, 409]);
    expect([0, 1]).toContain((await look(ana)).me!.wood);
    const seat = (await stored()).state.seats[await seatOf(ana)];
    expect(seat.wood).toBe(seat.turn.pick === 0 ? 0 : 1);
  });

  it('takes the haul from the walk and never from the page, and refuses one that came too soon or too late', async () => {
    const out = (await send(ana, 'gather', { day: 1 })).body;
    const clearing = g.layOut(out.clearing);
    const trail = g.stroll(clearing);
    wait(trail.end * g.TICK_MS - 1);
    expect((await send(ana, 'haul', { day: 1, trail })).body.error.details?.reason).toBe('early');
    expect((await send(ana, 'haul', { day: 1, trail: { turns: [[0, 99]], end: 10 } })).status).toBe(422);
    wait(1);
    const real = g.haulOf(g.walk(clearing, trail));
    const back = (await send(ana, 'haul', { day: 1, trail, haul: { wood: 99, food: 99 }, wood: 99 })).body;
    expect(back.camp!.haul).toEqual(real);
    expect(back.me).toMatchObject({ wood: 6 + real.wood, food: 6 + real.food });
    expect((await send(ana, 'haul', { day: 1, trail })).body.error.details?.reason).toBe('turn');
    await send(ben, 'gather', { day: 1 });
    wait(60 * SECOND);
    expect((await send(ben, 'haul', { day: 1, trail: { turns: [], end: 1 } })).body.error.details?.reason).toBe('late');
    // Out again: the same clearing, and a fresh clock.
    await gather(ben, 1);
  });

  it('waits for both, then tells each what the other one did', async () => {
    expect((await turn(ana, { answer: 'okay' })).camp).toMatchObject({ day: 1, step: 'done', theyAreDone: false });
    const dawn = await turn(ben, { answer: 'silent', deed: { do: 'hut' } });
    expect(dawn.camp).toMatchObject({ day: 2, step: 'gather', morning: { answer: 'okay', did: { do: 'chop' }, kept: false, myDeed: { do: 'hut' } } });
    expect(dawn.me).toMatchObject({ day: 2, huts: 1, wood: 0, food: 4 }); // 6 less the hut's 5, and the last one burned
    expect((await look(ana)).camp!.morning).toMatchObject({ answer: 'silent', did: { do: 'hut' } });
    // A page still on yesterday can do nothing today.
    expect((await send(ana, 'gather', { day: 1 })).body.error.details?.reason).toBe('day');
    // A finished turn is one play each, and pays nothing.
    const plays = await prisma.gameDay.findMany({ where: { gameId: 'ground' }, select: { userId: true, score: true } });
    expect(plays.map((p) => p.score)).toEqual([1, 1]);
    expect(await prisma.ledgerEntry.count({ where: { userId: ana.userId, refId: 'ground' } })).toBe(0);
  });
});

describe('days that differ', () => {
  it('sends where one can gather and never what lies there, holds a player to the place they set out for, and refuses a made-up one', async () => {
    await meet();
    await edit(ana, () => ({ day: 6 }));
    await turn(ana);
    await turn(ben);
    const seen = await call<g.View>(world, ana, 'GET', '/api/v1/ground');
    expect(seen.body.camp!.places).toHaveLength(2);
    for (const secret of ['"seed"', '"par"', '"woodIn100"']) expect(seen.raw).not.toContain(secret);
    expect((await send(ana, 'gather', { day: 2, place: 2 })).status).toBe(422);
    const first = (await send(ana, 'gather', { day: 2, place: 1 })).body;
    expect((await send(ana, 'gather', { day: 2, place: 0 })).body.clearing).toEqual(first.clearing);
    const clearing = g.layOut(first.clearing);
    const trail = g.stroll(clearing);
    wait(trail.end * g.TICK_MS);
    const { wood, food, back } = g.haulOf(g.walk(clearing, trail));
    expect((await send(ana, 'haul', { day: 2, trail })).body.camp!.haul).toEqual({ wood, food, back });
  });

  it('swaps with a trader once, however many times it is asked, and feeds one dog between two', async () => {
    await meet();
    expect((await send(ana, 'deal', { day: 1 })).status).toBe(409);
    await rig((c) => ({ ...c, visitor: { who: 'trader', wants: { good: 'wood', n: 2 }, gives: { good: 'food', n: 4 } } }));
    const tries = await Promise.all([1, 2, 3].map(() => send(ana, 'deal', { day: 1 })));
    expect(tries.map((t) => t.status).sort()).toEqual([200, 409, 409]);
    expect((await look(ana)).me).toMatchObject({ wood: 4, food: 10 });
    await edit(ben, () => ({ wood: 1 }));
    expect((await send(ben, 'deal', { day: 1 })).body.error.details?.reason).toBe('short');
    await rig((c) => ({ ...c, visitor: { who: 'dog', wants: g.DOG_EATS }, seats: c.seats.map((s) => ({ ...s, turn: { ...s.turn, dealt: false } })) as unknown as g.Camp['seats'] }));
    const both = await Promise.all([send(ana, 'deal', { day: 1 }), send(ben, 'deal', { day: 1 })]);
    expect(both.map((t) => t.status).sort()).toEqual([200, 409]);
    expect((await look(ben)).me!.things).toEqual(['dog']);
  });

  it('the wolves come on the fourth night, and both see what became of an okay', async () => {
    await meet();
    await rig((c) => ({ ...c, day: 3 }));
    expect((await turn(ana)).camp).toMatchObject({ step: 'done', wolvesNext: true });
    await turn(ben);
    expect((await look(ana)).camp).toMatchObject({ day: 4, wolves: true, theirAsk: g.WATCH, myAsk: g.WATCH });
    await turn(ana, { answer: 'okay', deed: { do: 'watch' } });
    await turn(ben, { answer: 'okay', deed: { do: 'rest' } });
    expect((await look(ana)).camp).toMatchObject({ day: 5, word: { mine: ['kept'], theirs: ['broken'] }, morning: { wolves: true } });
    expect((await look(ben)).camp).toMatchObject({ word: { mine: ['broken'], theirs: ['kept'] } });
  });
});

describe('a night that fell without somebody', () => {
  const lines = (p: Player) => prisma.notification.findMany({ where: { userId: p.userId, type: 'ground.dawn' }, orderBy: { createdAt: 'asc' } });

  it('puts one line in the bell of whoever was away, never two unread, none for somebody still there, and reading the page clears it', async () => {
    await meet();
    await turn(ana);
    await turn(ben);
    // Twenty seconds is somebody who is still looking at the page.
    expect([await lines(ana), await lines(ben)]).toEqual([[], []]);
    await turn(ana);
    wait(g.TELL_AFTER_MS);
    // Ben's turn goes by the API alone: reading the page as Ana would clear it.
    await turn(ben);
    expect((await lines(ana)).map((l) => [l.data, l.readAt])).toEqual([[{ handle: 'ben', day: 2 }, null]]);
    expect(await lines(ben)).toEqual([]);
    const bell = (await call<{ notifications: { text: string; href: string }[] }>(world, ana, 'GET', '/api/v1/notifications')).raw;
    expect(bell).toContain('@ben took their turn. See how night 2 went');
    await platformRepo.ground.tell(ana.userId, { handle: 'ben', day: 3 });
    expect(await lines(ana)).toHaveLength(1);
    await look(ana);
    expect((await lines(ana))[0]!.readAt).not.toBeNull();
    await platformRepo.ground.tell(ana.userId, { handle: 'ben', day: 3 });
    expect(await lines(ana)).toHaveLength(2);
  });
});

describe('how it ends', () => {
  it('shows both what the other was really offered, and keeps the best number', async () => {
    await meet();
    await edit(ben, () => ({ wood: 0, food: 0, health: 3 }));
    await turn(ana, { answer: 'okay' });
    const over = await turn(ben);
    expect(over).toMatchObject({ at: 'over', me: null, best: 0, over: { ending: 'died', together: 1, lasted: 0, newBest: false, partner: { card: { handle: 'ana' } } } });
    expect(over.over!.story[0]!.them).toMatchObject({ answer: 'okay', options: [{ do: 'chop' }, { do: 'rest' }], pick: 0 });
    const left = await look(ana);
    expect(left).toMatchObject({ at: 'over', best: 1, me: { day: 2 }, over: { ending: 'widowed', lasted: 1, newBest: true } });
    // Ana goes on with what she has; the two are not put straight back together.
    await send(ben, 'find');
    expect((await send(ana, 'find')).body.at).toBe('looking');
    wait(8 * SECOND);
    expect((await look(ana)).me).toMatchObject({ day: 2, wood: left.me!.wood });
    expect((await look(ben)).me).toMatchObject({ day: 1, wood: 6 });
  });

  it('whoever walks out carries twelve, the other one is told, and the campus hears of it without a name', async () => {
    await meet();
    await rig((c) => ({ ...c, day: 9, huts: 2, seats: c.seats.map((s) => ({ ...s, day: 9, wood: 10, food: 10 })) as unknown as g.Camp['seats'] }));
    await turn(ana, { answer: 'okay', deed: { do: 'leave' } });
    const robbed = await turn(ben);
    expect(robbed.over).toMatchObject({ ending: 'robbed', lasted: 9 });
    expect(robbed.me!.huts).toBe(2);
    const thief = await look(ana);
    expect(thief).toMatchObject({ over: { ending: 'left', lasted: 9 }, me: { huts: 0 } });
    expect(thief.me!.wood + thief.me!.food).toBe(12 - 3 - 2);

    const cat = await signIn(world, 'cat');
    const reel: feed.MomentMixCard[] = [];
    for (let from: number | null = 0; from !== null && from < 200; ) {
      const { body }: { body: feed.MixResponse } = await call<feed.MixResponse>(world, cat, 'GET', `/api/v1/feed/mix?from=${from}`);
      reel.push(...body.cards.filter((c): c is feed.MomentMixCard => c.kind === 'moment' && c.game === 'ground'));
      from = body.next;
    }
    const card = reel[0]!;
    expect(card).toMatchObject({ owner: { handle: 'ben' }, facts: { score: 9 }, play: { how: 'robbed', computer: false } });
    expect(JSON.stringify(card)).not.toContain('ana');
  });

  it('a try at somebody else\'s days is won the night the reader gets past them', async () => {
    const made = await platformRepo.moments.offer({ tenantId: TENANT_ID, game: 'ground', type: 'beat', ownerUserId: ben.userId, about: 'run:1', facts: { score: 1 }, play: { how: 'lasted', computer: true }, expiresAt: new Date(world.clock.now + 86_400_000) });
    expect((await call(world, ana, 'POST', `/api/v1/moments/${made}/try`, {})).status).toBe(200);
    const cat = await signIn(world, 'cat');
    await meet(ana, cat);
    for (const day of [1, 2]) {
      expect((await prisma.momentTry.findFirstOrThrow()).outcome, `day ${day}`).toBe('open');
      await edit(ana, () => ({ wood: 9, food: 9 }));
      await edit(cat, () => ({ wood: 9, food: 9 }));
      await turn(ana);
      await turn(cat);
    }
    expect((await prisma.momentTry.findFirstOrThrow()).outcome).toBe('beat');
  });
});

describe('a partner who is gone', () => {
  it('nothing moves while they are away; after a day the other may go, and the computer finishes their run', async () => {
    await meet();
    await turn(ana);
    wait(23 * HOUR);
    expect((await look(ana)).camp).toMatchObject({ day: 1, mayMoveOn: false });
    expect((await send(ana, 'on', { day: 1 })).body.error.details?.reason).toBe('turn');
    wait(HOUR);
    expect((await look(ana)).camp!.mayMoveOn).toBe(true);
    expect((await send(ana, 'on', { day: 1 })).body).toMatchObject({ at: 'over', over: { ending: 'moved', lasted: 0 }, me: { wood: 6, food: 6, day: 1 } });
    expect((await look(ben)).camp).toMatchObject({ day: 1, tookOver: true, partner: { card: null, computer: true } });
    expect((await turn(ben)).at).toBe('camp');
  });

  it('a block mid-run parts them, and a deleted account leaves the computer in its seat and nothing else behind', async () => {
    await meet();
    await call(world, ben, 'PUT', '/api/v1/blocks/ana');
    expect((await look(ben)).over).toMatchObject({ ending: 'moved' });
    expect((await look(ana)).camp!.partner.computer).toBe(true);

    const cat = await signIn(world, 'cat');
    await send(ben, 'find');
    expect((await send(cat, 'find')).body.at).toBe('camp');
    await turn(cat);
    expect((await call(world, ben, 'DELETE', '/api/v1/account', { confirm: 'ben' })).status).toBe(204);
    expect(await prisma.groundLife.count({ where: { userId: ben.userId } })).toBe(0);
    expect(await prisma.groundCamp.count({ where: { OR: [{ seatA: ben.userId }, { seatB: ben.userId }] } })).toBe(0);
    // Cat had finished, so the computer takes the turn that was missing and the night falls.
    expect((await look(cat)).camp).toMatchObject({ day: 2, partner: { card: null, computer: true } });
  });

  it('a finished run is deleted after thirty days; the best number and a run still going stay', async () => {
    await meet();
    await edit(ben, () => ({ wood: 0, food: 0, health: 3 }));
    await turn(ana);
    await turn(ben);
    // `updated_at` is the database's own clock, so the days are put there and not waited for.
    const pass = async (days: number): Promise<void> => {
      await prisma.groundLife.updateMany({ data: { updatedAt: new Date(world.clock.now - days * 24 * HOUR) } });
      await prisma.groundCamp.updateMany({ data: { endedAt: new Date(world.clock.now - days * 24 * HOUR) } });
      await world.app.runGround?.();
    };
    await pass(29);
    expect(await prisma.groundDay.count()).toBe(1);
    await pass(31);
    expect([await prisma.groundDay.count(), await prisma.groundCamp.count()]).toEqual([0, 0]);
    expect(await look(ben)).toMatchObject({ at: 'start', me: null });
    expect(await look(ana)).toMatchObject({ at: 'start', best: 1, me: { day: 2 } });
  });
});
