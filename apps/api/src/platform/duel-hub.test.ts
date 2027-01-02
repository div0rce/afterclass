// The live side of a head-to-head game (docs/DUELS.md), with a clock the test holds and nothing
// behind it but memory: the queue, the computer in the other seat, commands in and out, and results.
// The game is Squirrels, the only one there is.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { duel, squirrels as sq } from '@quad/core';
import type { DuelFinished, DuelStanding } from '@quad/db';
import type { Platform } from './platform.js';
import { AWAY_MS, COUNTS_AFTER_MS, MAX_LIVE, MAX_MISSED, MISSED_KEPT_MS, TICK_MS, createDuels, type DuelPlayer, type Duels } from './duel.js';

/** Matches begun, as a visit is told of them. */
const begun: string[] = [];
const plays = vi.hoisted(() => [] as Array<{ userId: string; gameId: string; key: string }>);
vi.mock('./play.js', () => ({
  recordPlay: async (_platform: unknown, play: { userId: string; gameId: string; key: string }) => {
    plays.push(play);
  },
}));

const checked = vi.hoisted(() => [] as string[]);
vi.mock('./achievements.js', () => ({
  checkAchievements: async (_platform: unknown, _tenantId: string, userId: string) => void checked.push(userId),
}));

let now = 0;
let standings: Map<string, DuelStanding>;
let finished: DuelFinished[];
let blocks: Map<string, Set<string>>;
let synthetic: Set<string>;
/** Players whose sign-in ended, or who were banned, after their page opened. */
let out: Set<string>;
let failStore = false;
let hub: Duels;
/** What wins left for others to beat, newest last, and the ones a newer win replaced. */
let left: Array<{ ownerUserId: string; about: string; facts: object; play: object; expiresAt: Date }>;
let replaced: Array<{ ownerUserId?: string; keepAbout?: string }>;
/** Tries at other players' wins that are still open, and how each was decided. */
let tries: Array<{ userId: string; at: Date; moment: { id: string; type: string; facts: object } }>;
let decided: Array<[momentId: string, userId: string, outcome: string]>;

function fresh(): void {
  now = Date.parse('2027-02-01T18:00:00Z');
  standings = new Map();
  finished = [];
  blocks = new Map();
  synthetic = new Set();
  out = new Set();
  failStore = false;
  [left, replaced, tries, decided] = [[], [], [], []];
  plays.length = 0;
  begun.length = 0;
  checked.length = 0;
  const platform = {
    now: () => new Date(now),
    warn: () => undefined,
    repo: {
      duels: {
        standing: async (userId: string) => standings.get(userId) ?? null,
        finish: async (m: DuelFinished) => {
          if (failStore) throw new Error('no database');
          finished.push(m);
          for (const { userId, ...s } of m.standings) standings.set(userId, s);
          return 'match';
        },
        sweep: async () => 0,
      },
      accounts: {
        cards: async (ids: readonly string[]) => new Map(ids.map((id) => [id, { handle: id }])),
        isSynthetic: async (id: string) => synthetic.has(id),
      },
      social: { blockedWith: async (id: string) => blocks.get(id) ?? new Set<string>() },
      moments: {
        openTries: async ({ userId }: { userId: string }) => tries.filter((t) => t.userId === userId),
        settle: async (t: { momentId: string; userId: string; outcome: string }) => decided.push([t.momentId, t.userId, t.outcome]),
        offer: async (m: (typeof left)[number]) => {
          left.push(m);
          return m.about;
        },
        end: async (e: (typeof replaced)[number]) => replaced.push(e),
      },
    },
  } as unknown as Platform;
  hub = createDuels(platform, (who, game) => begun.push(`${who.userId} ${game}`));
}

interface Page {
  readonly userId: string;
  readonly got: duel.ServerMsg<sq.Cmd, sq.Deck>[];
  dropped: boolean;
  readonly say: (message: unknown) => void;
  readonly close: () => void;
  /** What the socket's own watch says of a page that stopped talking without hanging up: when it last spoke. */
  readonly quiet: (since: number) => void;
  /** The last message of a kind. */
  readonly last: <T extends duel.ServerMsg['t']>(t: T) => Extract<duel.ServerMsg<sq.Cmd, sq.Deck>, { t: T }> | undefined;
}

function open(userId: string, tenantId = 'ten_a'): Page {
  const got: duel.ServerMsg<sq.Cmd, sq.Deck>[] = [];
  const page = { userId, got, dropped: false, asleep: false } as { userId: string; got: typeof got; dropped: boolean; asleep: boolean };
  const player: DuelPlayer = {
    userId, tenantId, game: 'squirrels',
    mayPlay: async () => !out.has(userId),
    send: (m) => got.push(m as duel.ServerMsg<sq.Cmd, sq.Deck>),
    drop: () => {
      page.dropped = true;
    },
    there: () => !page.asleep,
  };
  const wire = hub.connect(player);
  return Object.assign(page, {
    say: (message: unknown) => wire.message(typeof message === 'string' ? message : JSON.stringify(message)),
    close: wire.closed,
    quiet: wire.quiet,
    last: <T extends duel.ServerMsg['t']>(t: T) => got.findLast((m): m is Extract<duel.ServerMsg<sq.Cmd, sq.Deck>, { t: T }> => m.t === t),
  });
}

/** Let the queue's reads land. */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

/** Run the clock forward, a tick at a time. */
async function run(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += TICK_MS) {
    now += TICK_MS;
    hub.tick();
  }
  await settle();
}

async function queued(page: Page, over: Record<string, unknown> = {}): Promise<void> {
  page.say({ t: 'queue', ...over });
  await settle();
}

beforeEach(fresh);

