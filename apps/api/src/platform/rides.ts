// apps/api — ride share (docs/RIDES.md, ADR-0069).
//
//   GET    /api/v1/rides                     the page: places, the reader's rides, rides with a seat left
//   POST   /api/v1/rides                     put one up
//   POST   /api/v1/rides/:id/seat            take a seat in an Uber, or ask a driver for one
//   DELETE /api/v1/rides/:id/seat            leave, or take the ask back
//   PUT    /api/v1/rides/:id/seats/:handle   the driver's yes or no
//   PUT    /api/v1/rides/:id/here            "I'm here", or how many minutes late
//   POST   /api/v1/rides/:id/report          report somebody in it
//   PUT    /api/v1/rides/driver              what a student driver says yes to
//
// Two switches, each off until an operator enables it: `rides`, and `drivers` for student drivers. Every
// write answers with the page as it now stands. There is no free text anywhere in it but a car's model and
// plate, so a ride can't carry a phone number, an address or a message.
import { randomInt } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts, rides as rules, type domain } from '@quad/core';
import { rejectName } from '@quad/config';
import { campusPartEnabled } from '@quad/config/games';
import { placeOf, placesOf, spotOf, spotsOf } from '@quad/config/rides';
import type { CardRow, RideResult, RideRow, RideSeatRow } from '@quad/db';
import type { Platform } from './platform.js';
import { ageStanding } from './adults.js';
import { onCampusClock } from './clubs.js';
import { body, campusMidnight, cleanText, fail, noStore, param, requireAccount, toCard } from './http.js';
import { campusZone } from './streaks.js';

const DAY_MS = 86_400_000;
const REASONS: readonly contracts.ReportReason[] = ['name', 'abuse', 'impersonation', 'spam', 'other'];

const REFUSED: Readonly<Record<Exclude<RideResult, 'ok'>, readonly [404 | 409, string]>> = {
  not_found: [404, 'That ride is gone.'],
  full: [409, 'That ride just filled up.'],
  busy: [409, 'There is another ride within two hours of that one.'],
  already: [409, 'You are in that one already.'],
  refused: [409, 'The driver said no to this one.'],
  over: [409, 'That ride has left.'],
  too_many: [409, 'That is as many as you can have at once.'],
  early: [409, 'That opens 30 minutes before you leave.'],
};
const MISSING: Readonly<Record<rules.Missing, string>> = {
  phone: 'Add your phone number first.',
  age: 'Say you are 18 or older first.',
  minor: 'Rides are for players 18 or older.',
  paused: 'Rides are paused on your account while staff look at something.',
  missed: 'You missed two rides, so rides are paused for a while.',
};

export interface Around {
  readonly rides: readonly RideRow[];
  /** Blocked by the reader, or who blocked them. */
  readonly blocked: ReadonlySet<string>;
  /** Kept out of rides by a report. */
  readonly out: ReadonlySet<string>;
  readonly crew: ReadonlySet<string>;
  readonly friends: ReadonlySet<string>;
}

