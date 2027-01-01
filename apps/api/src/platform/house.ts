// apps/api — Not on the List (docs/HOUSE.md, ADR-0056): talk your way into the party. The rules are
// @quad/core `house`; this file keeps the clock, decides who may have the door, and sends each side only
// what it may know. A page never says what happened: it sends one tap, for one spot, and is told.
//
// A house here is made up, or a real one whose officers switched its door on (docs/CLUBS.md). A member with
// the page open is offered the door for six seconds; otherwise, and for every made-up house, it is the
// Computer, always called that. Nobody is told who is on the other side.
//
// Off until an operator enables it (`{ "list": { "enabled": true } }`): every route then answers 404.
import { randomInt } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { house as rules, moments, type domain } from '@quad/core';
import { campusOffers } from '@quad/config';
import { arcadeGameEnabled } from '@quad/config/games';
import type { HouseChange, HouseRunRow } from '@quad/db';
import type { Platform } from './platform.js';
import { body, campusMidnight, fail, noStore, param, requireAccount, weekStart } from './http.js';
import { beatOutcome, endMoments, offerMoment } from './moments.js';
import { recordPlay } from './play.js';
import { campusZone } from './streaks.js';

export const LIST_GAME = 'list';
export const listOpen = (tenantId: string): boolean => arcadeGameEnabled(LIST_GAME) && campusOffers(tenantId, LIST_GAME);

/** A member's page asks for the door every two seconds; one not heard from for this long is closed. */
const HERE_MS = 5000;
/** How long a member still sees the run they just finished. */
const AFTER_MS = 20_000;
/** Runs are deleted this long after they end. Standings stay. */
export const RUN_KEEP_DAYS = 30;
const DAY_MS = 86_400_000;
/** A run is worth a card once it got in, or got as far as the stairs. */
const STORY_MIN = 3 * rules.SPOT_POINTS;
/** How long one is there to be beaten. */
const STORY_DAYS = 7;

const CREW = 'crew:';
const seedOf = (): number => randomInt(0, 2 ** 31 - 1);

interface Door {
  readonly id: string;
  readonly name: string;
  readonly nerve: number;
  /** The crew behind it. Null for a made-up house. */
  readonly guildId: string | null;
}

export type Houses = ReturnType<typeof createHouses>;