describe('duels: the queue', () => {
  it('is idle until asked, then waits, and says when the computer would step in', async () => {
    const ana = open('ana');
    expect(ana.got).toEqual([{ t: 'idle' }]);
    await queued(ana);
    expect(ana.last('queued')).toEqual({ t: 'queued', since: now, computerAt: now + duel.COMPUTER_AFTER_MS });
    expect(hub.waiting()).toBe(1);
    ana.say({ t: 'leave' });
    expect(hub.waiting()).toBe(0);
    expect(ana.got.at(-1)).toEqual({ t: 'idle' });
    expect(begun).toEqual([]); // waiting is not playing
  });

  it('seats two waiting players of one campus against each other, never against the computer', async () => {
    const [ana, ben] = [open('ana'), open('ben')];
    await queued(ana);
    await queued(ben, { loadout: ['digger', 'mustard', 'gang', 'chonk', 'beagle', 'bagel'] });
    const [a, b] = [ana.last('match'), ben.last('match')];
    expect(a?.seat).toBe(0);
    expect(b?.seat).toBe(1);
    expect(begun.sort()).toEqual(['ana squirrels', 'ben squirrels']);
    expect(a?.id).toBe(b?.id);
    expect(a?.seed).toBe(b?.seed);
    expect(a?.startsAt).toBe(now + duel.COUNT_IN_MS);
    expect(a?.loadouts).toEqual([sq.DEFAULT_DECK, ['digger', 'mustard', 'gang', 'chonk', 'beagle', 'bagel']]);
    expect(a?.sides).toEqual([
      { card: { handle: 'ana' }, computer: false, rating: duel.START_RATING, tier: 'freshman', casual: false },
      { card: { handle: 'ben' }, computer: false, rating: duel.START_RATING, tier: 'freshman', casual: false },
    ]);
    expect(hub.live()).toBe(1);
    expect(hub.waiting()).toBe(0);
  });

  it('keeps apart two campuses, a blocked pair, and a load-test account from a real one', async () => {
    blocks.set('cat', new Set(['dan']));
    synthetic.add('eve');
    const pages = [open('ana', 'ten_a'), open('ben', 'ten_b'), open('cat'), open('dan'), open('eve'), open('fay')];
    // Ana and Ben: different campuses. Cat and Dan: blocked. Eve is a load-test account.
    for (const p of [pages[0]!, pages[1]!]) await queued(p);
    expect(hub.live()).toBe(0);
    for (const p of [pages[2]!, pages[3]!]) await queued(p);
    // Cat may meet Ana (same campus, no block): that is the only pair so far.
    expect(pages[2]!.last('match')?.sides[0].card).toEqual({ handle: 'ana' });
    expect(pages[3]!.last('match')).toBeUndefined();
    await queued(pages[4]!);
    expect(pages[4]!.last('match')).toBeUndefined();
    expect(pages[3]!.last('match')).toBeUndefined();
    await queued(pages[5]!);
    expect(pages[5]!.last('match')?.sides.map((s) => s.card?.handle)).toEqual(['dan', 'fay']);
  });

  it('waits for a close rating first, and reaches further as the wait goes on', async () => {
    standings.set('pro', { ...duel.NEW_STANDING, rating: 1200, played: 30 });
    const [pro, ana] = [open('pro'), open('ana')];
    await queued(pro);
    await queued(ana);
    expect(hub.live()).toBe(0);
    // 200 apart: out of reach until both have waited two seconds.
    await run(1900);
    expect(hub.live()).toBe(0);
    await run(200);
    expect(ana.last('match')?.sides.map((s) => s.rating)).toEqual([1200, duel.START_RATING]);
  });

  it('brings the computer after a wait with nobody to meet, and says it is the computer', async () => {
    const ana = open('ana');
    await queued(ana);
    await run(duel.COMPUTER_AFTER_MS - TICK_MS);
    expect(ana.last('match')).toBeUndefined();
    await run(TICK_MS);
    const match = ana.last('match');
    expect(match?.seat).toBe(0);
    expect(match?.sides[1]).toEqual({ card: null, computer: true, rating: duel.ratingOf(duel.FIRST_MATCH_SKILL), tier: 'freshman', casual: false });
    expect(match?.sides[0].computer).toBe(false);
  });

  it('or at once when asked for, at the player’s own level from their record', async () => {
    standings.set('ana', { ...duel.NEW_STANDING, rating: 1300, played: 12, computerStreak: -2 });
    const ana = open('ana');
    await queued(ana, { computer: true });
    const skill = duel.computerSkill({ rating: 1300, played: 12, computerStreak: -2 });
    expect(skill).toBeLessThan(duel.skillOf(1300));
    expect(ana.last('match')?.sides[1]).toMatchObject({ computer: true, rating: duel.ratingOf(skill) });
  });

  it('drops a request that was cancelled while it was still being read, and answers only the newest one', async () => {
    const ana = open('ana');
    ana.say({ t: 'queue' });
    ana.say({ t: 'leave' });
    await settle();
    expect(hub.waiting()).toBe(0);
    // Two quick presses, then Cancel, against the computer: no match begins behind the player's back.
    ana.say({ t: 'queue', computer: true });
    ana.say({ t: 'queue', computer: true });
    ana.say({ t: 'leave' });
    await run(duel.COMPUTER_AFTER_MS + TICK_MS);
    expect([hub.live(), begun]).toEqual([0, []]);
    expect(ana.got.every((m) => m.t === 'idle')).toBe(true);
    // Cancelled and pressed again: the new request counts, once.
    ana.say({ t: 'queue' });
    ana.say({ t: 'leave' });
    ana.say({ t: 'queue', computer: true });
    await settle();
    expect([hub.live(), hub.waiting(), begun]).toEqual([1, 0, ['ana squirrels']]);
  });

  it('keeps a match that began before Cancel arrived', async () => {
    const [ana, ben] = [open('ana'), open('ben')];
    await queued(ana);
    await queued(ben);
    const heard = ana.got.length;
    ana.say({ t: 'leave' }); // sent while the match was on its way to her
    expect(ana.got.length).toBe(heard);
    expect(ana.got.at(-1)?.t).toBe('match');
    expect(hub.live()).toBe(1);
  });

  it('starts nothing for a player who was signed out or banned after the page opened, and closes the page', async () => {
    const ana = open('ana');
    await queued(ana, { computer: true });
    out.add('ana');
    ana.say({ t: 'cmd', n: 1, at: 0, c: { t: 'forfeit' } });
    expect(ana.dropped).toBe(false); // a match under way is played out: the other player is owed its result
    now = (ana.last('match')?.startsAt ?? 0) + 1000;
    ana.say({ t: 'cmd', n: 2, at: 1000, c: { t: 'forfeit' } });
    await run(duel.VERDICT_GRACE_MS + 2 * TICK_MS);
    expect([hub.live(), finished.length]).toEqual([0, 1]);
    for (const over of [{}, { computer: true }]) {
      await queued(ana, over);
      expect(ana.got.at(-1)).toEqual({ t: 'error', code: 'closed' });
    }
    expect([ana.dropped, hub.live(), hub.waiting(), begun.length]).toEqual([true, 0, 0, 1]);
  });

  it('gives the seat to the newest page of the same player', async () => {
    const first = open('ana');
    await queued(first);
    const second = open('ana');
    expect(first.dropped).toBe(true);
    expect(first.got.at(-1)).toEqual({ t: 'error', code: 'busy' });
    expect(hub.waiting()).toBe(0);
    first.close(); // the old socket closing must not take the new page's place
    await queued(second);
    expect(hub.waiting()).toBe(1);
    first.say({ t: 'leave' }); // and it can no longer speak
    expect(hub.waiting()).toBe(1);
  });
});

