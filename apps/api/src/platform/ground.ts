// apps/api — Common Ground (docs/GROUND.md): two players, one camp, and a promise made before either
// knows whether it can be kept.
//
//   GET  /api/v1/ground          where the player is, as much of it as they may see
//   POST /api/v1/ground/find     look for somebody to camp with
//   POST /api/v1/ground/rest     stop looking, or put away how the last camp ended
//   POST /api/v1/ground/gather   the evening begins, in one of the places there are: the clearing, and the clock it is held to
//   POST /api/v1/ground/deal     a swap with a trader at the fire, or something to eat for a dog
//   POST /api/v1/ground/haul     back from it: the headings walked
//   POST /api/v1/ground/answer   okay, no or nothing. The options are drawn here and nowhere earlier
//   POST /api/v1/ground/choose   one of the two
//   POST /api/v1/ground/ask      what to ask for tomorrow. The last thing in a turn
//   POST /api/v1/ground/on       leave a partner who has been away a day
//
// The server holds the camp. A page sends where it walked, a word, a 0 or a 1 and a number, and is sent
// `ground.View`: never what its player could do before they have answered, and never what the other one
// has, could do or did until the morning says so. Every act runs in the camp's own row lock on the newest
// state (`repo.ground.act`), so two taps, two tabs or two players at once are one after the other.
//
// The page asks again every couple of seconds while it waits for somebody: a turn takes a minute and a
// partner may be hours, so nothing here holds a socket open.
import { randomInt } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { ground as rules, type domain } from '@quad/core';
import { campusOffers } from '@quad/config';
import { pairGameEnabled } from '@quad/config/games';
import type { GroundCampRow, GroundChange, GroundSeats } from '@quad/db';
import type { Platform } from './platform.js';
import { body, fail, noStore, requireAccount } from './http.js';
import { beatOutcome, endMoments, factsOf, offerMoment } from './moments.js';
import { recordPlay } from './play.js';

export const groundOpen = (tenantId: string): boolean => pairGameEnabled(rules.GROUND) && campusOffers(tenantId, rules.GROUND);

/** Days of a story that are sent: a longer run shows its last ones. */
const STORY_DAYS = 120;
const DAY_MS = 86_400_000;

/** The server's own dice. Nothing a page is sent says how they will fall. */
const dice: rules.Roll = (n) => randomInt(n);

/** Nights a player's run stands at now, whether they are in a camp or between two. */
export async function daysOf(platform: Platform, userId: string): Promise<number> {
  const life = await platform.repo.ground.life(userId);
  if (life?.status === 'camp' && life.campId) {
    const camp = await platform.repo.ground.camp(life.campId);
    const seat = camp ? camp.seats.indexOf(userId) : -1;
    return camp && seat >= 0 ? rules.lasted(camp.state.seats[seat as rules.SeatNo]) : 0;
  }
  return life?.pack ? rules.lasted(life.pack) : 0;
}

/** A night that fell, for what follows it once it is stored. */
interface Fell {
  readonly campId: string;
  readonly tenantId: string;
  readonly seats: GroundSeats;
  readonly night: rules.Night;
}
interface Acted {
  readonly why: rules.Refusal | 'day' | null;
  readonly fell: Fell | null;
}

/**
 * Carry a camp on as far as it goes by itself: the computer takes its turn in any seat nobody is in, and
 * when both turns are done the night falls. Nobody in either seat: the camp is over.
 */