export function createHouses(platform: Platform) {
  const { repo } = platform;
  // ponytail: who has the page open is in this process's memory, like a live duel: the API is one process.
  const here = new Map<string, Map<string, number>>();

  const real = (g: { id: string; name: string }): Door => ({ id: `${CREW}${g.id}`, name: g.name, nerve: 0.5, guildId: g.id });
  /** The house by that id, when its door can be tried now. */
  async function doorOf(tenantId: string, id: string): Promise<Door | null> {
    const made = rules.madeUp(id);
    if (made) return { ...made, guildId: null };
    if (!id.startsWith(CREW)) return null;
    const found = (await repo.clubs.doors(tenantId)).find((g) => g.id === id.slice(CREW.length));
    return found ? real(found) : null;
  }
  /** What a run's house is called, also after its door was shut. */
  async function nameOf(row: Pick<HouseRunRow, 'house' | 'guildId'>): Promise<string> {
    return rules.madeUp(row.house)?.name ?? (row.guildId ? (await repo.clubs.club(row.guildId))?.name : undefined) ?? 'The house';
  }

  function seen(guildId: string, userId: string, now: number): void {
    const open = here.get(guildId) ?? new Map<string, number>();
    open.set(userId, now);
    for (const [id, at] of open) if (now - at > HERE_MS) open.delete(id);
    here.set(guildId, open);
  }

  /** Whether a member who may meet this visitor has the page open. */
  async function someoneHome(guildId: string, visitorId: string, now: number): Promise<boolean> {
    const open = [...(here.get(guildId) ?? [])].filter(([, at]) => now - at <= HERE_MS).map(([id]) => id);
    if (open.length === 0 || (await repo.accounts.isSynthetic(visitorId))) return false;
    const blocked = await repo.social.blockedWith(visitorId);
    return open.some((id) => !blocked.has(id));
  }

  /** What follows the end of a run: the play is counted, tries at it are decided, and it may become a card. Best-effort. */
  async function finished({ row, mark }: HouseChange): Promise<void> {
    const { tenantId, userId } = row;
    const at = row.endedAt ?? platform.now();
    const score = row.score ?? 0;
    await recordPlay(platform, { tenantId, userId, gameId: LIST_GAME, instanceId: at.toISOString().slice(0, 7), key: `list:${row.id}`, score, at });
    const got = row.run.result === 'in';
    try {
      for (const t of await repo.moments.openTries({ userId, game: LIST_GAME })) {
        const play = moments.isPlay(t.moment.play) ? t.moment.play : {};
        const theirs = moments.isFacts(t.moment.facts) ? t.moment.facts.score : undefined;
        // The same house, tried after the card was taken up. Nobody scores more than getting in, so getting in beats it.
        if (theirs === undefined || play['house'] !== row.house || t.at.getTime() > row.startedAt.getTime()) continue;
        await repo.moments.settle({ momentId: t.moment.id, userId, outcome: got ? 'beat' : beatOutcome(score, theirs), now: at });
      }
    } catch (err) {
      platform.warn('a try at a house was not decided', err);
    }
    if (!got && score < STORY_MIN) return;
    const item = rules.broughtIn(row.run);
    const made = await offerMoment(platform, {
      tenantId, game: LIST_GAME, type: 'beat', ownerId: userId, about: row.id, facts: { score, ...(got ? { tries: mark.tries } : {}) },
      play: { house: row.house, name: (await nameOf(row)).slice(0, moments.PLAY_TEXT_MAX), in: got, spot: row.run.spot, tries: mark.tries, ...(item ? { item } : {}) },
      expiresAt: new Date(at.getTime() + STORY_DAYS * DAY_MS),
    }, at);
    if (made !== null) await endMoments(platform, { tenantId, game: LIST_GAME, type: 'beat', ownerUserId: userId, keepAbout: row.id, now: at });
  }

  /** One change to a run, after everything the clock has already done to it. */
  async function change(id: string, next: (run: rules.Run, now: number, row: HouseRunRow) => { run: rules.Run; guard?: string } | null): Promise<HouseChange | 'refused' | null> {
    const now = platform.now();
    const done = await repo.houses.change(id, now, rules.scoreOf, (row) => next(rules.advance(row.run, now.getTime()), now.getTime(), row));
    if (done && done !== 'refused' && done.ended) await finished(done);
    return done;
  }
  const settle = (id: string) => change(id, (run) => ({ run }));

  async function visitorView({ row, mark }: Pick<HouseChange, 'row' | 'mark'>): Promise<rules.ListRun> {
    return { ...rules.walkerView(row.run, platform.now().getTime()), id: row.id, house: { id: row.house, name: await nameOf(row) }, tries: mark.tries, best: mark.best };
  }

  async function list(account: domain.Account): Promise<rules.ListResponse> {
    const { tenantId, userId } = account;
    const zone = campusZone(tenantId);
    const [doors, mine, marks, kept, live] = await Promise.all([
      repo.clubs.doors(tenantId), repo.guilds.membership(tenantId, userId), repo.houses.marks(userId, tenantId),
      repo.houses.keptOut(tenantId, campusMidnight(weekStart(platform.now(), zone), zone)), repo.houses.live(userId),
    ]);
    const all = [...doors.map(real), ...rules.HOUSES.map((h): Door => ({ ...h, guildId: null }))];
    const at = live ? await settle(live.id) : null;
    return {
      houses: all.map((h) => {
        const m = marks.get(h.id);
        return { id: h.id, name: h.name, real: h.guildId !== null, keptOut: kept.get(h.id) ?? 0, tries: !m || m.gotIn ? 0 : m.tries, best: m?.best ?? 0, yours: h.guildId !== null && h.guildId === mine?.guildId };
      }),
      run: at && at !== 'refused' && !at.row.endedAt ? await visitorView(at) : null,
    };
  }

  /** Walk up to a house. A player already at one is given that one back. */
  async function begin(account: domain.Account, id: string): Promise<rules.ListRun | 'no_house' | 'yours'> {
    const { tenantId, userId } = account;
    const live = await repo.houses.live(userId);
    if (live) {
      const at = await settle(live.id);
      if (at && at !== 'refused' && !at.row.endedAt) return visitorView(at);
    }
    const door = await doorOf(tenantId, id);
    if (!door) return 'no_house';
    if (door.guildId && (await repo.guilds.membership(tenantId, userId))?.guildId === door.guildId) return 'yours';
    const now = platform.now();
    const member = door.guildId !== null && (await someoneHome(door.guildId, userId, now.getTime()));
    const made = await repo.houses.begin({ tenantId, userId, house: door.id, guildId: door.guildId, run: rules.start({ seed: seedOf(), nerve: door.nerve, member, now: now.getTime() }), now });
    // Two taps at once: the other one began it.
    return made ? visitorView(made) : begin(account, id);
  }

  async function asVisitor(userId: string, id: string, next?: { readonly spot: unknown; readonly choice: unknown }): Promise<rules.ListRun | 'refused' | null> {
    if ((await repo.houses.byId(id))?.userId !== userId) return null;
    const done = await change(id, (run, now) => {
      if (!next) return { run };
      const to = run.spot === next.spot && rules.isChoice(next.choice) ? rules.pick(run, next.choice, now) : null;
      return to ? { run: to } : null;
    });
    return done === null || done === 'refused' ? done : visitorView(done);
  }

  /** The crew whose door this player may have: theirs, a house, with its door on. */
  async function houseOf(account: domain.Account): Promise<string | null> {
    const mine = await repo.guilds.membership(account.tenantId, account.userId);
    return mine && (await repo.clubs.doors(account.tenantId)).some((g) => g.id === mine.guildId) ? mine.guildId : null;
  }

  async function door(account: domain.Account): Promise<rules.DoorResponse | null> {
    const guildId = await houseOf(account);
    if (!guildId) return null;
    const now = platform.now();
    seen(guildId, account.userId, now.getTime());
    const mine = await repo.houses.guarding(account.userId, new Date(now.getTime() - AFTER_MS));
    const at = mine ? await settle(mine.id) : null;
    const run = at && at !== 'refused' ? { id: at.row.id, ...rules.houseView(at.row.run, now.getTime()) } : null;
    if (run && run.result === null) return { waiting: null, run };
    const blocked = await repo.social.blockedWith(account.userId);
    const first = (await repo.houses.atDoor(guildId)).find((r) => r.userId !== account.userId && !blocked.has(r.userId) && rules.advance(r.run, now.getTime()).phase === 'door');
    return { waiting: first ? { id: first.id, left: rules.walkerView(first.run, now.getTime()).left ?? 0 } : null, run };
  }

  /** A member's tap: the door itself, where to watch, or whether to move. */
  async function atTheDoor(account: domain.Account, id: string, what: 'take' | 'post' | 'move', input: { readonly spot?: unknown; readonly choice?: unknown }): Promise<(rules.HouseView & { readonly id: string }) | 'refused' | null> {
    const row = await repo.houses.byId(id);
    if (!row?.guildId || row.tenantId !== account.tenantId || row.userId === account.userId) return null;
    if (what === 'take') {
      if ((await houseOf(account)) !== row.guildId || (await repo.social.blockedWith(account.userId)).has(row.userId)) return null;
      // One door at a time.
      const busy = await repo.houses.guarding(account.userId, platform.now());
      if (busy && !busy.endedAt) return 'refused';
    } else if (row.guardUserId !== account.userId) return null;
    const { spot, choice } = input;
    const done = await change(id, (run, now) => {
      if (what === 'take') {
        const to = rules.take(run, now);
        return to ? { run: to, guard: account.userId } : null;
      }
      if (run.guard !== 'member' || run.spot !== spot) return null;
      const to = what === 'post' ? (rules.isChoice(choice) ? rules.post(run, choice, now) : null) : choice === null || rules.isChoice(choice) ? rules.move(run, choice, now) : null;
      return to ? { run: to } : null;
    });
    return done === null || done === 'refused' ? done : { id, ...rules.houseView(done.row.run, platform.now().getTime()) };
  }

  /** The timed pass: runs whose visitor left end as the clock says, and old ones are deleted. */
  async function sweep(): Promise<void> {
    const now = platform.now();
    for (const id of await repo.houses.stale(now, 200)) await settle(id);
    await repo.houses.sweep(new Date(now.getTime() - RUN_KEEP_DAYS * DAY_MS));
  }

  return { list, begin, asVisitor, door, atTheDoor, sweep, doorOf };
}