describe('duels: a live match', () => {
  async function versus(): Promise<{ ana: Page; ben: Page; seed: number }> {
    const [ana, ben] = [open('ana'), open('ben')];
    await queued(ana);
    await queued(ben);
    return { ana, ben, seed: ana.last('match')?.seed ?? 0 };
  }

  /** The first squirrel on a lawn once play is under way. */
  function firstOn(seed: number, field: duel.Seat): sq.Squirrel {
    const state = sq.start(seed, [sq.DEFAULT_DECK, sq.DEFAULT_DECK]);
    sq.advance(state, sq.FIRST_WAVE_MS + sq.WAVE_JITTER_MS);
    return state.squirrels.find((q) => q.field === field) as sq.Squirrel;
  }

  it('refuses a command during the count-in, junk, and a command for a match you are not in', async () => {
    const { ana, seed } = await versus();
    ana.say({ t: 'cmd', n: 1, at: 0, c: { t: 'tap', id: firstOn(seed, 0).id } });
    expect(ana.last('ack')).toEqual({ t: 'ack', n: 1, c: null });
    ana.say('not json');
    ana.say({ t: 'cmd', n: 'x', at: 1, c: {} });
    ana.say({ t: 'dance' });
    ana.say('x'.repeat(600));
    expect(ana.got.slice(-4)).toEqual(Array(4).fill({ t: 'error', code: 'bad' }));
    const stranger = open('zed');
    stranger.say({ t: 'cmd', n: 7, at: 5, c: { t: 'forfeit' } });
    expect(stranger.last('ack')).toEqual({ t: 'ack', n: 7, c: null });
  });

  it('takes a give-up during the count-in: the match is over at its first moment and the result is called at once', async () => {
    const { ana, ben } = await versus();
    const seat = ana.last('match')?.seat as duel.Seat;
    const walk = { t: 'forfeit', seat, at: duel.WALK_OFF_AT };
    ana.say({ t: 'cmd', n: 1, at: duel.WALK_OFF_AT, c: { t: 'forfeit' } });
    await settle();
    expect(ana.last('ack')).toEqual({ t: 'ack', n: 1, c: walk });
    expect(ben.last('cmd')).toEqual({ t: 'cmd', c: walk });
    // No tick has run and the clock has not moved: nobody waits out the count-in for a match that is over.
    const outcome = { winner: duel.other(seat), reason: 'forfeit', at: duel.WALK_OFF_AT };
    expect([ana.last('over')?.outcome, ben.last('over')?.outcome]).toEqual([outcome, outcome]);
    expect(hub.live()).toBe(0);
    // Rated like any other loss, too short to be a play, and kept as begun no later than it ended.
    expect(finished).toHaveLength(1);
    expect(finished[0]).toMatchObject({ winnerSeat: duel.other(seat), reason: 'forfeit', lengthMs: duel.WALK_OFF_AT });
    expect(finished[0]?.startedAt.getTime()).toBeLessThanOrEqual(finished[0]?.finishedAt.getTime() ?? 0);
    expect([standings.get('ana')?.lost, standings.get('ben')?.won]).toEqual([1, 1]);
    expect(plays).toEqual([]);
    // The match is gone: a second give-up is for no match, and both can look for the next one.
    ana.say({ t: 'cmd', n: 2, at: duel.WALK_OFF_AT, c: { t: 'forfeit' } });
    expect(ana.last('ack')).toEqual({ t: 'ack', n: 2, c: null });
    await queued(ana);
    expect(ana.got.at(-1)?.t).toBe('queued');
  });

  it('files a tap at the time the page says, tells the other player, and never lets one seat tap the other’s lawn', async () => {
    const { ana, ben, seed } = await versus();
    const q = firstOn(seed, 0);
    await run(duel.COUNT_IN_MS + q.bornAt + 300);
    ana.say({ t: 'cmd', n: 1, at: q.bornAt + 120, c: { t: 'tap', id: q.id } });
    const filed = { t: 'tap', seat: 0, at: q.bornAt + 120, id: q.id };
    expect(ana.last('ack')).toEqual({ t: 'ack', n: 1, c: filed });
    expect(ben.last('cmd')).toEqual({ t: 'cmd', c: filed });
    // Ben cannot tap Ana's squirrels, and Ana cannot tap one twice.
    ben.say({ t: 'cmd', n: 1, at: q.bornAt + 200, c: { t: 'tap', id: q.id } });
    ana.say({ t: 'cmd', n: 2, at: q.bornAt + 250, c: { t: 'tap', id: q.id } });
    expect(ben.last('ack')?.c).toBeNull();
    expect(ana.last('ack')).toEqual({ t: 'ack', n: 2, c: null });
  });

  it('holds a claimed time inside the lag window, and a seat’s commands in order', async () => {
    const { ana, seed } = await versus();
    const q = firstOn(seed, 0);
    await run(duel.COUNT_IN_MS + q.bornAt + 900);
    const at = now - (ana.last('match')?.startsAt ?? 0);
    // Claims it tapped the moment the squirrel showed; the server will only go back so far.
    ana.say({ t: 'cmd', n: 1, at: q.bornAt, c: { t: 'tap', id: q.id } });
    expect(ana.last('ack')?.c).toMatchObject({ at: at - duel.MAX_LAG_MS });
    ana.say({ t: 'cmd', n: 2, at: at + 60_000, c: { t: 'play', card: 'chonk', pad: null } });
    expect(ana.last('ack')).toEqual({ t: 'ack', n: 2, c: null }); // no acorns for it, and no jumping ahead either
  });

  it('counts a tap that was made in time but arrived after the squirrel bit', async () => {
    const { ana, seed } = await versus();
    const q = firstOn(seed, 0);
    // The server's clock passes the bite before the tap arrives.
    await run(duel.COUNT_IN_MS + q.hitAt + 200);
    ana.say({ t: 'cmd', n: 1, at: q.hitAt - 50, c: { t: 'tap', id: q.id } });
    expect(ana.last('ack')?.c).toEqual({ t: 'tap', seat: 0, at: q.hitAt - 50, id: q.id });
  });

  it('drops a page that floods it', async () => {
    const { ana } = await versus();
    now += 1000; // a fresh second
    for (let i = 0; i < 60; i += 1) ana.say({ t: 'ping', c: i });
    expect(ana.dropped).toBe(true);
    expect(ana.got.at(-1)).toEqual({ t: 'error', code: 'slow' });
    expect(ana.got.filter((m) => m.t === 'pong')).toHaveLength(40);
  });

  it('answers a ping with the server’s clock', async () => {
    const ana = open('ana');
    ana.say({ t: 'ping', c: 123 });
    expect(ana.got.at(-1)).toEqual({ t: 'pong', c: 123, s: now });
  });

  it('puts a player who comes back into the match, with everything so far', async () => {
    const { ana, ben, seed } = await versus();
    const q = firstOn(seed, 1);
    await run(duel.COUNT_IN_MS + q.bornAt + 200);
    ben.say({ t: 'cmd', n: 1, at: q.bornAt + 150, c: { t: 'tap', id: q.id } });
    ana.close();
    await run(AWAY_MS - 2 * TICK_MS);
    const back = open('ana');
    const match = back.last('match');
    expect(match).toMatchObject({ seat: 0, seed, log: [{ t: 'tap', seat: 1, at: q.bornAt + 150, id: q.id }] });
    expect(hub.live()).toBe(1);
    await run(3 * TICK_MS);
    expect(hub.live()).toBe(1);
    back.say({ t: 'queue' }); // asking again while in a match just shows the match
    expect(back.got.at(-1)?.t).toBe('match');
  });

  it('a player who stays away gives the match up', async () => {
    const { ana, ben } = await versus();
    await run(duel.COUNT_IN_MS + 2000);
    ana.close();
    await run(AWAY_MS + duel.VERDICT_GRACE_MS + 2 * TICK_MS);
    expect(ben.last('over')?.outcome).toMatchObject({ winner: 1, reason: 'forfeit' });
    expect(hub.live()).toBe(0);
    // Too short to be a play, but it is a result.
    expect(finished).toHaveLength(1);
    expect(finished[0]?.lengthMs).toBeLessThan(COUNTS_AFTER_MS);
    expect(plays).toEqual([]);
  });

  it('tells a player who is back too late what became of the match, once, before the lobby', async () => {
    const { ana, ben } = await versus();
    await run(duel.COUNT_IN_MS + 2000);
    ana.close();
    await run(AWAY_MS + duel.VERDICT_GRACE_MS + 2 * TICK_MS);
    const over = ben.last('over');
    // Ben was there and heard it as a result; nothing is kept for him.
    expect(ben.last('missed')).toBeUndefined();
    const back = open('ana');
    expect(back.got.map((m) => m.t)).toEqual(['missed', 'idle']);
    // The seat she had, the result the other player was given, and her own rating before and after.
    expect(back.last('missed')).toMatchObject({ seat: 0, away: true, outcome: over?.outcome });
    expect(back.last('missed')?.outcome).toMatchObject({ winner: 1, reason: 'forfeit' });
    const rating = back.last('missed')?.rating;
    expect(rating?.before).toBe(duel.NEW_STANDING.rating);
    expect(rating?.after).toBeLessThan(duel.NEW_STANDING.rating);
    expect(rating?.after).toBe(standings.get('ana')?.rating);
    // Said once: the page after that one gets the lobby and nothing else.
    back.close();
    expect(open('ana').got.map((m) => m.t)).toEqual(['idle']);
    // And a player who was there for the result has nothing waiting for them either.
    ben.close();
    expect(open('ben').got.map((m) => m.t)).toEqual(['idle']);
  });

  it('a page that opens while the result is being stored hears it then, and no second time', async () => {
    const { ana } = await versus();
    await run(duel.COUNT_IN_MS + 2000);
    ana.close();
    // Up to the tick that calls the result, without letting the store answer.
    for (let t = 0; t < AWAY_MS + duel.VERDICT_GRACE_MS + 2 * TICK_MS; t += TICK_MS) {
      now += TICK_MS;
      hub.tick();
    }
    expect(hub.live()).toBe(0);
    const back = open('ana');
    expect(back.got.map((m) => m.t)).toEqual(['idle']);
    await settle();
    expect(back.got.map((m) => m.t)).toEqual(['idle', 'missed']);
    expect(back.last('missed')).toMatchObject({ seat: 0, away: true, outcome: { winner: 1, reason: 'forfeit' } });
    back.close();
    expect(open('ana').got.map((m) => m.t)).toEqual(['idle']);
  });

  it('takes a page that went quiet in a match as gone since its last word, and lets its socket go', async () => {
    const { ana, ben } = await versus();
    await run(duel.COUNT_IN_MS + 2000);
    // Ana's phone is put away: nothing more is heard from it and nothing hangs up. The socket's own watch
    // notices after `SILENT_MS`, and says when she last spoke.
    const lastWord = now;
    await run(duel.SILENT_MS);
    ana.quiet(lastWord);
    expect(ana.dropped).toBe(true);
    // Whatever that socket still says is nobody's.
    ana.say({ t: 'ping', c: 9 });
    expect(ana.last('pong')).toBeUndefined();
    // The ten seconds run from her last word, so half of them are spent: counted from the notice instead,
    // this match would still be on.
    await run(AWAY_MS - duel.SILENT_MS + duel.VERDICT_GRACE_MS + 2 * TICK_MS);
    expect(hub.live()).toBe(0);
    expect(ben.last('over')?.outcome).toMatchObject({ winner: 1, reason: 'forfeit' });
    expect(finished[0]?.lengthMs).toBe(2000 + AWAY_MS);
    expect(open('ana').last('missed')).toMatchObject({ seat: 0, away: true, outcome: { winner: 1, reason: 'forfeit' } });
  });

  it('puts a page that was only slow back in its seat', async () => {
    const { ana, ben, seed } = await versus();
    await run(duel.COUNT_IN_MS + 2000);
    const lastWord = now;
    await run(duel.SILENT_MS);
    ana.quiet(lastWord);
    // Eight seconds after her last word she is on a new socket: the match, whole, and her seat.
    await run(3000);
    const back = open('ana');
    expect(back.last('match')).toMatchObject({ seat: 0, seed });
    // Well past the ten seconds, the match is still on and nobody has been told otherwise.
    await run(4000);
    expect(hub.live()).toBe(1);
    expect(ben.last('over')).toBeUndefined();
    expect(back.last('over')).toBeUndefined();
  });

  it('never counts a quiet from the future: a watch whose clock ran ahead gives no time the seat does not have', async () => {
    const { ana, ben } = await versus();
    await run(duel.COUNT_IN_MS + 1000);
    ana.quiet(now + 60_000);
    await run(AWAY_MS + duel.VERDICT_GRACE_MS + 2 * TICK_MS);
    expect(ben.last('over')?.outcome).toMatchObject({ winner: 1, reason: 'forfeit' });
    expect(finished[0]?.lengthMs).toBe(1000 + AWAY_MS);
  });

  it('lets a page in the lobby or the queue sleep: only a match is lost by silence', async () => {
    const cara = open('cara');
    cara.quiet(now - 60_000);
    expect(cara.dropped).toBe(false);
    await queued(cara);
    expect(hub.waiting()).toBe(1);
    cara.quiet(now - 60_000);
    expect([cara.dropped, hub.waiting()]).toEqual([false, 1]);
    // Still there, and still heard: the computer takes the other seat when it is asked for.
    cara.say({ t: 'leave' });
    await queued(cara, { computer: true });
    expect(cara.last('match')).toMatchObject({ seat: 0 });
  });

  it('gives no match to a page that went quiet in the queue, and seats it when it speaks again', async () => {
    // Cara asks for a student and puts her phone away. Nobody hangs up, so she is still in the queue.
    const cara = open('cara');
    await queued(cara);
    cara.asleep = true;
    // Long past the moment the computer would have stepped in, she has been given no match to lose unseen.
    await run(duel.COMPUTER_AFTER_MS + 30_000);
    expect([cara.last('match'), hub.live(), hub.waiting()]).toEqual([undefined, 0, 1]);
    // Nor is a student who asks meanwhile sat down against an empty chair: he gets the computer in his turn.
    const dev = open('dev');
    await queued(dev);
    await run(duel.COMPUTER_AFTER_MS + TICK_MS);
    expect(dev.last('match')?.sides[1]).toMatchObject({ computer: true });
    expect([cara.last('match'), hub.waiting()]).toEqual([undefined, 1]);
    // Back, she is heard again and seated at once: she has waited her turn many times over.
    cara.asleep = false;
    await run(TICK_MS);
    expect(cara.last('match')).toMatchObject({ seat: 0 });
    expect(cara.last('match')?.sides[1]).toMatchObject({ computer: true });
    expect([cara.dropped, hub.waiting()]).toEqual([false, 0]);
  });

  it('never counts a seat empty from before its match was made', async () => {
    // Ana asks for a student and says nothing more. Four seconds on, short of the silence that would keep her
    // out of a match, Ben asks too and they are seated.
    const ana = open('ana');
    await queued(ana);
    const lastWord = now;
    await run(4000);
    const ben = open('ben');
    await queued(ben);
    const made = now;
    expect(ana.last('match')).toMatchObject({ seat: 0 });
    // A second later her silence is noticed. Her seat is empty from the moment the match was made, not from a
    // word said before there was one: she has the same ten seconds as a player who hung up right then.
    await run(duel.SILENT_MS - 4000);
    ana.quiet(lastWord);
    expect(ana.dropped).toBe(true);
    await run(made + AWAY_MS - now - 2 * TICK_MS);
    expect([hub.live(), ben.last('over')]).toEqual([1, undefined]);
    await run(2 * TICK_MS + duel.VERDICT_GRACE_MS + 2 * TICK_MS);
    expect(ben.last('over')?.outcome).toMatchObject({ winner: 1, reason: 'forfeit' });
    expect(finished[0]?.lengthMs).toBe(AWAY_MS - duel.COUNT_IN_MS);
    expect(open('ana').last('missed')).toMatchObject({ seat: 0, away: true });
  });

  it('says whose time away it was: not the player who gave up by the key, and not the one who won by it', async () => {
    // Ana gives the match up herself and her page is gone before the result is called.
    const { ana, ben } = await versus();
    await run(duel.COUNT_IN_MS + 2000);
    ana.say({ t: 'cmd', n: 1, at: 2000, c: { t: 'forfeit' } });
    expect(ana.last('ack')?.c).toMatchObject({ t: 'forfeit', seat: 0 });
    ana.close();
    await run(duel.VERDICT_GRACE_MS + 2 * TICK_MS);
    expect(ben.last('over')?.outcome).toMatchObject({ winner: 1, reason: 'forfeit' });
    expect(open('ana').last('missed')).toMatchObject({ seat: 0, away: false, outcome: { winner: 1, reason: 'forfeit' } });

    // Both pages go. Ben's ten seconds run out first, so Cara wins it without having been there.
    fresh();
    const [cara, dev] = [open('cara'), open('dev')];
    await queued(cara);
    await queued(dev);
    await run(duel.COUNT_IN_MS + 2000);
    dev.close();
    await run(3000);
    cara.close();
    await run(AWAY_MS + duel.VERDICT_GRACE_MS + 2 * TICK_MS);
    expect(hub.live()).toBe(0);
    expect(open('cara').last('missed')).toMatchObject({ seat: 0, away: false, outcome: { winner: 0, reason: 'forfeit' } });
    expect(open('dev').last('missed')).toMatchObject({ seat: 1, away: true, outcome: { winner: 0, reason: 'forfeit' } });
  });

  it('keeps a result nobody came back for only so long, and only so many', async () => {
    const { ana } = await versus();
    await run(duel.COUNT_IN_MS + 2000);
    ana.close();
    await run(AWAY_MS + duel.VERDICT_GRACE_MS + 2 * TICK_MS);
    now += MISSED_KEPT_MS - 2 * TICK_MS;
    hub.tick();
    expect(hub.missed()).toBe(1);
    now += 2 * TICK_MS;
    hub.tick();
    expect(hub.missed()).toBe(0);
    expect(open('ana').got.map((m) => m.t)).toEqual(['idle']);
    expect(MAX_MISSED).toBeGreaterThanOrEqual(MAX_LIVE);
  });

  it('a result that could not be stored is still told, with no rating', async () => {
    const { ana } = await versus();
    await run(duel.COUNT_IN_MS + 2000);
    failStore = true;
    ana.close();
    await run(AWAY_MS + duel.VERDICT_GRACE_MS + 2 * TICK_MS);
    expect(open('ana').last('missed')).toMatchObject({ seat: 0, away: true, outcome: { winner: 1, reason: 'forfeit' }, rating: null });
  });
});