export function carryOn(row: Pick<GroundCampRow, 'id' | 'tenantId'>, camp: rules.Camp, seats: GroundSeats, roll: rules.Roll, now: number): { readonly change: GroundChange; readonly fell: Fell | null } {
  const computers = (at: rules.Camp): rules.Camp => rules.SEATS.reduce((c, i) => (seats[i] === null ? rules.computerTurn(c, i, roll, now) : c), at);
  if (seats[0] === null && seats[1] === null) return { change: { state: camp, seats, over: true }, fell: null };
  const ready = computers(camp);
  if (!rules.nightReady(ready)) return { change: { state: ready, seats }, fell: null };
  const night = rules.nightfall(ready, roll, now);
  const fell: Fell = { campId: row.id, tenantId: row.tenantId, seats, night };
  if (night.goesOn) return { change: { state: computers(night.camp), seats, record: night.record }, fell };
  const leaving = rules.SEATS.flatMap((i) => {
    const userId = seats[i];
    const ending = rules.endingOf(night.fates, i);
    if (userId === null || ending === null) return [];
    const fate = night.fates[i];
    return [{ userId, pack: fate === 'died' ? null : rules.packOf(night.camp, i, fate), ending: { seat: i, ending, together: night.record.day, lasted: rules.lasted(night.camp.seats[i]), computer: seats[rules.other(i)] === null } }];
  });
  return { change: { state: night.camp, seats, record: night.record, over: true, leaving }, fell };
}

export type Ground = ReturnType<typeof createGround>;

