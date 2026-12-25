// apps/api — Blackout (docs/BLACKOUT.md), the launch week's event: every hall starts dark, and the
// people who show up light it. The halls and the first day come from the campus's config; the counts
// are read from accounts (the first night) and active days (the others), so nothing has to be written
// when somebody plays. Nobody owns a window, and a window has no value: this file pays nothing.
//
// Off until an operator enables it (@quad/config `blackoutEnabled`): every route then answers 404.
import type { FastifyPluginAsync } from 'fastify';
import { blackout as rules, platform as core } from '@quad/core';
import { getTenantById, getTenantBySlug, universityName } from '@quad/config';
import { blackoutEnabled, blackoutFirstDay } from '@quad/config/games';
import type { Platform } from './platform.js';
import { body, fail, noStore, query, requireAccount } from './http.js';
import { campusZone } from './streaks.js';

/** How long after the last midnight the result is kept for good: a play just before it is still being written. */
const SETTLE_AFTER_MS = 10 * 60_000;

interface Setup {
  readonly campus: string;
  readonly firstDay: string;
  readonly zones: ReadonlyArray<{ readonly zone: string; readonly name: string; readonly halls: readonly rules.HallConfig[] }>;
}

/** The event as this campus is set up for it; null when it is off, or the campus has none. */
export function blackoutAt(tenantId: string): Setup | null {
  if (!blackoutEnabled()) return null;
  const campus = getTenantById(tenantId as Parameters<typeof getTenantById>[0]);
  const launch = campus?.launch;
  if (!campus || !launch?.blackout) return null;
  const zones = launch.chalk.map((z) => ({ zone: z.path, name: z.name, halls: (launch.blackout ?? []).filter((h) => h.zone === z.path) })).filter((z) => z.halls.length > 0);
  return zones.length > 0 ? { campus: universityName(campus), firstDay: blackoutFirstDay() ?? launch.day, zones } : null;
}

export type Blackout = ReturnType<typeof createBlackout>;

export function createBlackout(platform: Platform) {
  const { repo } = platform;

  /** The event for one reader, and when its result was kept for good; null where there is none. `userId` is null for a visitor. */
  async function state(tenantId: string, userId: string | null): Promise<{ readonly view: rules.BlackoutView; readonly settledAt: Date | null } | null> {
    const setup = blackoutAt(tenantId);
    if (!setup) return null;
    const now = platform.now();
    const clock = campusZone(tenantId);
    const phase = rules.phaseOn(setup.firstDay, core.localDay(now, clock));
    const endsAt = core.dayStarts(core.addDays(phase.day, 1), clock);
    const names = setup.zones.map((z) => z.zone);
    const input = { tenantId, firstDay: setup.firstDay, day: phase.day, firstNight: phase.night === 1, endsAt, zones: names };

    const kept = phase.state === 'over' ? await repo.blackout.result(tenantId, setup.firstDay) : null;
    let settledAt = kept?.settledAt ?? null;
    let players: Readonly<Record<string, number>> = kept?.result.players ?? {};
    let winners = kept?.result.winners ?? [];
    if (phase.state !== 'soon' && !kept) {
      players = await repo.blackout.night(input);
      if (phase.state === 'over') {
        winners = rules.winnersOf(players);
        if (now.getTime() >= endsAt.getTime() + SETTLE_AFTER_MS) {
          const done = await repo.blackout.settle(tenantId, setup.firstDay, { players, winners }, now);
          ({ players, winners } = done.result);
          settledAt = done.settledAt;
        }
      }
    }

    // When this answer stops being the last word: the next midnight, or the moment the result is kept.
    const at = phase.state === 'soon' ? core.dayStarts(setup.firstDay, clock) : phase.state === 'on' ? endsAt : settledAt ? null : new Date(endsAt.getTime() + SETTLE_AFTER_MS);

    let mine: rules.Mine | undefined;
    if (userId) {
      const me = await repo.blackout.player(input, userId);
      const lit = phase.state !== 'soon' && me.rank !== null;
      const halls = setup.zones.find((z) => z.zone === me.zone)?.halls ?? [];
      mine = { zone: me.zone, picked: me.picked, lit, spot: lit && me.rank !== null ? rules.spotOf(halls, me.rank) : null };
    }
    const view: rules.BlackoutView = {
      state: phase.state, campus: setup.campus, day: phase.day, night: phase.night, nights: rules.NIGHTS,
      ...(at ? { at: at.toISOString() } : {}),
      sides: setup.zones.map((z) => ({ zone: z.zone, name: z.name, players: players[z.zone] ?? 0, halls: rules.fill(z.halls, players[z.zone] ?? 0) })),
      winners,
      ...(mine ? { mine } : {}),
    };
    return { view, settledAt };
  }

  return { state };
}

export function makeBlackoutRoutes(platform: Platform, event: Blackout): FastifyPluginAsync {
  const read = { preHandler: platform.limit('blackout', 240, 60) };
  const pick = { preHandler: platform.limit('blackout-side', 20, 60) };
  const CLOSED = "Blackout isn't on there.";

  return async (app) => {
    app.get('/api/v1/blackout', read, async (request, reply) => {
      const asked = query(request)['campus'];
      const named = typeof asked === 'string' ? getTenantBySlug(asked) : undefined;
      const tenantId = request.account?.tenantId ?? request.tenant?.id ?? (named?.status === 'active' ? named.id : undefined);
      const found = tenantId ? await event.state(tenantId, request.account?.userId ?? null) : null;
      if (!found) return fail(reply, request, 404, 'NOT_FOUND', CLOSED);
      noStore(reply);
      return reply.send(found.view);
    });

    app.post('/api/v1/blackout/side', pick, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const setup = blackoutAt(account.tenantId);
      if (!setup) return fail(reply, request, 404, 'NOT_FOUND', CLOSED);
      const zone = body(request)['zone'];
      if (typeof zone !== 'string' || !setup.zones.some((z) => z.zone === zone)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'zone is one of the sides.');
      const now = platform.now();
      if (rules.phaseOn(setup.firstDay, core.localDay(now, campusZone(account.tenantId))).state === 'over') return fail(reply, request, 409, 'CONFLICT', 'Blackout is over.', { reason: 'over' });
      if (!(await platform.repo.blackout.pick({ tenantId: account.tenantId, firstDay: setup.firstDay, userId: account.userId, zone, now }))) {
        return fail(reply, request, 409, 'CONFLICT', 'You already picked a side.', { reason: 'picked' });
      }
      const found = await event.state(account.tenantId, account.userId);
      if (!found) return fail(reply, request, 404, 'NOT_FOUND', CLOSED);
      noStore(reply);
      return reply.send(found.view);
    });
  };
}
