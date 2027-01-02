// apps/api — clubs, what's on, the hall race and the top played row (docs/CLUBS.md, ADR-0056). Who may do
// what is decided in the repository under the crew's lock, from the role the actor has there and then.
//
// Three switches, each off until an operator enables it: `clubs`, `halls`, `top`. Off, a part's routes
// answer 404 and nothing about it is sent anywhere else.
//
// A hall is somebody's home. Nothing here lists who lives in one, a hall with fewer than ten people counting
// is never named, and a player's own place in their hall is sent to that player alone.
import type { FastifyPluginAsync } from 'fastify';
import { hall as places, clubs as rules, platform as contracts, type domain } from '@quad/core';
import { GAMES, campusOffers, forAdults, getTenantBySlug, rejectName } from '@quad/config';
import { arcadeGameEnabled, campusPartEnabled, type CampusPart } from '@quad/config/games';
import { currentAcademicTerm } from '@quad/config';
import { hallOf, hallsOf } from '@quad/config/halls';
import type { ClubEventRow, ClubResult, ClubRow } from '@quad/db';
import type { Platform } from './platform.js';
import { body, campusMidnight, cleanText, fail, isStaff, noStore, param, query, requireAccount, requireStaff, weekStart } from './http.js';
import { emblemOf } from './guilds.js';
import { prepareClose } from './sentinel.js';
import { campusZone } from './streaks.js';

const DAY_MS = 86_400_000;
const officer = (role: string | null): boolean => role === 'owner' || role === 'officer';