/** What one reader is sent. Pure, so everything it leaves out is tested without a server. */
export function ridesView(around: Around, input: { tenantId: string; zone: string; userId: string; now: Date; cards: ReadonlyMap<string, CardRow>; turnedUp: ReadonlyMap<string, number>; missing: rules.Missing | null; driver: rules.RidesResponse['driver'] }): rules.RidesResponse {
  const { tenantId, userId, now, cards, missing } = input;
  const inIt = (r: RideRow): RideSeatRow[] => r.riders.filter((s) => s.status === 'in' && cards.has(s.userId));
  const rider = (r: RideRow) => (s: RideSeatRow): rules.Rider => ({
    card: toCard(cards.get(s.userId) as CardRow), rides: input.turnedUp.get(s.userId) ?? 0, here: s.hereAt !== null, late: s.lateMin, host: s.userId === r.hostUserId,
  });
  const ride = (r: RideRow, mine: boolean): rules.Ride => {
    const people = inIt(r);
    const miles = placeOf(tenantId, r.place)?.miles ?? 0;
    return {
      id: r.id, kind: r.kind as rules.RideKind, place: r.place, spot: r.spot, leavesAt: r.leavesAt.toISOString(), people: people.map(rider(r)),
      left: Math.max(0, r.seats - people.length), gas: r.kind === 'drive' ? rules.gasShare(miles, people.length + (mine ? 0 : 1)) : null, openTo: r.openTo as rules.OpenTo,
    };
  };
  const mySeat = (r: RideRow): RideSeatRow | undefined => r.riders.find((s) => s.userId === userId && (s.status === 'in' || s.status === 'asked'));

  const known = input.driver === null ? around.rides.filter((r) => r.kind === 'uber' || mySeat(r)) : around.rides;
  const open = known.filter((r) =>
    !mySeat(r) && r.leavesAt > now && inIt(r).length < r.seats && inIt(r).some((s) => s.userId === r.hostUserId)
    && !around.out.has(r.hostUserId) && !inIt(r).some((s) => around.blocked.has(s.userId))
    && !r.riders.some((s) => s.userId === userId && s.status === 'refused')
    && (r.openTo === 'campus' || around.friends.has(r.hostUserId) || around.crew.has(r.hostUserId)));
  const mine = known.flatMap((r): rules.MyRide[] => {
    const seat = mySeat(r);
    if (!seat) return [];
    const [inside, host, people] = [seat.status === 'in', r.hostUserId === userId, inIt(r)];
    return [{
      ...ride(r, inside), mine: inside ? 'in' : 'asked', host, number: inside ? r.number : null, car: inside ? (r.car as rules.Car | null) : null,
      asks: host ? r.riders.filter((s) => s.status === 'asked' && cards.has(s.userId)).map(rider(r)) : [],
      hereOpen: inside && rules.hereOpen(r.leavesAt, now), canGo: inside && rules.canGo(people.map((s) => ({ here: s.hereAt !== null })), r.leavesAt, now),
      alone: inside && rules.stillAlone(people.length, r.leavesAt, now),
    }];
  });
  return {
    zone: input.zone, places: placesOf(tenantId).map(({ id, name, short }) => ({ id, name, short, rides: open.filter((r) => r.place === id).length })), spots: spotsOf(tenantId),
    mine, open: missing === null ? open.map((r) => ride(r, false)) : [], missing, driver: input.driver,
  };
}

/** The timed pass: cars and old rides are deleted on their day, switched off or not. Once an hour is plenty. */
export function createRidesSweep(platform: Platform): () => Promise<void> {
  let sweptAt = Number.NEGATIVE_INFINITY;
  return async () => {
    const now = platform.now();
    if (now.getTime() - sweptAt < 3_600_000) return;
    await platform.repo.rides.sweep(now);
    sweptAt = now.getTime();
  };
}

