// apps/api — sittings (docs/ANALYTICS.md §13.9, ADR-0032): how long a signed-in player stays, which
// pages the sitting reached, where they did something and where it ended.
//
// Nothing here writes to the database while a player plays. A sitting is held in this process's
// memory while it is open; the listener's timed pass closes the ones gone quiet for half an hour and
// stores everything closed since the last pass in one insert. If the store falls behind, sittings are
// dropped and counted as dropped: a game never waits on this.
//
//   POST /api/v1/views/left     the page left the front of the screen (tab hidden or closed), with how
//                               long it had been in front. Signed out: nothing is kept.
//   GET  /api/v1/staff/sittings the staff report: per page, sittings that reached it, the share that
//                               did something there, and the share that ended there.
//
// Open sittings live in one process. A second API process would hold its own, and a player whose
// requests alternate between two would be counted as two sittings; production runs one.
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts } from '@quad/core';
import type { NewSitting, PlatformRepository } from '@quad/db';
import type { Platform } from './platform.js';
import { body, fail, intParam, noStore, query, requireStaff } from './http.js';

/** Open sittings held at once. Past this a new player's sitting is not opened. */
export const MAX_OPEN = 20_000;
/** Closed sittings waiting for the next insert. Past this they are dropped. */
export const MAX_WAITING = 20_000;
/** Rows to one insert. */
const CHUNK = 1_000;
const PURGE_EVERY_MS = 60 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

export interface Sittings {
  /** Take one signal for a signed-in player. Never throws, never waits. */
  signal(who: { readonly userId: string; readonly tenantId: string }, signal: contracts.SittingSignal): void;
  /** The timed pass: close what has gone quiet, store what is closed, and delete what is past its keep. */
  sweep(): Promise<void>;
  /** Close every open sitting and store it: the process is stopping. */
  drain(): Promise<void>;
  /** For the metrics page and tests. */
  stats(): { readonly open: number; readonly waiting: number; readonly dropped: number };
}

export function createSittings(deps: { readonly repo: Pick<PlatformRepository, 'sittings'>; readonly now: () => Date; readonly warn: (message: string, err: unknown) => void }): Sittings {
  const open = new Map<string, { tenantId: string; sitting: contracts.OpenSitting }>();
  let waiting: NewSitting[] = [];
  let dropped = 0;
  let purgedAt = 0;
  let told = 0;

  const keep = (userId: string, tenantId: string, closed: contracts.ClosedSitting): void => {
    if (waiting.length >= MAX_WAITING) dropped += 1;
    else waiting.push({ ...closed, userId, tenantId });
  };

  function signal(who: { readonly userId: string; readonly tenantId: string }, sig: contracts.SittingSignal): void {
    const held = open.get(who.userId);
    if (!held && open.size >= MAX_OPEN) {
      dropped += 1;
      return;
    }
    const next = contracts.advanceSitting(held?.sitting ?? null, sig, deps.now().getTime());
    if (next.closed && held) keep(who.userId, held.tenantId, next.closed);
    if (next.open) open.set(who.userId, { tenantId: who.tenantId, sitting: next.open });
    else open.delete(who.userId);
  }

  // One writer at a time: the timed pass and the shutdown drain can meet, and two writers would
  // each take the same waiting rows.
  let writing: Promise<void> = Promise.resolve();
  const store = (): Promise<void> => {
    writing = writing.then(write);
    return writing;
  };

  async function write(): Promise<void> {
    while (waiting.length > 0) {
      const batch = waiting.slice(0, CHUNK);
      try {
        await deps.repo.sittings.store(batch);
      } catch (err) {
        // Kept for the next pass; the cap above bounds what a long outage can hold.
        deps.warn('sittings could not be stored', err);
        return;
      }
      waiting = waiting.slice(batch.length);
    }
  }

  async function sweep(): Promise<void> {
    const at = deps.now().getTime();
    for (const [userId, held] of open) {
      if (!contracts.sittingIsOver(held.sitting, at)) continue;
      open.delete(userId);
      keep(userId, held.tenantId, contracts.closeSitting(held.sitting));
    }
    await store();
    // Past a cap, sittings are dropped; say so once per pass in which the count grew.
    if (dropped > told) {
      deps.warn('sittings dropped at the cap', new Error(`${dropped - told} dropped since the last pass, ${dropped} in all`));
      told = dropped;
    }
    if (at - purgedAt >= PURGE_EVERY_MS) {
      purgedAt = at;
      await deps.repo.sittings.sweep(new Date(at - contracts.SITTING_KEEP_DAYS * DAY_MS));
    }
  }

  async function drain(): Promise<void> {
    for (const [userId, held] of open) keep(userId, held.tenantId, contracts.closeSitting(held.sitting));
    open.clear();
    await store();
  }

  return { signal, sweep, drain, stats: () => ({ open: open.size, waiting: waiting.length, dropped }) };
}

/**
 * What a finished request tells a sitting, read after the response is sent so it costs the player
 * nothing: a page or card was shown (`POST /api/v1/views` answered 204), or one of the things a
 * sitting counts was done (a route on `DID_ROUTES` answered 2xx).
 */
export function sittingSignalOf(request: FastifyRequest, reply: FastifyReply): contracts.SittingSignal | null {
  if (reply.statusCode < 200 || reply.statusCode >= 300) return null;
  const route = request.routeOptions.url ?? '';
  if (request.method === 'POST' && route === '/api/v1/views') {
    const surface = typeof request.body === 'object' && request.body !== null ? (request.body as Record<string, unknown>)['surface'] : undefined;
    return contracts.isViewSurface(surface) ? { kind: 'view', surface } : null;
  }
  const done = contracts.didOf(request.method, route, request.body);
  return done ? { kind: 'did', surface: done.surface, did: done.did } : null;
}

export function makeSittingsRoutes(platform: Platform, sittings: Sittings): FastifyPluginAsync {
  // Per address: a page sends one each time it leaves the front; past this it is a script.
  const left = { preHandler: platform.limit('views-left', 600, 3600, 'ip') };
  const desk = { preHandler: platform.limit('staff-desk', 120, 60) };

  return async (app) => {
    app.post('/api/v1/views/left', left, async (request, reply) => {
      const input = body(request);
      const surface = input['surface'];
      const ms = input['ms'];
      if (!contracts.isViewSurface(surface)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Unknown surface.');
      if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return fail(reply, request, 422, 'VALIDATION_ERROR', 'ms is how long the page was in front, in milliseconds.');
      if (request.account) sittings.signal(request.account, { kind: 'left', surface, ms });
      return reply.status(204).send();
    });

    app.get('/api/v1/staff/sittings', desk, async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      const q = query(request);
      const days = intParam(q['days'], 7, 1, contracts.SITTING_KEEP_DAYS);
      // An admin sees their own campus whatever they ask for; only the operator sees others.
      const operator = account.role === 'operator';
      const tenantId = operator ? (q['campus'] ? q['campus'] : null) : account.tenantId;
      const since = new Date(platform.now().getTime() - days * DAY_MS);
      const counts = await platform.repo.sittings.counts(since, tenantId);
      noStore(reply);
      return reply.send(contracts.sittingsReport(counts, { since: since.toISOString(), days, campus: tenantId }) satisfies contracts.StaffSittingsResponse);
    });
  };
}
