// apps/api — the Rides tab's buses (docs/BUSES.md, docs/API.md).
//
//   GET    /api/v1/buses                the map: stops, lines, places. Kept by the app until `version` changes
//   GET    /api/v1/buses/now            the whole screen: ways there, next buses, every bus. `at` is stops and seconds on foot
//   GET    /api/v1/buses/glance         the one line a widget shows
//   POST   /api/v1/buses/breaks         this bus is on break, or the one at this stop that nothing tracks
//   GET    /api/v1/buses/classes        the player's own schedule; PUT keeps one, DELETE forgets it
//   POST   /api/v1/buses/classes/read   read a schedule out of text or a calendar file; nothing is kept
//   POST   /api/v1/buses/rides          on a bus: start sharing where it is. /:id/points and DELETE /:id after that
//   GET    /api/v1/buses/map            friends on the map. PUT goes on it, POST /spot moves, DELETE leaves
//   POST   /api/v1/buses/eta            a link that says when they get there. PUT moves the time, DELETE ends it
//   GET    /api/v1/buses/eta/:code      that link, for anyone who has it
//   GET    /api/v1/buses/score          staff: how good the guesses were
//
// A phone works out its nearest stops and its spot by itself, so where somebody is standing is never sent. The one
// thing that is sent is where the bus is, by a rider who chose to, and that is a bus's place and nobody's name.
import { randomBytes } from 'node:crypto';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts, transit as t, type domain } from '@quad/core';
import { campusCalendar, currentAcademicTerm, getTenantBySlug, listTenants } from '@quad/config';
import { busSource, networkOf, type BusSource } from '@quad/config/transit';
import type { Platform } from '../platform.js';
import { body, cardsOf, fail, noStore, packed, param, query, requireAccount, requireStaff } from '../http.js';
import { campusZone } from '../streaks.js';
import { makeCampus, POINTS_MAX, type Campus, type Point } from './campus.js';
import { ask, type Fetch } from './source.js';
import { destination, etaNow, etaTrip, glanceView, networkView, nowView, type Ask } from './views.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const AT_MAX = 8;
const WALK_MAX_S = 3600;
const ONLY_MAX = 50;
/** A friend last heard from longer ago than this is no longer shown. */
const SPOT_KEEP_MS = 30 * MIN;
const ETA_MAX_MS = 3 * HOUR;
/** An arrival link answers this long after they are there, and is then deleted. */
const ETA_AFTER_MS = HOUR;
/** The night ends here, so "until tonight" said at 1 AM is this night. */
const NIGHT_ENDS_MIN = 3 * 60;
/** With no term on the calendar a schedule is kept this long. */
const TERM_DAYS = 120;
/** A break this close to the next term is when its schedules come in. */
const COMING_MS = 45 * 24 * HOUR;
const TEXT_MAX = 200 * 1024;

export interface Buses {
  readonly of: (tenantId: string | undefined) => Campus | null;
  /** Move every campus on by one look. The listener calls it every ten seconds. */
  readonly tick: () => Promise<void>;
  readonly sweep: () => Promise<void>;
  readonly store: () => Promise<void>;
}

/** The buses of every campus that has them switched on. `sourceOf` and `get` are given by tests. */
export function createBuses(platform: Platform, sourceOf: (tenantId: string) => BusSource | null = (id) => busSource(id), get: Fetch = ask): Buses {
  const campuses = new Map<string, Campus>();
  for (const tenant of listTenants()) {
    const source = tenant.status === 'active' ? sourceOf(tenant.id) : null;
    const net = networkOf(tenant.id);
    if (!source || !net) continue;
    const zone = campusZone(tenant.id);
    campuses.set(tenant.id, makeCampus({
      tenantId: tenant.id, zone, source, net, repo: platform.repo.buses, fetch: get, warn: platform.warn,
      termAt: (now) => {
        const calendar = campusCalendar(tenant.id);
        return (calendar && contracts.termPhase(calendar, now).phase) ?? 'none';
      },
      skyAt: (now) => {
        const { weather } = platform.weather.at(tenant.place?.station, new Date(now));
        return weather === 'rain' || weather === 'snow' ? weather : '';
      },
    }));
  }
  const all = async (run: (c: Campus, now: number) => Promise<void>): Promise<void> => {
    await Promise.all([...campuses.values()].map((c) => run(c, platform.now().getTime())));
  };
  let sweptAt = Number.NEGATIVE_INFINITY;
  return {
    of: (tenantId) => (tenantId ? (campuses.get(tenantId) ?? null) : null),
    tick: () => all(async (c, now) => {
      await c.tick(now);
      await c.store(now);
    }),
    store: () => all((c, now) => c.store(now, true)),
    // It runs with the tab off too: what was kept before is still deleted when it was said to be.
    async sweep() {
      const now = platform.now();
      if (now.getTime() - sweptAt < 5 * MIN) return;
      // The day it still is somewhere on campus time; a schedule is never deleted a day early.
      await platform.repo.buses.sweep({ today: new Date(now.getTime() - 12 * HOUR).toISOString().slice(0, 10), now, etaBefore: new Date(now.getTime() - ETA_AFTER_MS) });
      sweptAt = now.getTime();
    },
  };
}