export function makeHouseRoutes(platform: Platform, houses: Houses): FastifyPluginAsync {
  // An open page asks a little faster than once a second while a run is live, and both panels may be open.
  const read = { preHandler: platform.limit('list-read', 300, 60) };
  const play = { preHandler: platform.limit('list-run', 30, 60) };
  const tap = { preHandler: platform.limit('list-tap', 120, 60) };
  const CLOSED = "Not on the List isn't open.";
  const LATE = 'That moment has passed.';

  return async (app) => {
    app.get('/api/v1/list', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!listOpen(account.tenantId)) return fail(reply, request, 404, 'NOT_FOUND', CLOSED);
      noStore(reply);
      return reply.send(await houses.list(account));
    });

    app.post('/api/v1/list/runs', play, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!listOpen(account.tenantId)) return fail(reply, request, 404, 'NOT_FOUND', CLOSED);
      const id = body(request)['house'];
      const run = typeof id === 'string' ? await houses.begin(account, id) : 'no_house';
      if (run === 'no_house') return fail(reply, request, 404, 'NOT_FOUND', 'No such house.');
      if (run === 'yours') return fail(reply, request, 409, 'CONFLICT', "That's your own house.");
      noStore(reply);
      return reply.status(201).send(run);
    });

    app.get('/api/v1/list/runs/:id', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const run = listOpen(account.tenantId) ? await houses.asVisitor(account.userId, param(request, 'id')) : null;
      if (run === null || run === 'refused') return fail(reply, request, 404, 'NOT_FOUND', 'No such run.');
      noStore(reply);
      return reply.send(run);
    });

    app.post('/api/v1/list/runs/:id/pick', tap, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const { spot, choice } = body(request);
      const run = listOpen(account.tenantId) ? await houses.asVisitor(account.userId, param(request, 'id'), { spot, choice }) : null;
      if (run === null) return fail(reply, request, 404, 'NOT_FOUND', 'No such run.');
      if (run === 'refused') return fail(reply, request, 409, 'CONFLICT', LATE);
      noStore(reply);
      return reply.send(run);
    });

    app.get('/api/v1/list/door', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const door = listOpen(account.tenantId) ? await houses.door(account) : null;
      if (!door) return fail(reply, request, 404, 'NOT_FOUND', 'You have no door to watch.');
      noStore(reply);
      return reply.send(door);
    });

    for (const what of ['take', 'post', 'move'] as const) {
      app.post(`/api/v1/list/door/:id/${what}`, tap, async (request, reply) => {
        const account = requireAccount(request, reply);
        if (!account) return reply;
        const { spot, choice } = body(request);
        const run = listOpen(account.tenantId) ? await houses.atTheDoor(account, param(request, 'id'), what, { spot, choice }) : null;
        if (run === null) return fail(reply, request, 404, 'NOT_FOUND', 'Nobody is at that door.');
        if (run === 'refused') return fail(reply, request, 409, 'CONFLICT', what === 'take' ? 'Someone else has the door.' : LATE);
        noStore(reply);
        return reply.send(run);
      });
    }
  };
}