/** Seat 1 defends its lawn as well as the computer can, and never sends anything, until the match is over. */
async function defend(page: Page, seed: number): Promise<number> {
  const mirror = sq.start(seed, [sq.DEFAULT_DECK, sq.DEFAULT_DECK]);
  let n = 0;
  await run(duel.COUNT_IN_MS);
  for (let t = 0; !page.last('over') && t < sq.CAP_MS; t += TICK_MS) {
    for (const cmd of sq.bot(mirror, 1, 0.9, t, t + TICK_MS)) {
      if (cmd.t !== 'tap') continue;
      sq.apply(mirror, cmd);
      page.say({ t: 'cmd', n: (n += 1), at: cmd.at, c: cmd });
    }
    sq.advance(mirror, t + TICK_MS);
    await run(TICK_MS);
  }
  return n;
}

describe('duels: the result', () => {
  it('between two students: rated on what happened, with the computer nowhere in it', async () => {
    const [ana, ben] = [open('ana'), open('ben')];
    await queued(ana);
    await queued(ben);
    const seed = ana.last('match')?.seed ?? 0;
    // Ben plays; Ana's lawn is left alone until her tray is empty.
    const n = await defend(ben, seed);
    const over = ben.last('over');
    expect(over?.outcome).toMatchObject({ winner: 1, reason: 'empty' });
    expect(over?.rating).toEqual({ before: 1000, after: 1016 });
    expect(ana.last('over')?.rating).toEqual({ before: 1000, after: 984 });

    expect(finished).toHaveLength(1);
    const stored = finished[0] as DuelFinished;
    expect(stored).toMatchObject({ tenantId: 'ten_a', game: 'squirrels', seats: ['ana', 'ben'], computerSkill: null, seed, winnerSeat: 1, reason: 'empty', lengthMs: over?.outcome.at });
    // Every command in the log is one Ben sent: nothing was added for either seat.
    const log = stored.log as sq.Cmd[];
    expect(log.length).toBeGreaterThan(10);
    expect(log.length).toBeLessThanOrEqual(n);
    expect(log.every((c) => c.seat === 1 && c.t === 'tap')).toBe(true);
    // And the stored log says the same thing the players were told.
    expect(duel.replay(sq.RULES, seed, [sq.DEFAULT_DECK, sq.DEFAULT_DECK], log, sq.CAP_MS).outcome).toEqual(over?.outcome);
    expect(standings.get('ben')).toMatchObject({ played: 1, won: 1, lost: 0, streak: 1, computerStreak: 0 });
    expect(standings.get('ana')).toMatchObject({ played: 1, won: 0, lost: 1, streak: 0, computerStreak: 0 });
    expect(plays.map((p) => [p.userId, p.gameId]).sort()).toEqual([['ana', 'squirrels'], ['ben', 'squirrels']]);
    expect(new Set(plays.map((p) => p.key)).size).toBe(2);
    expect(hub.live()).toBe(0);
    // Both are free to queue again.
    await queued(ana);
    expect(hub.waiting()).toBe(1);
  });

  it('against the computer: it plays, the result counts half, and the run against it is kept', async () => {
    const ana = open('ana');
    await queued(ana, { computer: true });
    const match = ana.last('match');
    await run(duel.COUNT_IN_MS + sq.REGULATION_MS);
    const over = ana.last('over');
    // She never touched the screen.
    expect(over?.outcome).toMatchObject({ winner: 1, reason: 'empty' });
    const theirs = duel.ratingOf(duel.FIRST_MATCH_SKILL);
    expect(over?.rating).toEqual({ before: 1000, after: duel.rated(1000, theirs, 0, duel.K_COMPUTER) });
    const stored = finished[0] as DuelFinished;
    expect(stored).toMatchObject({ seats: ['ana', null], computerSkill: duel.FIRST_MATCH_SKILL });
    expect(stored.standings).toEqual([{ userId: 'ana', ...standings.get('ana') }]);
    expect(standings.get('ana')).toMatchObject({ played: 1, lost: 1, computerStreak: -1 });
    // The computer's commands reached her page as they were made, and they are the stored log.
    const seen = ana.got.filter((m) => m.t === 'cmd').map((m) => (m as { c: sq.Cmd }).c);
    expect(seen.length).toBeGreaterThan(10);
    expect(seen.every((c) => c.seat === 1)).toBe(true);
    expect(stored.log).toEqual(seen);
    expect(match?.loadouts).toEqual([sq.DEFAULT_DECK, sq.computerDeck(match?.seed ?? 0, 0)]);
    expect(duel.replay(sq.RULES, match?.seed ?? 0, [sq.DEFAULT_DECK, sq.computerDeck(match?.seed ?? 0, 0)], seen, sq.CAP_MS).outcome).toEqual(over?.outcome);
    expect(plays.map((p) => p.userId)).toEqual(['ana']);
  });

  it('plays a late tick in the steps it missed, so a stall changes nothing', async () => {
    const ana = open('ana');
    await queued(ana, { computer: true });
    const seed = ana.last('match')?.seed ?? 0;
    // One tick, a minute and a half late.
    now += duel.COUNT_IN_MS + sq.REGULATION_MS;
    hub.tick();
    await settle();
    const steady = sq.start(seed, [sq.DEFAULT_DECK, sq.computerDeck(seed, 0)]);
    const log: sq.Cmd[] = [];
    for (let t = 0; !steady.outcome; t += TICK_MS) {
      for (const c of sq.bot(steady, 1, duel.FIRST_MATCH_SKILL, t, t + TICK_MS)) if (sq.apply(steady, c)) log.push(c);
      sq.advance(steady, t + TICK_MS);
    }
    expect(ana.last('over')?.outcome).toEqual(steady.outcome);
    expect(finished[0]?.log).toEqual(log);
  });

  it('still ends the match when the result cannot be stored, and counts nothing', async () => {
    failStore = true;
    const ana = open('ana');
    await queued(ana, { computer: true });
    await run(duel.COUNT_IN_MS + sq.REGULATION_MS);
    expect(ana.last('over')).toMatchObject({ outcome: { winner: 1 }, rating: null });
    expect(plays).toEqual([]);
    expect(hub.live()).toBe(0);
  });
});