export function makeRidesRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('rides', 120, 60) };
  const write = { preHandler: platform.limit('ride-seat', 40, 60) };
  const put = { preHandler: platform.limit('ride-post', 10, 3600) };
  const tell = { preHandler: platform.limit('report-content', 20, 3600) };

  /** What stands between this player and a ride. Asked again on every write. */
  async function missing(userId: string): Promise<rules.Missing | null> {
    const [standing, row, out, missed] = await Promise.all([ageStanding(platform, userId), repo.accounts.get(userId), repo.rides.isOut(userId), repo.rides.missed(userId, platform.now())]);
    if (standing === 'minor') return 'minor';
    if (out) return 'paused';
    if (missed >= rules.MISSED.rides) return 'missed';
    if (standing !== 'player') return 'age';
    return row?.phoneVerified ? null : 'phone';
  }

  async function driverOf(userId: string): Promise<rules.RidesResponse['driver']> {
    if (!campusPartEnabled('drivers')) return null;
    const at = await repo.rides.confirmedAt(userId, rules.WORDS);
    const until = at && new Date(at.getTime() + rules.CONFIRM_DAYS * DAY_MS);
    return until && until > platform.now() ? { confirmed: true, until: until.toISOString() } : { confirmed: false, until: null };
  }

  async function page(account: domain.Account): Promise<rules.RidesResponse> {
    const { tenantId, userId } = account;
    const now = platform.now();
    const [around, friends, lacks, driver] = await Promise.all([repo.rides.around(tenantId, userId, now), repo.social.friendIds(tenantId, userId), missing(userId), driverOf(userId)]);
    const people = [...new Set(around.rides.flatMap((r) => r.riders.map((s) => s.userId)))];
    const [cards, turnedUp] = await Promise.all([repo.accounts.cards(people), repo.rides.turnedUp(people, now)]);
    return ridesView({ ...around, friends: new Set(friends) }, { tenantId, zone: campusZone(tenantId), userId, now, cards, turnedUp, missing: lacks, driver });
  }

  return async (app) => {
    /** The signed-in player at a campus with rides, or an answer already sent. */
    const ready = (request: FastifyRequest, reply: FastifyReply): domain.Account | null => {
      const account = requireAccount(request, reply);
      if (!account) return null;
      if (campusPartEnabled('rides') && placesOf(account.tenantId).length > 0) return account;
      void fail(reply, request, 404, 'NOT_FOUND', 'Ride share isn’t open.');
      return null;
    };
    const invalid = (reply: FastifyReply, request: FastifyRequest, why: string) => fail(reply, request, 422, 'VALIDATION_ERROR', why);
    const answer = async (reply: FastifyReply, request: FastifyRequest, account: domain.Account, result: RideResult) => {
      if (result !== 'ok') return fail(reply, request, REFUSED[result][0], REFUSED[result][0] === 404 ? 'NOT_FOUND' : 'CONFLICT', REFUSED[result][1], { reason: result });
      noStore(reply);
      return reply.send(await page(account));
    };
    const lacking = (reply: FastifyReply, request: FastifyRequest, why: rules.Missing) => fail(reply, request, 403, 'FORBIDDEN', MISSING[why], { reason: why });
    const nameOf = async (userId: string): Promise<string> => (await repo.accounts.get(userId))?.handle ?? '';

    app.get('/api/v1/rides', read, async (request, reply) => {
      const account = ready(request, reply);
      return account ? answer(reply, request, account, 'ok') : reply;
    });

    app.put('/api/v1/rides/driver', write, async (request, reply) => {
      const account = ready(request, reply);
      if (!account) return reply;
      if (!campusPartEnabled('drivers')) return fail(reply, request, 404, 'NOT_FOUND', 'Student drivers aren’t open.');
      const input = body(request);
      const why = await missing(account.userId);
      if (why) return lacking(reply, request, why);
      // A page left open over a change of wording said yes to other words.
      if (input['words'] !== rules.WORDS) return fail(reply, request, 409, 'CONFLICT', 'The list changed. Read it again.', { reason: 'words' });
      if (!rules.confirmsAll(input['yes'])) return invalid(reply, request, 'Driving needs a yes to all four.');
      await repo.rides.confirm(account.userId, rules.WORDS, platform.now());
      return answer(reply, request, account, 'ok');
    });

    app.post('/api/v1/rides', put, async (request, reply) => {
      const account = ready(request, reply);
      if (!account) return reply;
      const { tenantId, userId } = account;
      const input = body(request);
      const [kind, now, zone] = [input['kind'], platform.now(), campusZone(tenantId)];
      const [place, spot, leavesAt, seats] = [placeOf(tenantId, input['place']), spotOf(tenantId, input['spot']), onCampusClock(input['at'], zone), input['seats']];
      if (!rules.isRideKind(kind)) return invalid(reply, request, 'kind is uber or drive.');
      if (kind === 'drive' && !campusPartEnabled('drivers')) return fail(reply, request, 404, 'NOT_FOUND', 'Student drivers aren’t open.');
      if (!place) return invalid(reply, request, 'Pick where you’re going.');
      if (!spot) return invalid(reply, request, 'Pick where you meet.');
      if (!leavesAt) return invalid(reply, request, 'Pick a day and a time.');
      const { min, max } = rules.PEOPLE[kind];
      if (typeof seats !== 'number' || !Number.isInteger(seats) || seats < min || seats > max) return invalid(reply, request, `That ride holds ${min} to ${max} people.`);
      const wrong = rules.whyNot(kind, leavesAt, now, zone);
      if (wrong) return invalid(reply, request, wrong);
      const openTo = kind === 'uber' ? 'campus' : input['openTo'];
      if (!rules.isOpenTo(openTo)) return invalid(reply, request, 'Pick who can ask.');
      const car = kind === 'drive' ? rules.readCar(input['car']) : null;
      if (kind === 'drive' && !car) return invalid(reply, request, 'Add your car’s color, model and plate.');
      if (car && rejectName(car.model) === 'blocked') return invalid(reply, request, 'That wording is not allowed.');
      const why = await missing(userId);
      if (why) return lacking(reply, request, why);
      if (kind === 'drive' && !(await driverOf(userId))?.confirmed) return fail(reply, request, 403, 'FORBIDDEN', 'Say yes to the driver’s list first.', { reason: 'confirm' });
      const day = new Date(`${contracts.localDay(leavesAt, zone)}T00:00:00Z`);
      const result = await repo.rides.post({
        tenantId, userId, kind, place: place.id, spot: spot.id, leavesAt, seats, openTo, car, now, roll: () => randomInt(1_000_000) / 1_000_000,
        day: [campusMidnight(day, zone), campusMidnight(new Date(day.getTime() + DAY_MS), zone)],
      });
      return answer(reply, request, account, result);
    });

    app.post('/api/v1/rides/:id/seat', write, async (request, reply) => {
      const account = ready(request, reply);
      if (!account) return reply;
      const why = await missing(account.userId);
      if (why) return lacking(reply, request, why);
      const rideId = param(request, 'id');
      const words = body(request)['words'];
      // Asking a student driver takes a yes to the warning, as it is worded now.
      const ride = (await repo.rides.around(account.tenantId, account.userId, platform.now())).rides.find((r) => r.id === rideId);
      if (ride?.kind === 'drive' && words !== rules.WORDS) return fail(reply, request, 409, 'CONFLICT', rules.WARNING, { reason: 'warning', words: rules.WORDS });
      const result = await repo.rides.join({
        tenantId: account.tenantId, userId: account.userId, handle: await nameOf(account.userId), rideId, words: ride?.kind === 'drive' ? rules.WORDS : null, drivers: campusPartEnabled('drivers'), now: platform.now(),
      });
      return answer(reply, request, account, result);
    });

    app.delete('/api/v1/rides/:id/seat', write, async (request, reply) => {
      const account = ready(request, reply);
      if (!account) return reply;
      return answer(reply, request, account, await repo.rides.leave({ tenantId: account.tenantId, userId: account.userId, handle: await nameOf(account.userId), rideId: param(request, 'id'), now: platform.now() }));
    });

    app.put('/api/v1/rides/:id/seats/:handle', write, async (request, reply) => {
      const account = ready(request, reply);
      if (!account) return reply;
      const yes = body(request)['yes'];
      if (typeof yes !== 'boolean') return invalid(reply, request, 'yes is true or false.');
      const rider = await repo.accounts.findByHandle(account.tenantId, param(request, 'handle'));
      return answer(reply, request, account, rider
        ? await repo.rides.answer({ tenantId: account.tenantId, userId: account.userId, handle: await nameOf(account.userId), rideId: param(request, 'id'), riderId: rider.userId, yes, now: platform.now() })
        : 'not_found');
    });

    app.put('/api/v1/rides/:id/here', write, async (request, reply) => {
      const account = ready(request, reply);
      if (!account) return reply;
      const late = body(request)['late'] ?? null;
      if (late !== null && !(rules.LATE_MINUTES as readonly unknown[]).includes(late)) return invalid(reply, request, 'late is 5 or 10.');
      return answer(reply, request, account, await repo.rides.tap({ tenantId: account.tenantId, userId: account.userId, handle: await nameOf(account.userId), rideId: param(request, 'id'), late: late as number | null, now: platform.now() }));
    });

    app.post('/api/v1/rides/:id/report', tell, async (request, reply) => {
      const account = ready(request, reply);
      if (!account) return reply;
      const input = body(request);
      const reason = input['reason'] as contracts.ReportReason;
      if (!REASONS.includes(reason)) return invalid(reply, request, 'A report needs { handle, reason }.');
      const who = typeof input['handle'] === 'string' ? await repo.accounts.findByHandle(account.tenantId, input['handle']) : null;
      if (!who || who.userId === account.userId) return fail(reply, request, 404, 'NOT_FOUND', 'Nobody by that name is in this ride.');
      const now = platform.now();
      if (!(await repo.rides.report({ tenantId: account.tenantId, userId: account.userId, rideId: param(request, 'id'), reportedId: who.userId, reason, note: cleanText(input['note'], 500), now }))) return fail(reply, request, 404, 'NOT_FOUND', 'Nobody by that name is in this ride.');
      await repo.social.block(account.tenantId, account.userId, who.userId, now);
      return answer(reply, request, account, 'ok');
    });
  };
}
