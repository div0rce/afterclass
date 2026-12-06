// apps/api — the bridge between what @quad/db reads (rows, Dates) and what the pure rules in
// @quad/core judge (plain numbers). Nothing here decides anything: it loads a tenant's rules and
// turns facts into the shape the rules take, and a verdict back into rows.
import { randomInt } from 'node:crypto';
import { gameplay } from '@quad/core';
import { listTenants } from '@quad/config';
import type { GameEventRow, GameFacts, GameplayRepository, Lookback, PlacementNote, PlayerStateRow, ShieldRow } from '@quad/db';

/** A tenant's rules as stored (the emergency switch included). Apply `gameplay.rulesInForce` before judging by them. */
export type RulesLoader = (tenantId: string) => Promise<gameplay.Rules>;

/**
 * Rules for a tenant: the defaults with that tenant's stored overrides laid over them. Stored
 * overrides are validated again on every read. A row that no longer passes (a bound was tightened)
 * falls back to the defaults and says so, with one exception that must never fail open: a row that
 * has the emergency switch thrown keeps it thrown, whatever else in it stopped being valid. A read
 * that fails (the database is unreachable) gives the defaults switched off: the plain cooldown.
 */
export function rulesLoader(repo: GameplayRepository, defaults: gameplay.Rules, warn: (message: string) => void): RulesLoader {
  // ponytail: one primary-key read per request and no cache, so a change (the emergency switch above all) is in force at once on every node.
  return async (tenantId) => {
    let row: Awaited<ReturnType<GameplayRepository['rules']>>;
    try {
      row = await repo.rules(tenantId);
    } catch (err) {
      // An unreadable row could hold a thrown emergency switch, so the read failing must not fail open.
      warn(`quad: stored rules for ${tenantId} could not be read (${err instanceof Error ? err.message : String(err)}); using the defaults with the arcade rules switched off.`);
      return { ...defaults, enabled: false };
    }
    if (!row) return defaults;
    const applied = gameplay.applyRulesPatch(defaults, row.overrides);
    if (applied.ok) return applied.rules;
    const off = gameplay.switchedOff(row.overrides);
    warn(`quad: stored rules for ${tenantId} are not valid (${applied.errors.join('; ')}); using the defaults${off ? ' with the emergency switch still thrown' : ''}.`);
    return off ? { ...defaults, enabled: false } : defaults;
  };
}

/** The campus zone the clock rules follow. A tenant that names none runs on UTC. */
export function timeZoneOf(tenantId: string): string {
  return listTenants().find((t) => t.id === tenantId)?.timeZone ?? 'UTC';
}

/** Server-side dice: uniform in [0, 1). */
export const serverRoll = (): number => randomInt(0, 2 ** 32) / 2 ** 32;

/** What a placement or a state read needs: only the shields that still stand. */
export const NOW_ONLY: Lookback = { shieldMs: 0 };

/** What raising a shield needs: also the shields that ended within the relock time. */
export const relockLookback = (rules: gameplay.Rules): Lookback => ({ shieldMs: rules.powerups.shield.relockSec * 1000 });

const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

export function toEvent(row: GameEventRow): gameplay.GameEvent {
  const params = (row.params ?? {}) as Record<string, unknown>;
  const refillFactor = num(params['refillFactor']);
  const freeEverySec = num(params['freeEverySec']);
  return {
    id: row.id,
    kind: row.kind as gameplay.EventKind,
    source: row.source as gameplay.EventSource,
    announcedAt: row.announcedAt.getTime(),
    startsAt: row.startsAt.getTime(),
    endsAt: row.endsAt.getTime(),
    ...(refillFactor !== undefined ? { refillFactor } : {}),
    ...(freeEverySec !== undefined ? { freeEverySec } : {}),
    ...(row.kind === 'land_rush' ? { zone: row.zone } : {}),
    ...(row.major ? { major: true } : {}),
  };
}

export const toShield = (s: ShieldRow): gameplay.Shield => ({ id: s.id, x: s.x, y: s.y, w: s.w, h: s.h, startsAt: s.startsAt.getTime(), endsAt: s.endsAt.getTime() });

/** Stored and scheduled events of the kinds that are switched on, from now to `aheadMs` on. */
export function eventsAround(rules: gameplay.Rules, facts: GameFacts, timeZone: string, aheadMs: number): gameplay.GameEvent[] {
  const now = facts.now.getTime();
  const scheduled = gameplay.scheduledEvents(rules, timeZone, facts.canvas.endsAt?.getTime() ?? null, now, now + aheadMs);
  return gameplay.eventsInForce(rules, [...facts.events.map(toEvent), ...scheduled]).sort((a, b) => a.startsAt - b.startsAt);
}

export function toPlayFacts(facts: GameFacts, cooldownMs: number, events: readonly gameplay.GameEvent[]): gameplay.PlayFacts {
  const s = facts.state;
  return {
    now: facts.now.getTime(),
    state: s && {
      refills: s.refills.map(([from, until]) => ({ from, until })),
      spentAt: s.spentAt?.getTime() ?? null,
      placements: s.placements,
      powerups: s.powerups.filter(gameplay.isPowerup),
      freeAt: s.freeAt?.getTime() ?? null,
      supplyEventId: s.supplyEventId,
    },
    rally: facts.rally ? { since: facts.rally.startsAt.getTime() } : null,
    cooldownMs,
    canvas: { width: facts.canvas.width, height: facts.canvas.height },
    events,
    shields: facts.shields.map(toShield),
  };
}

const date = (ms: number | null): Date | null => (ms === null ? null : new Date(Math.round(ms)));

export function toStateRow(s: gameplay.PlayerState): PlayerStateRow {
  return { refills: s.refills.map((r) => [Math.round(r.from), Math.round(r.until)] as const), spentAt: date(s.spentAt), placements: s.placements, powerups: s.powerups, freeAt: date(s.freeAt), supplyEventId: s.supplyEventId };
}

/** What is stored on a placement's first event so a replay answers the same. Empty for a plain placement. */
export function noteOf(v: gameplay.PlaceAccepted, at: gameplay.Cell): PlacementNote {
  return {
    ...(v.free ? { free: true } : {}),
    ...(v.burst ? { burst: v.cells.length, at: [at.x, at.y] as const } : {}),
    ...(v.earned.length > 0 ? { earned: v.earned } : {}),
    ...(v.lost.length > 0 ? { lost: v.lost } : {}),
  };
}
