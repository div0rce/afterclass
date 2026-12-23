// apps/api — the hit bar (docs/HIT_BAR.md): the eleven numbers the launch is judged on, each against
// its hit and worry levels, and the chalk addresses and drop spots behind two of them.
//
//   GET /api/v1/staff/bar   admins see their own campus; the operator picks one (?campus=<id>)
//
// Every number is a count of stored rows or day counters. No player is named or keyed in the answer.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts } from '@quad/core';
import { loadGames } from '@quad/config/games';
import { listTenants } from '@quad/config';
import type { Platform } from './platform.js';
import { campusMidnight, noStore, query, requireStaff } from './http.js';
import { campusZone } from './streaks.js';

/** Plays before the launch are read this far back, so a player who tried it early is not a "first day" on launch day. */
const BEFORE_LAUNCH_DAYS = 60;
const asDay = (day: string): Date => new Date(`${day}T00:00:00Z`);

/** What else is counted each day, in the order the page lists it. */
const OTHER_COUNTS: ReadonlyArray<readonly [label: string, counter: readonly [string, string]]> = [
  ['Feed opened', contracts.BAR_COUNTERS.feedOpened],
  ['Caught up', contracts.BAR_COUNTERS.caughtUp],
  ['Daily started', contracts.BAR_COUNTERS.dailyStarted],
  ['Daily finished', contracts.BAR_COUNTERS.dailyFinished],
  ['Share tapped', contracts.BAR_COUNTERS.shared],
  ['Item placed', contracts.BAR_COUNTERS.itemPlaced],
  ['Room visited', contracts.BAR_COUNTERS.roomVisited],
  ['Drop claimed', contracts.BAR_COUNTERS.dropClaimed],
  ['Installed', contracts.BAR_COUNTERS.installed],
  ['Push turned on', contracts.BAR_COUNTERS.pushOn],
];

export function makeBarRoutes(platform: Platform): FastifyPluginAsync {
  const { repo } = platform;
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };

  return async (app) => {
    app.get('/api/v1/staff/bar', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const all = await repo.growth.campuses();
      // An admin sees their own campus whatever they ask for; only the operator picks another.
      const operator = account.role === 'operator';
      const asked = operator ? (query(request)['campus'] ?? account.tenantId) : account.tenantId;
      const campus = all.find((c) => c.id === asked) ?? null;
      const tenant = listTenants().find((t) => t.id === campus?.id);
      const now = platform.now();
      const zone = campus ? campusZone(campus.id) : 'UTC';
      const today = contracts.localDay(now, zone);
      const base = { campus, campuses: operator ? all : [], today };
      noStore(reply);
      if (!campus || !tenant?.launch) {
        return reply.send({ ...base, launch: null, measures: [], counts: [], zones: [], season: null, shops: [] } satisfies contracts.StaffBarResponse);
      }
      const { launch } = tenant;
      const season = contracts.barSeason(launch.day, today);
      const weeks = contracts.releaseWeeks(loadGames().flatMap((g) => (g.releaseAt === null ? [] : [{ week: g.week, releaseAt: new Date(g.releaseAt) }]))).filter((w) => w.start >= campusMidnight(asDay(launch.day), zone));
      // An account's sign-up time is UTC and the launch day is the campus's: a day early covers the gap.
      const since = contracts.addDays(launch.day, -1);
      const [active, counters, visits, signups, firstPlays, shops] = await Promise.all([
        repo.growth.activeDays(contracts.addDays(launch.day, -BEFORE_LAUNCH_DAYS), campus.id),
        repo.growth.daily(launch.day, campus.id, null),
        // Visits are counted before anyone has a campus, so a zone's arrivals are read from every campus's count.
        repo.growth.daily(since, '', 'visit'),
        repo.growth.signups(since, campus.id),
        repo.growth.firstPlays(campus.id),
        repo.growth.shopClaims(campus.id, campusMidnight(asDay(season.from), zone), campusMidnight(asDay(contracts.addDays(season.to, 1)), zone)),
      ]);
      const measures = contracts.hitBar({ now, zone, launch, active, releases: contracts.releaseReturns(active, weeks, now), counters, signups, firstPlays, shops });
      const total = ([metric, key]: readonly [string, string]): number => counters.filter((c) => c.metric === metric && c.key === key).reduce((sum, c) => sum + c.n, 0);
      const zones = launch.chalk.map((z): contracts.BarZone => {
        const tag = contracts.encodeTags({ source: contracts.CHALK_SOURCE, medium: contracts.CHALK_MEDIUM, campaign: z.path });
        const arrived = signups.filter((s) => s.source === contracts.CHALK_SOURCE && s.campaign === z.path);
        return {
          path: z.path, name: z.name,
          visits: visits.filter((v) => v.key === tag).reduce((sum, v) => sum + v.n, 0),
          signups: arrived.length,
          played: arrived.filter((s) => s.firstPlayAt !== null).length,
        };
      });
      return reply.send({
        ...base,
        launch: { day: launch.day, readDay: launch.readDay },
        measures,
        counts: OTHER_COUNTS.map(([label, counter]) => ({ label, n: total(counter) })),
        zones,
        season,
        shops,
      } satisfies contracts.StaffBarResponse);
    });
  };
}