describe('duels: ranked and casual', () => {
  it('each meets their own kind first, and the other kind once both have waited', async () => {
    const [ana, ben, cat] = [open('ana'), open('ben'), open('cat')];
    await queued(ana);
    await queued(ben, { casual: true });
    expect(hub.live()).toBe(0);
    await queued(cat, { casual: true });
    expect(ben.last('match')?.sides.map((s) => [s.card?.handle, s.casual])).toEqual([['ben', true], ['cat', true]]);
    expect(ana.last('match')).toBeUndefined();
    const dan = open('dan');
    await queued(dan, { casual: true });
    await run(duel.MIX_AFTER_MS - TICK_MS);
    expect(ana.last('match')).toBeUndefined();
    await run(TICK_MS);
    expect(ana.last('match')?.sides.map((s) => [s.card?.handle, s.casual])).toEqual([['ana', false], ['dan', true]]);
  });

  it('a casual player’s rating stays, whoever they met; the ranked one’s moves', async () => {
    const [ana, ben] = [open('ana'), open('ben')];
    await queued(ana, { casual: true });
    await queued(ben);
    await run(duel.MIX_AFTER_MS);
    await defend(ben, ana.last('match')?.seed ?? 0);
    expect(ana.last('over')?.rating).toEqual({ before: 1000, after: 1000 });
    expect(ben.last('over')?.rating).toEqual({ before: 1000, after: 1016 });
    expect(standings.get('ana')).toMatchObject({ rating: 1000, played: 1, lost: 1 });
  });
});