export function createGround(platform: Platform, roll: rules.Roll = dice) {
  const { repo } = platform;

  /** Somebody in the other seat, as a page may know them: their username and their character. */
  async function partnerOf(userId: string | null, computer: boolean): Promise<rules.Partner> {
    const row = userId ? (await repo.accounts.cards([userId])).get(userId) : undefined;
    return { card: row ? { handle: row.handle, look: row.look } : null, computer };
  }

  /** One act in a player's camp, and whatever follows from it. `day` is the day the page was looking at. */
  async function act(userId: string, day: unknown, run: (camp: rules.Camp, seat: rules.SeatNo, now: number) => rules.Result): Promise<rules.Refusal | 'day' | null> {
    const at = platform.now();
    const now = at.getTime();
    const done = await repo.ground.act<Acted>(userId, at, (row, seat) => {
      if (day !== row.state.day) return { change: null, value: { why: 'day', fell: null } };
      const result = run(row.state, seat, now);
      if (!result.ok) return { change: null, value: { why: result.why, fell: null } };
      const { change, fell } = carryOn(row, result.camp, row.seats, roll, now);
      return { change, value: { why: null, fell } };
    });
    if (!done) return 'day';
    if (done.fell) await follow(done.fell, at, userId);
    return done.why;
  }

  /** Leave without it being a betrayal; the computer takes the seat. `force`: the two may not meet any more. */
  async function moveOn(userId: string, day: unknown, force: boolean): Promise<'day' | 'turn' | null> {
    const at = platform.now();
    const now = at.getTime();
    const done = await repo.ground.act<Acted>(userId, at, (row, seat) => {
      if (!force && day !== row.state.day) return { change: null, value: { why: 'day', fell: null } };
      if (!force && !rules.mayMoveOn(row.state, seat, now)) return { change: null, value: { why: 'turn', fell: null } };
      const { pack, camp } = rules.moveOn(row.state, seat, roll, now);
      const seats: GroundSeats = seat === 0 ? [null, row.seats[1]] : [row.seats[0], null];
      const next = carryOn(row, camp, seats, roll, now);
      const gone = { userId, pack, ending: { seat, ending: 'moved' as const, together: row.state.day - 1, lasted: rules.lasted(pack), computer: row.seats[rules.other(seat)] === null } };
      return { change: { ...next.change, leaving: [gone, ...(next.change.leaving ?? [])] }, value: { why: null, fell: next.fell } };
    });
    if (!done) return 'day';
    if (done.fell) await follow(done.fell, at, userId);
    return done.why as 'day' | 'turn' | null;
  }

  /** What a night sets off once it is stored: the turn counts as a play, and the campus may hear of it. */
  async function follow({ campId, tenantId, seats, night }: Fell, at: Date, by: string): Promise<void> {
    const people = seats.filter((s): s is string => s !== null);
    const runs = await repo.ground.runs(people).catch(() => new Map<string, string>());
    for (const i of rules.SEATS) {
      const userId = seats[i];
      if (userId === null) continue;
      await recordPlay(platform, { tenantId, userId, gameId: rules.GROUND, instanceId: 'run', key: `${rules.GROUND}:${campId}:${night.record.day}:${i}`, score: 1, at });
      // Whoever had finished long enough ago to have put the phone away hears of it, once.
      if (userId !== by && at.getTime() - night.camp.seats[i].seenAt >= rules.TELL_AFTER_MS) await tellDawn(userId, seats[rules.other(i)], night.record.day);
      await settleTries(userId, rules.lasted(night.camp.seats[i]), night.fates[i] === 'died', at);
    }
    for (const told of newsOf(seats, night)) {
      const run = runs.get(told.ownerId);
      if (!run) continue;
      const about = `${run}:${told.score}`;
      const made = await offerMoment(platform, {
        tenantId, game: rules.GROUND, type: 'beat', ownerId: told.ownerId, about, facts: { score: told.score }, play: { how: told.how, computer: told.computer },
        expiresAt: new Date(at.getTime() + rules.TRY_DAYS * DAY_MS),
      }, at);
      if (made !== null) await endMoments(platform, { tenantId, game: rules.GROUND, type: 'beat', ownerUserId: told.ownerId, keepAbout: about, now: at });
    }
  }

  async function tellDawn(userId: string, other: string | null, day: number): Promise<void> {
    try {
      const card = other ? (await repo.accounts.cards([other])).get(other) : undefined;
      await repo.ground.tell(userId, { handle: card?.handle ?? null, day });
    } catch (err) {
      platform.warn('a player was not told of a night', err);
    }
  }

  /** The reader's own tries at somebody's days: done once they have lasted longer, decided when their run is over. */
  async function settleTries(userId: string, lasted: number, over: boolean, now: Date): Promise<void> {
    try {
      for (const t of await repo.moments.openTries({ userId, game: rules.GROUND })) {
        const theirs = factsOf(t.moment).score;
        if (theirs === undefined || (!over && lasted <= theirs)) continue;
        await repo.moments.settle({ momentId: t.moment.id, userId, outcome: beatOutcome(lasted, theirs), now });
      }
    } catch (err) {
      platform.warn('a try at a moment was not decided', err);
    }
  }

  /** Where a player is. Reading it is also what keeps them in line for a partner, and what lets a camp the other one left go on. */
  async function view(tenantId: string, userId: string): Promise<rules.View> {
    const at = platform.now();
    const now = at.getTime();
    let life = await repo.ground.life(userId);
    if (life?.status === 'waiting' && groundOpen(tenantId)) {
      // Somebody who shut the page and came back has to press again: they were not there to meet anyone.
      if (!life.seenAt || now - life.seenAt.getTime() > rules.LOOKING_MS * 2) await repo.ground.rest(userId);
      else {
        await repo.ground.match({
          tenantId, userId, now: at, seenSince: new Date(now - rules.LOOKING_MS), computerBefore: new Date(now - rules.COMPUTER_AFTER_MS),
          meet: (packs, computer) => {
            const camp = rules.meet([packs[0] ?? rules.NEW_PACK, packs[1] ?? rules.NEW_PACK], roll, now);
            return computer ? rules.computerTurn(camp, 1, roll, now) : camp;
          },
        });
      }
      life = await repo.ground.life(userId);
    }
    let camp = life?.status === 'camp' && life.campId ? await repo.ground.camp(life.campId) : null;
    if (camp) {
      const them = camp.seats[rules.other(camp.seats[0] === userId ? 0 : 1)];
      // One blocked the other since: they part here, and it is nobody's betrayal.
      if (them && (await repo.social.blockedEither(userId, them))) {
        await moveOn(userId, null, true);
        life = await repo.ground.life(userId);
        camp = null;
      } else if (!them && rules.stepOf(camp.state.seats[camp.seats[0] === userId ? 1 : 0].turn) !== 'done') {
        // The other account was deleted. The computer takes the turn they left.
        const done = await repo.ground.act<Acted>(userId, at, (row) => {
          const { change, fell } = carryOn(row, row.state, row.seats, roll, now);
          return { change, value: { why: null, fell } };
        });
        if (done?.fell) await follow(done.fell, at, userId);
        life = await repo.ground.life(userId);
        camp = life?.status === 'camp' && life.campId ? await repo.ground.camp(life.campId) : null;
      }
    }
    const base = { open: groundOpen(tenantId), now, looking: null, me: null, camp: null, over: null } as const;
    const best = life?.best ?? 0;
    const carried = life?.pack ? rules.meOf(life.pack, life.pack) : null;
    if (camp) {
      const seat: rules.SeatNo = camp.seats[0] === userId ? 0 : 1;
      const them = camp.seats[rules.other(seat)];
      const mine = camp.state.seats[seat];
      return {
        ...base, at: 'camp', best: Math.max(best, rules.lasted(mine)), me: rules.meOf(mine, camp.state),
        camp: rules.campView(camp.state, seat, camp.id, await partnerOf(them, them === null), now),
      };
    }
    if (life?.status === 'waiting' && life.waitingSince) {
      const since = life.waitingSince.getTime();
      return { ...base, at: 'looking', best, me: carried, looking: { since, computerAt: since + rules.COMPUTER_AFTER_MS } };
    }
    if (life?.status === 'over' && life.ending) {
      const { campId, seat, ending, together, lasted, newBest, computer } = life.ending;
      const ended = await repo.ground.camp(campId);
      const them = computer ? null : (ended?.seats[rules.other(seat)] ?? null);
      const [partner, days] = await Promise.all([partnerOf(them, computer), repo.ground.days(campId, together, STORY_DAYS)]);
      return { ...base, at: 'over', best, me: carried, over: { ending, partner, together, lasted, newBest, story: rules.storyOf(days, seat) } };
    }
    return { ...base, at: 'start', best, me: carried };
  }

  return {
    view, moveOn,
    find: (tenantId: string, userId: string) => repo.ground.look({ tenantId, userId, now: platform.now() }),
    rest: (userId: string) => repo.ground.rest(userId),
    /** They have opened the page, so nothing has to tell them to. */
    saw: (userId: string) => repo.ground.saw(userId, platform.now()),
    setOut: (userId: string, day: unknown, place: unknown) => act(userId, day, (camp, seat, now) => rules.setOut(camp, seat, place, now)),
    deal: (userId: string, day: unknown) => act(userId, day, rules.deal),
    comeBack: (userId: string, day: unknown, trail: unknown) => act(userId, day, (camp, seat, now) => rules.comeBack(camp, seat, trail, now)),
    answer: (userId: string, day: unknown, answer: unknown) => act(userId, day, (camp, seat, now) => rules.say(camp, seat, answer, roll, now)),
    choose: (userId: string, day: unknown, pick: unknown) => act(userId, day, (camp, seat, now) => rules.choose(camp, seat, pick, now)),
    ask: (userId: string, day: unknown, ask: unknown) => act(userId, day, (camp, seat, now) => rules.askFor(camp, seat, ask, now)),
    /** The clearing a player is standing in, once they have set out. */
    async clearing(userId: string): Promise<rules.SetOutResponse | null> {
      const life = await repo.ground.life(userId);
      const camp = life?.status === 'camp' && life.campId ? await repo.ground.camp(life.campId) : null;
      if (!camp) return null;
      const { turn } = camp.state.seats[camp.seats[0] === userId ? 0 : 1];
      const clearing = rules.placeOf(turn);
      return clearing && turn.gatherAt !== null && turn.haul === null ? { clearing, day: camp.state.day } : null;
    },
    /** The timed pass: finished runs go after their month. */
    async sweep(): Promise<void> {
      await repo.ground.sweep(new Date(platform.now().getTime() - rules.KEEP_DAYS * DAY_MS));
    },
  };
}