/** The last day a schedule is kept: the one before the next term starts. One sent over a break is for the term to come. */
function keptUntil(tenantId: string, zone: string, now: number): string {
  const calendar = campusCalendar(tenantId);
  let term = currentAcademicTerm(tenantId, now);
  if (term && calendar && contracts.termPhase(calendar, now).phase === 'break' && term.endsAt - now < COMING_MS) term = currentAcademicTerm(tenantId, term.endsAt) ?? term;
  return t.localOf(term ? term.endsAt - 1 : now + TERM_DAYS * 24 * HOUR, zone).day;
}

/** "casc:240,yard:600": the stops nearby and the seconds to walk to each. Null when it is not that. */
function readFeet(raw: string | undefined, w: t.World): t.Foot[] | null {
  if (!raw) return [];
  const parts = raw.split(',');
  if (parts.length > AT_MAX) return null;
  const out: t.Foot[] = [];
  for (const part of parts) {
    const cut = part.lastIndexOf(':');
    const secs = Number(part.slice(cut + 1));
    if (cut < 1 || !Number.isInteger(secs) || secs < 0 || secs > WALK_MAX_S) return null;
    // A stop that went with the last schedule is passed over: the app asks for the new map when it sees `net`.
    const stop = part.slice(0, cut);
    if (w.stops.has(stop)) out.push({ stop, secs });
  }
  return out;
}

function readPoints(raw: unknown, now: number): Point[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > POINTS_MAX) return null;
  const out: Point[] = [];
  for (const p of raw as readonly Record<string, unknown>[]) {
    const [lat, lon, at, heading] = [p?.['lat'], p?.['lon'], p?.['at'], p?.['heading']];
    const seen = typeof at === 'string' ? Date.parse(at) : Number.NaN;
    if (typeof lat !== 'number' || typeof lon !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !Number.isFinite(seen)) return null;
    // A phone's clock can be a little ahead. One sent late, out of a tunnel, is still worth having for a few minutes.
    if (seen < now - 4 * MIN || seen > now + 5000) continue;
    out.push({ at: [lat, lon], seen: Math.min(seen, now), ...(typeof heading === 'number' && heading >= 0 && heading < 360 ? { heading } : {}) });
  }
  return out;
}