/** A page gives its match up a second in, and the result comes. */
const forfeit = async (page: Page): Promise<void> => {
  const match = page.last('match');
  await run(Math.max(0, (match?.startsAt ?? 0) - now) + 1000);
  page.say({ t: 'cmd', n: 1, at: 1000, c: { t: 'forfeit' } });
  await run(duel.VERDICT_GRACE_MS + 2 * TICK_MS);
};

describe('duels: going again', () => {
  /** A whole match that Ben wins, with Ana's lawn left alone. */
  const benWins = async (ana: Page, ben: Page): Promise<void> => {
    const before = ben.got.filter((m) => m.t === 'over').length;
    const match = ben.last('match');
    const seat = match?.seat ?? 0;
    const mirror = sq.start(match?.seed ?? 0, match?.loadouts ?? [sq.DEFAULT_DECK, sq.DEFAULT_DECK]);
    await run(duel.COUNT_IN_MS);
    for (let t = 0, n = 0; ben.got.filter((m) => m.t === 'over').length === before && t < sq.CAP_MS; t += TICK_MS) {
      for (const cmd of sq.bot(mirror, seat, 0.9, t, t + TICK_MS)) if (cmd.t === 'tap' && sq.apply(mirror, cmd)) ben.say({ t: 'cmd', n: (n += 1), at: cmd.at, c: cmd });
      sq.advance(mirror, t + TICK_MS);
      await run(TICK_MS);
    }
    expect(ana.last('over')?.outcome.winner).toBe(seat);
  };

  it('starts when both ask, keeps the count of the set, and ends at two', async () => {
    const [ana, ben] = [open('ana'), open('ben')];
    await queued(ana);
    await queued(ben);
    expect(ana.last('match')?.wins).toEqual([0, 0]);
    await benWins(ana, ben);
    expect(ana.last('over')).toMatchObject({ wins: [0, 1], rematchUntil: now + duel.REMATCH_MS });
    const first = ana.last('match')?.id;
    ana.say({ t: 'rematch' });
    await settle();
    expect(ben.got.at(-1)).toEqual({ t: 'rematch', is: 'asked' });
    expect(hub.live()).toBe(0);
    ana.say({ t: 'rematch' }); // asking twice is asking once
    await settle();
    expect(hub.live()).toBe(0);
    ben.say({ t: 'rematch' });
    await settle();
    expect(ana.last('match')).toMatchObject({ wins: [0, 1] });
    expect(ana.last('match')?.id).not.toBe(first);
    // The second is played from the ratings the first one left.
    expect(ana.last('match')?.sides.map((s) => s.rating)).toEqual([984, 1016]);
    await benWins(ana, ben);
    expect(ben.last('over')).toMatchObject({ wins: [0, 2], rematchUntil: null });
    ana.say({ t: 'rematch' });
    await settle();
    expect(ana.got.at(-1)).toEqual({ t: 'rematch', is: 'gone' });
    expect(hub.live()).toBe(0);
  });

  it('over the end of a month starts from the new season, as the lobby would', async () => {
    now = Date.parse('2027-01-31T12:00:00Z');
    for (const id of ['ana', 'ben']) standings.set(id, { ...duel.NEW_STANDING, rating: 1200, played: 9, season: '2027-01', peak: 1200 });
    const [ana, ben] = [open('ana'), open('ben')];
    await queued(ana);
    await queued(ben);
    await benWins(ana, ben);
    expect(ben.last('over')?.rating?.before).toBe(1200);
    // February begins before either has asked. No step of the hub in between, which would end the wait.
    now = Date.parse('2027-02-01T00:00:00Z');
    ana.say({ t: 'rematch' });
    await settle();
    ben.say({ t: 'rematch' });
    await settle();
    const fresh = [standings.get('ana'), standings.get('ben')].map((s) => duel.inSeason(s ?? duel.NEW_STANDING, '2027-02').rating);
    expect([...(ana.last('match')?.sides ?? [])].map((s) => s.rating).sort()).toEqual([...fresh].sort());
    expect(Math.max(...fresh)).toBeLessThan(1150);
  });

  it('is off when one of them leaves, plays somebody else, closes the page or lets the time run out, and the other is told', async () => {
    for (const how of ['leave', 'queue', 'close', 'time', 'banned', 'blocked'] as const) {
      fresh();
      const [ana, ben] = [open('ana'), open('ben')];
      await queued(ana);
      await queued(ben);
      await benWins(ana, ben);
      ben.say({ t: 'rematch' });
      if (how === 'leave') ana.say({ t: 'leave' });
      if (how === 'queue') ana.say({ t: 'queue' });
      if (how === 'close') ana.close();
      if (how === 'time') await run(duel.REMATCH_MS);
      if (how === 'banned') out.add('ana');
      if (how === 'blocked') blocks.set('ben', new Set(['ana']));
      if (how === 'banned' || how === 'blocked') ana.say({ t: 'rematch' });
      await settle();
      expect(ben.got.at(-1), how).toEqual({ t: 'rematch', is: 'gone' });
      ben.say({ t: 'rematch' });
      await settle();
      expect(hub.live(), how).toBe(0);
    }
  });

  it('the computer always goes again; nobody does after giving a match up', async () => {
    const ana = open('ana');
    await queued(ana, { computer: true });
    await run(duel.COUNT_IN_MS + sq.REGULATION_MS);
    expect(ana.last('over')).toMatchObject({ wins: [0, 1], rematchUntil: expect.any(Number) });
    ana.say({ t: 'rematch' });
    await settle();
    expect(ana.last('match')).toMatchObject({ wins: [0, 1], sides: [{ computer: false }, { computer: true }] });
    await forfeit(ana);
    expect(ana.last('over')).toMatchObject({ outcome: { reason: 'forfeit' }, rematchUntil: null });
  });
});