interface News {
  readonly ownerId: string;
  readonly score: number;
  readonly how: 'together' | 'robbed' | 'lasted';
  readonly computer: boolean;
}
/**
 * What a night is worth telling the campus, if anything: two who have lasted another ten days together, a
 * camp somebody emptied, or a long run that is over. One card for a pair. Whoever walked out is never named,
 * and neither is whoever the owner was with.
 */
export function newsOf(seats: GroundSeats, night: rules.Night): News[] {
  const out: News[] = [];
  for (const i of rules.SEATS) {
    const ownerId = seats[i];
    if (ownerId === null) continue;
    const computer = seats[rules.other(i)] === null;
    const lasted = rules.lasted(night.camp.seats[i]);
    const ending = rules.endingOf(night.fates, i);
    if (ending === 'robbed' && lasted >= rules.TELL_BETRAYAL_FROM) out.push({ ownerId, score: lasted, how: 'robbed', computer });
    else if (ending === 'died' && lasted >= rules.TELL_EVERY) out.push({ ownerId, score: lasted, how: 'lasted', computer });
    else if (night.goesOn && rules.isMilestone(night.record.day) && out.length === 0) out.push({ ownerId, score: night.record.day, how: 'together', computer });
  }
  return out;
}

export function makeGroundRoutes(platform: Platform, game: Ground): FastifyPluginAsync {
  const read = { preHandler: platform.limit('ground', 120, 60) };
  const play = { preHandler: platform.limit('ground-act', 60, 60) };
  const look = { preHandler: platform.limit('ground-find', 20, 60) };

  const SAID: Readonly<Record<rules.Refusal | 'day', readonly [number, 'CONFLICT' | 'VALIDATION_ERROR', string]>> = {
    day: [409, 'CONFLICT', 'That day is over.'],
    turn: [409, 'CONFLICT', "It isn't time for that."],
    early: [409, 'CONFLICT', "You can't be back yet."],
    late: [409, 'CONFLICT', 'That took too long to arrive. Go out again.'],
    short: [409, 'CONFLICT', "You don't have that much."],
    bad: [422, 'VALIDATION_ERROR', "That isn't something you can send."],
  };

  return async (app) => {
    /** A player who may play here now, or a refusal already sent. */
    const player = (request: FastifyRequest, reply: FastifyReply): domain.Account | null => {
      const account = requireAccount(request, reply);
      if (!account || groundOpen(account.tenantId)) return account;
      void fail(reply, request, 404, 'NOT_FOUND', "Common Ground isn't open.");
      return null;
    };
    const seen = async (reply: FastifyReply, account: domain.Account): Promise<FastifyReply> => {
      noStore(reply);
      return reply.send(await game.view(account.tenantId, account.userId));
    };
    const refuse = (request: FastifyRequest, reply: FastifyReply, why: rules.Refusal | 'day'): FastifyReply => fail(reply, request, SAID[why][0], SAID[why][1], SAID[why][2], { reason: why });

    app.get('/api/v1/ground', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      await game.saw(account.userId);
      return seen(reply, account);
    });

    app.post('/api/v1/ground/find', look, async (request, reply) => {
      const account = player(request, reply);
      if (!account) return reply;
      await game.find(account.tenantId, account.userId);
      return seen(reply, account);
    });

    app.post('/api/v1/ground/rest', look, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      await game.rest(account.userId);
      return seen(reply, account);
    });

    app.post('/api/v1/ground/gather', play, async (request, reply) => {
      const account = player(request, reply);
      if (!account) return reply;
      const why = await game.setOut(account.userId, body(request)['day'], body(request)['place']);
      if (why) return refuse(request, reply, why);
      const out = await game.clearing(account.userId);
      if (!out) return refuse(request, reply, 'turn');
      noStore(reply);
      return reply.send(out);
    });

    /** Everything else in a turn: one act, then the page's view of what it did. */
    const turn = (path: string, run: (userId: string, input: Record<string, unknown>) => Promise<rules.Refusal | 'day' | null>): void => {
      app.post(path, play, async (request, reply) => {
        const account = player(request, reply);
        if (!account) return reply;
        const why = await run(account.userId, body(request));
        return why ? refuse(request, reply, why) : seen(reply, account);
      });
    };
    turn('/api/v1/ground/haul', (userId, input) => game.comeBack(userId, input['day'], input['trail']));
    turn('/api/v1/ground/deal', (userId, input) => game.deal(userId, input['day']));
    turn('/api/v1/ground/answer', (userId, input) => game.answer(userId, input['day'], input['answer']));
    turn('/api/v1/ground/choose', (userId, input) => game.choose(userId, input['day'], input['pick']));
    turn('/api/v1/ground/ask', (userId, input) => game.ask(userId, input['day'], input['ask']));
    turn('/api/v1/ground/on', (userId, input) => game.moveOn(userId, input['day'], false));
  };
}