/** The instant a wall-clock time ("2027-01-22T19:00") is on a campus's clock. Null when it is not one. */
export function onCampusClock(raw: unknown, zone: string): Date | null {
  const m = typeof raw === 'string' ? /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(raw) : null;
  if (!m || Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`)) || new Date(`${m[1]}T00:00:00Z`).toISOString().slice(0, 10) !== m[1]) return null;
  const minutes = Number(m[2]) * 60 + Number(m[3]);
  const guess = new Date(contracts.dayStarts(m[1] as string, zone).getTime() + minutes * 60_000);
  // The night the clocks change, midnight and the event are on different offsets, and the guess can land on the next day.
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(guess);
  return new Date(guess.getTime() + Date.parse(`${raw as string}:00Z`) - Date.parse(`${contracts.localDay(guess, zone)}T${clock}:00Z`));
}

/** The week an event falls in, as two instants on the campus clock. */
function weekOf(at: Date, zone: string): readonly [Date, Date] {
  const monday = weekStart(at, zone);
  return [campusMidnight(monday, zone), campusMidnight(new Date(monday.getTime() + 7 * DAY_MS), zone)];
}

const view = (e: ClubEventRow, mine: ReadonlySet<string>, yours: boolean): rules.ClubEvent => ({
  id: e.id, title: e.title, place: e.place, at: e.startsAt.toISOString(), picture: rules.isPicture(e.picture) ? e.picture : 'games',
  club: { slug: e.club.slug, name: e.club.name, kind: e.club.kind === 'house' ? 'house' : 'club', emblem: emblemOf(e.club.emblem) },
  going: e.going, mine: mine.has(e.id), yours,
});

const listOn = (tenantId: string): boolean => arcadeGameEnabled('list') && campusOffers(tenantId, 'list');

/** A crew's mark, the one it asked for, and its door while it has one to work. */
function mark(club: ClubRow, tenantId: string): { kind: 'crew' | rules.ClubKind; door: boolean | null; asked?: rules.ClubKind } {
  const kind = rules.isClubKind(club.kind) ? club.kind : 'crew';
  return { kind, door: kind === 'house' && listOn(tenantId) ? club.doorOpen : null, ...(rules.isClubKind(club.kindAsked) ? { asked: club.kindAsked } : {}) };
}

export type Clubs = ReturnType<typeof createClubs>;

export function createClubs(platform: Platform) {
  const { repo } = platform;

  /** What a crew's own page says about its mark. Undefined while both parts that use it are off. */
  async function standing(account: domain.Account, guildId: string, role: string | undefined): Promise<rules.ClubStanding | undefined> {
    if (!campusPartEnabled('clubs') && !listOn(account.tenantId)) return undefined;
    const club = await repo.clubs.club(guildId);
    if (!club) return undefined;
    const now = platform.now();
    const { kind, door, asked } = mark(club, account.tenantId);
    const mayAct = officer(role ?? null);
    const rows = campusPartEnabled('clubs') && kind !== 'crew' ? await repo.clubs.ofClub(guildId, new Date(now.getTime() - rules.ON_FOR_MS)) : [];
    const [mine, used] = await Promise.all([
      repo.clubs.goingTo(account.userId, rows.map((r) => r.id)),
      mayAct && kind !== 'crew' ? repo.clubs.inWeek(guildId, weekOf(now, campusZone(account.tenantId))) : 0,
    ]);
    return {
      kind, officer: mayAct, door, ...(asked && (mayAct || isStaff(account)) ? { asked } : {}),
      events: rows.map((r) => view(r, mine, mayAct)), today: contracts.localDay(now, campusZone(account.tenantId)), zone: campusZone(account.tenantId), left: Math.max(0, rules.EVENTS_A_WEEK - used),
    };
  }

  /** The feed's card for a member: what their club has on today or tomorrow, the soonest two. */
  async function tell(tenantId: string, userId: string | null, now: Date): Promise<Array<{ id: string; kind: 'club'; title: string; place: string; startsAt: string; club: string; day: 'today' | 'tomorrow'; zone: string }>> {
    if (userId === null || !campusPartEnabled('clubs')) return [];
    const mine = await repo.guilds.membership(tenantId, userId);
    if (!mine) return [];
    const zone = campusZone(tenantId);
    const today = contracts.localDay(now, zone);
    return (await repo.clubs.ofClub(mine.guildId, now)).flatMap((e) => {
      const day = rules.remindOn(contracts.localDay(e.startsAt, zone), today);
      return day ? [{ id: `club:${e.id}:${day}`, kind: 'club' as const, title: e.title, place: e.place, startsAt: e.startsAt.toISOString(), club: e.club.name, day, zone }] : [];
    }).slice(0, 2);
  }

  /** The semester whose first week is being raced, or is about to be. */
  function raceAt(tenantId: string, now: Date): ReturnType<typeof rules.raceOn> {
    // A campus whose halls are not drawn has none to race.
    if (!campusPartEnabled('halls') || hallsOf(tenantId).length === 0) return null;
    const zone = campusZone(tenantId);
    const today = contracts.localDay(now, zone);
    for (const ahead of [0, rules.RACE_SIGNUP_DAYS]) {
      const term = currentAcademicTerm(tenantId, now.getTime() + ahead * DAY_MS);
      const race = term ? rules.raceOn(contracts.localDay(new Date(term.startsAt), zone), today) : null;
      if (race) return race;
    }
    return null;
  }

  async function race(account: domain.Account, now: Date): Promise<rules.HallRace | null> {
    const at = raceAt(account.tenantId, now);
    if (!at) return null;
    const { tenantId, userId } = account;
    const zone = campusZone(tenantId);
    const input = { tenantId, firstDay: at.firstDay, from: contracts.dayStarts(at.firstDay, zone), to: contracts.dayStarts(contracts.addDays(at.lastDay, 1), zone), kinds: rules.RACE_KINDS };
    const [totals, me, counting, details] = await Promise.all([repo.clubs.hallTotals(input), repo.clubs.racer(input, userId), repo.clubs.counts(userId, at.firstDay), repo.accounts.get(userId)]);
    const placeAt = (id: string | null): { readonly id: string; readonly name: string } | null => {
      const at = hallOf(tenantId, id);
      return at && { id: places.placeOf(at.id), name: places.placeOf(at.id) === places.HOUSE ? 'Houses' : at.name };
    };
    const halls = rules.hallBoard(totals.flatMap((t) => {
      const at = placeAt(t.hall);
      return at ? [{ ...at, total: t.total, players: t.players }] : [];
    }));
    const hall = placeAt(details?.hall ?? null);
    // Before the hall is on the board, a place in it would say how few people there count.
    const shown = hall !== null && halls.some((h) => h.id === hall.id);
    return { ...at, halls, mine: { counting, hall, place: shown && me ? me.ahead + 1 : null, tickets: me?.tickets ?? 0 } };
  }

  async function whatsOn(account: domain.Account): Promise<rules.WhatsOnResponse> {
    const { tenantId, userId } = account;
    const now = platform.now();
    const zone = campusZone(tenantId);
    const today = contracts.localDay(now, zone);
    const on = campusPartEnabled('clubs');
    const membership = on ? await repo.guilds.membership(tenantId, userId) : null;
    const [rows, club] = on
      ? await Promise.all([repo.clubs.events(tenantId, new Date(now.getTime() - rules.ON_FOR_MS), new Date(now.getTime() + rules.AHEAD_DAYS * DAY_MS)), membership && officer(membership.role) ? repo.clubs.club(membership.guildId) : null])
      : [[], null];
    const mine = await repo.clubs.goingTo(userId, rows.map((r) => r.id));
    return {
      today, zone, days: on ? rules.byDay(rows.map((r) => view(r, mine, club?.id === r.guildId)), (at) => contracts.localDay(at, zone), today) : null,
      race: await race(account, now), post: club && club.kind !== 'crew' ? { slug: club.slug, name: club.name } : null,
      crew: club ? { slug: club.slug, name: club.name, ...mark(club, tenantId) } : null,
    };
  }

  /** An event as a player typed it, or why it can't go up. */
  function draft(input: Record<string, unknown>, tenantId: string, now: Date): { title: string; place: string; startsAt: Date; picture: string } | { error: string } {
    const title = cleanText(input['title'], rules.TITLE_MAX)?.replace(/\s+/g, ' ');
    const place = cleanText(input['place'], rules.PLACE_MAX)?.replace(/\s+/g, ' ');
    if (!title || title.length < 3) return { error: 'Give it a name, 3 letters or more.' };
    if (!place || place.length < 2) return { error: 'Say where it is.' };
    // The same filter a crew's own text goes through.
    if (rejectName(title) === 'blocked' || rejectName(place) === 'blocked') return { error: 'That wording is not allowed.' };
    const startsAt = onCampusClock(input['at'], campusZone(tenantId));
    if (!startsAt) return { error: 'Pick a day and a time.' };
    if (startsAt.getTime() <= now.getTime()) return { error: 'That time has passed.' };
    if (startsAt.getTime() > now.getTime() + rules.AHEAD_DAYS * DAY_MS) return { error: `Events go up ${rules.AHEAD_DAYS} days ahead at most.` };
    if (!rules.isPicture(input['picture'])) return { error: 'Pick a picture.' };
    return { title, place, startsAt, picture: input['picture'] };
  }

  /**
   * The campus's top games this week; empty until three have twenty players each. Only games that campus can play,
   * and none for adults: everybody is sent this one row, and not everybody may be told those exist (ADR-0050).
   */
  async function top(tenantId: string): Promise<rules.Played[]> {
    if (!campusPartEnabled('top')) return [];
    const offered = GAMES.filter((g) => campusOffers(tenantId, g.id) && !forAdults(g.id)).map((g) => g.id);
    return rules.topPlayed(await repo.clubs.playersByGame(tenantId, weekStart(platform.now(), campusZone(tenantId))), offered);
  }

  /** The timed pass: who was going, 30 days after the event, and who counted, once the race's result is down. */
  async function sweep(): Promise<void> {
    const now = platform.now();
    await repo.clubs.sweepReplies(new Date(now.getTime() - rules.REPLY_KEEP_DAYS * DAY_MS));
    await repo.clubs.sweepCounts(contracts.addDays(now.toISOString().slice(0, 10), -(rules.RACE_DAYS + rules.RACE_RESULT_DAYS + 1)));
  }

  return { standing, tell, raceAt, race, whatsOn, draft, top, sweep };
}

const REFUSED: Readonly<Record<Exclude<ClubResult, 'ok'>, readonly [number, 'NOT_FOUND' | 'FORBIDDEN' | 'CONFLICT', string]>> = {
  not_found: [404, 'NOT_FOUND', 'No such crew.'],
  forbidden: [403, 'FORBIDDEN', 'Only its officers can do that.'],
  already: [409, 'CONFLICT', 'That is already done.'],
  not_club: [409, 'CONFLICT', 'Staff have to check the crew is real first.'],
  full: [409, 'CONFLICT', `That week already has ${rules.EVENTS_A_WEEK} events from you.`],
};

export function makeClubRoutes(platform: Platform, clubs: Clubs): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('whats-on', 120, 60) };
  const write = { preHandler: platform.limit('club', 30, 60) };
  const post = { preHandler: platform.limit('club-event', 20, 3600) };
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };
  const act = { preHandler: platform.limit('staff-act', 60, 60) };
  const off = (...parts: CampusPart[]): boolean => !parts.some((p) => campusPartEnabled(p));
  const allow = officer;

  return async (app) => {
    const refuse = (reply: Parameters<typeof fail>[0], request: Parameters<typeof fail>[1], why: Exclude<ClubResult, 'ok'>) => fail(reply, request, ...REFUSED[why]);

    app.get('/api/v1/whats-on', read, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (off('clubs', 'halls')) return fail(reply, request, 404, 'NOT_FOUND', "What's on isn't open.");
      noStore(reply);
      return reply.send(await clubs.whatsOn(account));
    });

    app.post('/api/v1/clubs/:slug/ask', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const kind = body(request)['kind'];
      if (off('clubs') && !arcadeGameEnabled('list')) return refuse(reply, request, 'not_found');
      if (!rules.isClubKind(kind)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'kind is club or house.');
      const result = await repo.clubs.ask({ tenantId: account.tenantId, actorId: account.userId, slug: param(request, 'slug'), kind, allow, now: platform.now() });
      return result === 'ok' ? reply.status(202).send({ asked: kind }) : refuse(reply, request, result);
    });

    // The house's own officers let visitors try its door (docs/HOUSE.md).
    app.put('/api/v1/clubs/:slug/door', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const on = body(request)['on'];
      if (!arcadeGameEnabled('list')) return refuse(reply, request, 'not_found');
      if (typeof on !== 'boolean') return fail(reply, request, 422, 'VALIDATION_ERROR', 'on is true or false.');
      const result = await repo.clubs.door({ tenantId: account.tenantId, actorId: account.userId, slug: param(request, 'slug'), on, allow });
      return result === 'ok' ? reply.send({ on }) : refuse(reply, request, result);
    });

    app.post('/api/v1/clubs/:slug/events', post, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (off('clubs')) return refuse(reply, request, 'not_found');
      const now = platform.now();
      const draft = clubs.draft(body(request), account.tenantId, now);
      if ('error' in draft) return fail(reply, request, 422, 'VALIDATION_ERROR', draft.error);
      const made = await repo.clubs.post({ tenantId: account.tenantId, actorId: account.userId, slug: param(request, 'slug'), ...draft, week: weekOf(draft.startsAt, campusZone(account.tenantId)), limit: rules.EVENTS_A_WEEK, allow, now });
      return made.result === 'ok' ? reply.status(201).send({ id: made.id }) : refuse(reply, request, made.result);
    });

    app.delete('/api/v1/clubs/events/:id', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (off('clubs')) return refuse(reply, request, 'not_found');
      const result = await repo.clubs.cancel({ tenantId: account.tenantId, actorId: account.userId, id: param(request, 'id'), allow });
      return result === 'ok' ? reply.status(204).send() : refuse(reply, request, result);
    });

    app.put('/api/v1/clubs/events/:id/going', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const going = body(request)['going'];
      if (typeof going !== 'boolean') return fail(reply, request, 422, 'VALIDATION_ERROR', 'going is true or false.');
      const id = param(request, 'id');
      const e = off('clubs') ? null : await repo.clubs.event(id);
      const now = platform.now();
      if (!e || e.tenantId !== account.tenantId || e.status !== 'live' || e.club.status !== 'active' || e.club.kind === 'crew') return fail(reply, request, 404, 'NOT_FOUND', 'No such event.');
      if (e.startsAt.getTime() + rules.ON_FOR_MS <= now.getTime()) return fail(reply, request, 409, 'CONFLICT', 'That one is over.');
      await repo.clubs.reply(id, account.userId, going, now);
      return reply.send({ going: (await repo.clubs.event(id))?.going ?? 0, mine: going });
    });

    // Counting for your hall is off until you turn it on, and off again the moment you say so.
    app.put('/api/v1/halls/count', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const on = body(request)['on'];
      if (typeof on !== 'boolean') return fail(reply, request, 422, 'VALIDATION_ERROR', 'on is true or false.');
      const now = platform.now();
      const at = clubs.raceAt(account.tenantId, now);
      if (!at) return fail(reply, request, 404, 'NOT_FOUND', 'No hall race right now.');
      if (on && at.state === 'over') return fail(reply, request, 409, 'CONFLICT', 'The race is over.');
      if (on && !hallOf(account.tenantId, (await repo.accounts.get(account.userId))?.hall ?? null)) return fail(reply, request, 409, 'CONFLICT', 'Pick your hall first.', { reason: 'no_hall' });
      await repo.clubs.count({ userId: account.userId, tenantId: account.tenantId, firstDay: at.firstDay, on, now });
      noStore(reply);
      return reply.send(await clubs.race(account, now));
    });

    // Public, like the arcade it sits on: games and counts, nobody's name.
    app.get('/api/v1/arcade/top', read, async (request, reply) => {
      const named = typeof query(request)['campus'] === 'string' ? getTenantBySlug(query(request)['campus'] as string) : undefined;
      const tenantId = request.account?.tenantId ?? request.tenant?.id ?? (named?.status === 'active' ? named.id : undefined);
      noStore(reply);
      const answer: rules.TopPlayedResponse = { games: tenantId ? await clubs.top(tenantId) : [], whatsOn: campusPartEnabled('clubs') || campusPartEnabled('halls') };
      return reply.send(answer);
    });

    // ---- Staff ------------------------------------------------------------------------------------

    app.get('/api/v1/staff/clubs', desk, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      noStore(reply);
      return reply.send({
        asks: (await repo.clubs.asks(account.tenantId)).map((g): rules.ClubAsk => ({
          slug: g.slug, name: g.name, ...(g.description ? { description: g.description } : {}), kind: g.kindAsked as rules.ClubKind, members: g.members, at: (g.kindAskedAt ?? platform.now()).toISOString(),
        })),
      });
    });

    app.post('/api/v1/staff/clubs/:slug', act, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const { kind, reason: raw } = body(request);
      const reason = cleanText(raw, 300);
      if (kind !== 'crew' && !rules.isClubKind(kind)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'kind is club, house or crew.');
      if (!reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say how you checked: { reason }.');
      const result = await repo.clubs.mark({ tenantId: account.tenantId, actorId: account.userId, slug: param(request, 'slug'), kind, reason, now: platform.now() });
      return result === 'ok' ? reply.send({ kind }) : refuse(reply, request, result);
    });

    app.post('/api/v1/staff/club-events/:id/remove', act, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      const id = param(request, 'id');
      const reason = cleanText(body(request)['reason'], 300);
      if (!reason) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say why: { reason }.');
      // Taking it down answers the reports about it, each recorded as this decision.
      const answers = await prepareClose(platform, account.tenantId, account.userId, await repo.staff.openReportsAbout(account.tenantId, 'club_event', id), 'club_event.remove');
      if (!(await repo.clubs.remove({ tenantId: account.tenantId, actorId: account.userId, id, reason }))) return fail(reply, request, 404, 'NOT_FOUND', 'No such event.');
      await answers.close('resolved');
      return reply.send({ ok: true });
    });
  };
}