describe('duels: the day and the month', () => {
  it('a match has the day’s twist, unless it is somebody’s first', async () => {
    const regular = { ...duel.NEW_STANDING, played: 9 };
    for (const id of ['ana', 'ben', 'cat']) standings.set(id, regular);
    const day = Math.floor(Date.parse('2027-02-01') / 86_400_000);
    const [ana, ben, cat, dan] = [open('ana'), open('ben'), open('cat'), open('dan')];
    await queued(ana);
    await queued(ben);
    expect(sq.twistOf(ana.last('match')?.seed ?? 0)).toBe(sq.twistOn(day));
    expect((await hub.home('squirrels', 'ten_a', 'ana')).today).toBe(sq.twistOn(day));
    await queued(cat);
    await queued(dan);
    expect(sq.twistOf(cat.last('match')?.seed ?? 0)).toBeNull();
    expect((await hub.home('squirrels', 'ten_a', 'dan')).today).toBeNull();
  });

  it('a card not unlocked yet stays home: the starter deck is brought in its place', async () => {
    const goose = ['sprinter', 'chonk', 'hoodie', 'gang', 'beagle', 'goose'];
    standings.set('ben', { ...duel.NEW_STANDING, played: sq.UNLOCK.goose! });
    const [ana, ben] = [open('ana'), open('ben')];
    await queued(ana, { loadout: goose });
    await queued(ben, { loadout: goose });
    expect(ana.last('match')?.loadouts).toEqual([sq.DEFAULT_DECK, goose]);
  });

  it('a new month takes half of what a rating has over the start, and remembers the lobby of the last', async () => {
    standings.set('ana', { ...duel.NEW_STANDING, rating: 1300, played: 40, season: '2027-01', peak: 1420 });
    const home = await hub.home('squirrels', 'ten_a', 'ana');
    expect(home).toMatchObject({ rating: 1150, tier: 'sophomore', lastTier: 'senior' });
    expect(home.seasonEnds.slice(0, 10)).toBe('2027-03-01');
    const ana = open('ana');
    await queued(ana, { computer: true });
    expect(ana.last('match')?.sides[0].rating).toBe(1150);
  });

  it('reaching a lobby for the first time looks at the badges', async () => {
    standings.set('ana', { ...duel.NEW_STANDING, rating: 1240, played: 40, season: '2027-02', peak: 1240 });
    standings.set('ben', { ...duel.NEW_STANDING, rating: 1240, played: 40, season: '2027-02', peak: 1240 });
    const [ana, ben] = [open('ana'), open('ben')];
    await queued(ana);
    await queued(ben);
    await forfeit(ana);
    await settle();
    expect(checked).toEqual(['ben']);
  });
});