export function makeBusRoutes(platform: Platform, buses: Buses): FastifyPluginAsync {
  const { repo } = platform;
  const read = { preHandler: platform.limit('buses', 120, 60) };
  const glance = { preHandler: platform.limit('buses-glance', 60, 60) };
  const report = { preHandler: platform.limit('bus-breaks', 10, 3600) };
  const write = { preHandler: platform.limit('buses-write', 60, 3600) };
  const start = { preHandler: platform.limit('bus-rides', 30, 3600) };
  const points = { preHandler: platform.limit('bus-points', 40, 60) };
  const spot = { preHandler: platform.limit('map-spot', 60, 600) };
  const open = { preHandler: platform.limit('eta-open', 120, 60, 'ip') };
  const now = (): number => platform.now().getTime();

  const off = (request: FastifyRequest, reply: FastifyReply): null => {
    void fail(reply, request, 404, 'NOT_FOUND', 'There are no buses here yet.');
    return null;
  };
  /** The buses of the reader's campus, or a 404 already sent. Anyone may look at a bus. */
  const here = (request: FastifyRequest, reply: FastifyReply): Campus | null => {
    const asked = query(request)['campus'];
    return buses.of(request.account?.tenantId ?? request.tenant?.id ?? (asked ? getTenantBySlug(asked)?.id : undefined)) ?? off(request, reply);
  };
  const mine = (request: FastifyRequest, reply: FastifyReply): { account: domain.Account; campus: Campus } | null => {
    const account = requireAccount(request, reply);
    if (!account) return null;
    noStore(reply);
    const campus = buses.of(account.tenantId) ?? off(request, reply);
    return campus && { account, campus };
  };
  const today = (c: Campus): string => t.localOf(now(), c.zone).day;
  const wrong = (request: FastifyRequest, reply: FastifyReply, message: string): FastifyReply => fail(reply, request, 422, 'VALIDATION_ERROR', message);

  /** What is being asked: the stops nearby, where to, and the student's classes when nowhere is named. */
  async function asking(request: FastifyRequest, reply: FastifyReply, c: Campus): Promise<Ask | null> {
    const q = query(request);
    const from = readFeet(q['at'], c.world());
    if (!from) {
      void wrong(request, reply, 'at is a list of stops, each with the seconds it takes to walk there.');
      return null;
    }
    const to = q['to'] ?? null;
    const classes = !to && request.account ? ((await repo.buses.classes(request.account.userId, today(c)))?.classes ?? []) : [];
    return { from, to, classes };
  }

  return async (app) => {
    app.addHook('onSend', packed);

    app.get('/api/v1/buses', read, async (request, reply) => {
      const campus = here(request, reply);
      if (!campus) return reply;
      await campus.outlook(now());
      void reply.header('Cache-Control', 'private, max-age=300');
      return reply.send(networkView(campus));
    });

    app.get('/api/v1/buses/now', read, async (request, reply) => {
      const campus = here(request, reply);
      if (!campus) return reply;
      noStore(reply);
      const o = await campus.outlook(now());
      const asked = await asking(request, reply, campus);
      if (!asked) return reply;
      return reply.send(nowView(campus, o, asked) satisfies t.NowView);
    });

    app.get('/api/v1/buses/glance', glance, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      noStore(reply);
      const campus = buses.of(account.tenantId);
      if (!campus) return reply.send({ state: 'off', leaveAt: null, line: null, stop: '', to: '', arriveAt: null, staleAt: new Date(now() + 6 * HOUR).toISOString(), say: '' } satisfies t.GlanceView);
      const o = await campus.outlook(now());
      const asked = await asking(request, reply, campus);
      if (!asked) return reply;
      return reply.send(glanceView(campus, o, asked));
    });

    app.post('/api/v1/buses/breaks', report, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      const { bus: id, line, stop } = body(request);
      const o = await at.campus.outlook(now());
      const w = o.world;
      const bus = typeof id === 'string' ? w.buses.get(id) : undefined;
      if (typeof id === 'string') {
        if (!bus || !t.shown(bus, o.now)) return fail(reply, request, 404, 'NOT_FOUND', "That bus isn't on the map any more.");
        // The bus itself is the witness: one that is driving is not on break, whoever says so.
        if (now() - bus.rest.since < t.REPORT_STILL_MS) return fail(reply, request, 409, 'CONFLICT', "It's still moving. Try again once it has stood a minute.", { reason: 'moving' });
        w.breaks.set(bus.id, { reportedAt: now() });
      } else {
        if (typeof line !== 'string' || typeof stop !== 'string') return wrong(request, reply, 'Say which bus, or which line at which stop.');
        // Where every bus is seen, one that nobody sees is not there.
        if (w.whole) return fail(reply, request, 409, 'CONFLICT', 'Tap the bus on the map.', { reason: 'tracked' });
        if (!t.sayBreak(w, line, stop, now())) return wrong(request, reply, "That bus doesn't go from there.");
      }
      at.campus.changed();
      return reply.status(204).send();
    });

    app.get('/api/v1/buses/classes', read, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      const kept = await repo.buses.classes(at.account.userId, today(at.campus));
      return reply.send((kept ?? { classes: [], until: null }) satisfies t.ClassesView);
    });

    app.put('/api/v1/buses/classes', write, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      const classes = t.cleanMeetings(body(request)['classes'], at.campus.world().net.places);
      if (!classes) return wrong(request, reply, 'Each class needs a name, its days and when it starts and ends.');
      const until = keptUntil(at.account.tenantId, at.campus.zone, now());
      await repo.buses.saveClasses(at.account.userId, classes, until);
      return reply.send({ classes, until } satisfies t.ClassesView);
    });

    app.delete('/api/v1/buses/classes', write, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      await repo.buses.forgetClasses(at.account.userId);
      return reply.send({ classes: [], until: null } satisfies t.ClassesView);
    });

    app.post('/api/v1/buses/classes/read', { ...write, bodyLimit: TEXT_MAX + 1024 }, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      const text = body(request)['text'];
      if (typeof text !== 'string' || text.length > TEXT_MAX) return wrong(request, reply, 'text is the schedule as text, or a calendar file.');
      const { places } = at.campus.world().net;
      const classes = text.includes('BEGIN:VCALENDAR') ? t.readIcs(text, places, (ms) => t.localOf(ms, at.campus.zone)) : t.readSchedule(text, places);
      return reply.send({ classes, until: null } satisfies t.ClassesView);
    });

    app.post('/api/v1/buses/rides', start, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      await at.campus.outlook(now());
      const line = body(request)['line'];
      const id = typeof line === 'string' ? at.campus.startRide(line, now()) : null;
      if (!id) return wrong(request, reply, 'line is the bus you are on.');
      return reply.status(201).send({ id, line: line as string, bus: null, state: 'on' } satisfies t.RideView);
    });

    app.post('/api/v1/buses/rides/:id/points', points, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      const list = readPoints(body(request)['points'], now());
      if (!list) return wrong(request, reply, 'points is a list of lat, lon and when.');
      const ride = at.campus.ridePoints(param(request, 'id'), list, now());
      // Ended by itself: the phone stops sending.
      return ride ? reply.send(ride) : fail(reply, request, 404, 'NOT_FOUND', 'That ride is over.');
    });

    app.delete('/api/v1/buses/rides/:id', start, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      at.campus.endRide(param(request, 'id'));
      return reply.status(204).send();
    });

    const friends = async ({ account }: { account: domain.Account }): Promise<t.FriendsView> => {
      const adult = await repo.buses.adult(account.userId);
      if (!adult) return { me: null, needs: 'age', friends: [] };
      const at = platform.now();
      const [me, rows] = await Promise.all([
        repo.buses.onMap(account.userId, at),
        repo.buses.friendsOnMap({ tenantId: account.tenantId, userId: account.userId, now: at, seenSince: new Date(at.getTime() - SPOT_KEEP_MS) }),
      ]);
      const cards = await repo.accounts.cards([...rows.map((r) => r.userId), ...(me?.only ?? [])]);
      return {
        needs: null,
        me: me && { until: me.until.toISOString(), only: me.only.length > 0 ? me.only.flatMap((id) => cards.get(id)?.handle ?? []) : null },
        friends: cardsOf(rows, cards).map((r) => ({ player: r.card, spot: r.spot, zone: r.zone, at: r.at.toISOString() })),
      };
    };

    app.get('/api/v1/buses/map', read, async (request, reply) => {
      const at = mine(request, reply);
      return at ? reply.send(await friends(at)) : reply;
    });

    app.put('/api/v1/buses/map', write, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      const { for: span, only } = body(request);
      if (span !== 'hour' && span !== 'tonight') return wrong(request, reply, 'for is "hour" or "tonight".');
      const all = only === undefined || only === null;
      if (!all && (!Array.isArray(only) || only.length === 0 || only.length > ONLY_MAX || !only.every((h) => typeof h === 'string'))) return wrong(request, reply, 'only is the friends who may see you.');
      if (!(await repo.buses.adult(at.account.userId))) return fail(reply, request, 409, 'CONFLICT', 'The map is for players who are 18 or older.', { reason: 'age' });
      const local = t.localOf(now(), at.campus.zone);
      const until = span === 'hour' ? now() + HOUR : t.instant(local.day, NIGHT_ENDS_MIN + (local.minute < NIGHT_ENDS_MIN ? 0 : 24 * 60), at.campus.zone);
      const ids = all ? [] : (await Promise.all((only as string[]).map((h) => repo.accounts.findByHandle(at.account.tenantId, h)))).flatMap((p) => p?.userId ?? []);
      const kept = !all && ids.length === 0 ? null : await repo.buses.joinMap({ userId: at.account.userId, tenantId: at.account.tenantId, until: new Date(until), only: ids });
      if (!kept) return wrong(request, reply, 'Pick at least one friend.');
      return reply.send(await friends(at));
    });

    app.post('/api/v1/buses/map/spot', spot, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      const { spot: id, zone } = body(request);
      const { places } = at.campus.world().net;
      const place = typeof id === 'string' ? places.find((p) => p.id === id) : undefined;
      if (!places.some((p) => p.zone === zone)) return wrong(request, reply, 'zone is a part of campus.');
      // A home is never a spot, whatever a phone sends: it is only the part of campus.
      const where = { spot: place && place.kind !== 'home' ? place.id : null, zone: place?.zone ?? (zone as string) };
      if (!(await repo.buses.moveOnMap(at.account.userId, where, platform.now()))) return fail(reply, request, 409, 'CONFLICT', "You're not on the map.", { reason: 'off' });
      return reply.status(204).send();
    });

    app.delete('/api/v1/buses/map', write, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      await repo.buses.leaveMap(at.account.userId);
      return reply.send(await friends(at));
    });

    app.post('/api/v1/buses/eta', write, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      const { at: from, to, say } = body(request);
      const o = await at.campus.outlook(now());
      const feet = typeof from === 'string' ? readFeet(from, o.world) : null;
      if (!feet || feet.length === 0 || typeof to !== 'string' || !destination(o.world, to)) return wrong(request, reply, 'Say where you are and where you are going.');
      const found = etaTrip(o, feet, to, typeof say === 'string' ? say : '');
      if (!found) return fail(reply, request, 409, 'CONFLICT', "There's no way there right now.", { reason: 'none' });
      const code = randomBytes(9).toString('base64url');
      await repo.buses.saveEta({ code, userId: at.account.userId, tenantId: at.account.tenantId, trip: found.trip, arriveAt: new Date(found.arriveAt) });
      return reply.status(201).send({ code, url: `${platform.siteUrl}/eta/${code}`, arriveAt: new Date(found.arriveAt).toISOString() } satisfies t.EtaMade);
    });

    app.put('/api/v1/buses/eta/:code', spot, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      const when = Date.parse(String(body(request)['arriveAt'] ?? ''));
      if (!Number.isFinite(when) || when < now() - MIN || when > now() + ETA_MAX_MS) return wrong(request, reply, 'arriveAt is when you get there.');
      const moved = await repo.buses.moveEta(param(request, 'code'), at.account.userId, new Date(when));
      return moved ? reply.status(204).send() : fail(reply, request, 404, 'NOT_FOUND', 'That link is over.');
    });

    app.delete('/api/v1/buses/eta', write, async (request, reply) => {
      const at = mine(request, reply);
      if (!at) return reply;
      await repo.buses.endEta(at.account.userId, platform.now());
      return reply.status(204).send();
    });

    app.get('/api/v1/buses/eta/:code', open, async (request, reply) => {
      noStore(reply);
      const row = await repo.buses.eta(param(request, 'code'));
      const card = row && (await repo.accounts.cards([row.userId])).get(row.userId);
      const campus = row && buses.of(row.tenantId);
      if (!row || !card || !campus || row.arriveAt.getTime() < now() - ETA_AFTER_MS) return fail(reply, request, 404, 'NOT_FOUND', 'That link is over.');
      const at = row.ended ? row.arriveAt.getTime() : etaNow(await campus.outlook(now()), row.trip, row.arriveAt.getTime());
      return reply.send({
        who: card.handle, look: card.look, to: row.trip.to, say: row.trip.say, signs: row.trip.signs,
        arriveAt: new Date(at).toISOString(), state: row.ended ? 'over' : at <= now() ? 'there' : 'going',
      } satisfies t.EtaView);
    });

    app.get('/api/v1/buses/score', read, async (request, reply) => {
      const account = requireStaff(request, reply);
      if (!account) return reply;
      noStore(reply);
      const since = new Date(now() - 30 * 24 * HOUR).toISOString().slice(0, 10);
      return reply.send({ days: await repo.buses.scores(account.tenantId, since) });
    });
  };
}