describe('duels: what a match leaves for others to beat', () => {
  const at = (ms: number): Date => new Date(now + ms);
  const theirs = (id: string, userId: string, score: number, when = at(0)): (typeof tries)[number] => ({ userId, at: when, moment: { id, type: 'beat', facts: { score } } });

  it('a win leaves the fries that were left, replaces the player’s last one, and decides both players’ tries', async () => {
    const [ana, ben] = [open('ana'), open('ben')];
    tries = [theirs('easy', 'ben', 1), theirs('full', 'ben', sq.FRIES), theirs('hers', 'ana', 1), theirs('during', 'ben', 1, at(60_000))];
    await queued(ana);
    await queued(ben);
    await defend(ben, ana.last('match')?.seed ?? 0);
    await settle();
    const stored = finished[0] as DuelFinished;
    const fries = duel.replay(sq.RULES, stored.seed, [sq.DEFAULT_DECK, sq.DEFAULT_DECK], stored.log as sq.Cmd[], sq.CAP_MS).sides[1].fries;
    expect(fries).toBeGreaterThan(1);
    // Only the winner leaves one, and nothing in it says who lost.
    expect(left).toEqual([{ tenantId: 'ten_a', game: 'squirrels', type: 'beat', ownerUserId: 'ben', about: ben.last('match')?.id, facts: { score: fries }, play: { computer: false }, expiresAt: at(7 * 86_400_000) }]);
    expect(replaced).toMatchObject([{ ownerUserId: 'ben', keepAbout: ben.last('match')?.id }]);
    // Ana lost, so hers is missed. The try taken while the match was already on is for the next one.
    expect(decided.sort()).toEqual([['easy', 'ben', 'beat'], ['full', 'ben', fries === sq.FRIES ? 'level' : 'missed'], ['hers', 'ana', 'missed']]);
  });

  it('a win handed over by the other side leaving is nothing to beat and decides nothing; leaving is a loss', async () => {
    tries = [theirs('one', 'ana', 1), theirs('two', 'ben', 1)];
    const [ana, ben] = [open('ana'), open('ben')];
    await queued(ana);
    await queued(ben);
    await run(duel.COUNT_IN_MS + 2000);
    ana.close();
    await run(AWAY_MS + duel.VERDICT_GRACE_MS + 2 * TICK_MS);
    expect(ben.last('over')?.outcome).toMatchObject({ winner: 1, reason: 'forfeit' });
    await settle();
    expect(left).toEqual([]);
    expect(decided).toEqual([['one', 'ana', 'missed']]);
  });

  it('a match that could not be stored leaves nothing and decides nothing', async () => {
    failStore = true;
    tries = [theirs('one', 'ana', 1)];
    const ana = open('ana');
    await queued(ana, { computer: true });
    await run(duel.COUNT_IN_MS + sq.REGULATION_MS);
    await settle();
    expect(ana.last('over')?.outcome.winner).toBe(1);
    expect([left, decided]).toEqual([[], []]);
  });
});
