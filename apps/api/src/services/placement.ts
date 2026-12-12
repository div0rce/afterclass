// apps/api — pixel placement domain service. The authoritative decision point for a placement
// (BE-INV-1): validates tenant/canvas/bounds/palette, then delegates to @quad/db where idempotency,
// the battery and the arcade rules (server-authoritative, fail-closed), per-canvas ordering, append,
// and projection commit ATOMICALLY in one transaction. The rules themselves are the pure functions
// in @quad/core (`gameplay`); with no rules wired, or the emergency switch off, they reduce to the
// plain cooldown: one placement, then wait (docs/GAMEPLAY.md, docs/COOLDOWN.md).
//
// Identity is INJECTED as a verified Principal (BE-INV-6 / PRIN-NO-ANON) — the service never trusts
// client claims and never reads a session.
import { gameplay } from '@quad/core';
import type { domain, dto, ws } from '@quad/core';
import { getPaletteByKey, isAllowedColorValue } from '@quad/config';
import type { PlacementBatchConfig } from '@quad/config';
import type { BatchItem, BatchOutcome, GameFacts, PlacementRepository, PlaceWrite, StoredPlacement } from '@quad/db';
import type { RealtimeBus } from '@quad/realtime';
import { dynamicCooldownMs, type CooldownConfig } from './cooldown.js';
import { eventsAround, noteOf, NOW_ONLY, serverRoll, timeZoneOf, toPlayFacts, toStateRow, type RulesLoader } from './game-facts.js';
import { PlacementBatcher } from './placement-batcher.js';
import type { RateCounter } from './rate-counter.js';

/** Window over which the recent placement rate (per minute) is measured for the dynamic cooldown. */
const LOAD_WINDOW_MS = 60_000;

export interface PlacementDeps {
  readonly repo: PlacementRepository;
  /** Fixed cooldown floor (ms). Used as-is unless `dynamicCooldown` is set, in which case it is
   *  the floor and the value grows with canvas load (docs/COOLDOWN.md). Server-authoritative. */
  readonly cooldownMs: number;
  /** When set, the cooldown is computed from the recent placement rate (load-based, bounded). */
  readonly dynamicCooldown?: CooldownConfig;
  /** Fast-path load source for the dynamic cooldown (Redis window counter); else the DB count. */
  readonly rateCounter?: RateCounter;
  /** Injectable clock (tests). */
  readonly now: () => Date;
  /** Fan-out bus — a new placement is published so WS subscribers (any node) receive it. */
  readonly bus: RealtimeBus;
  /** The tenant's arcade rules (battery, power-ups, events). Absent: the plain cooldown. */
  readonly rules?: RulesLoader;
  /** The dice for power-up grants: uniform in [0, 1). Server-side always; injectable for tests. */
  readonly random?: () => number;
  /** Told about each genuinely new placement after it is committed (never a replay). Best-effort. */
  readonly onPlaced?: (placed: { tenantId: string; canvasId: string; userId: string; seq: number; at: Date }) => Promise<void>;
  /** Told when a degraded path is taken (the rate counter could not be read). Absent: silent. */
  readonly warn?: (message: string, err: unknown) => void;
  /**
   * Group commit (docs/PERFORMANCE.md §21c): placements go through this canvas-batching queue
   * instead of one transaction each. Absent (`QUAD_PLACE_BATCH=off`): exactly the one-at-a-time path.
   */
  readonly batch?: PlacementBatcher<gameplay.PlaceRefusal>;
}

/** Resolved tenant context the service needs (DC2 config only). */
export interface PlacementTenant {
  readonly id: string;
  readonly palette: string;
}

export interface PlacementInput {
  readonly x: number;
  readonly y: number;
  readonly color: number;
  readonly idempotencyKey: string;
  /** Spend a held Burst on this placement. */
  readonly burst?: boolean;
}

export interface PlacementError {
  readonly code: dto.ErrorCode;
  readonly message: string;
  readonly details?: Record<string, unknown>;
}

export type PlacementResult =
  | { readonly ok: true; readonly result: dto.PlacePixelResultResponse }
  | { readonly ok: false; readonly error: PlacementError };

function fail(code: dto.ErrorCode, message: string, details?: Record<string, unknown>): PlacementResult {
  return { ok: false, error: details ? { code, message, details } : { code, message } };
}

function success(placement: StoredPlacement, cooldownMs: number, me?: { readonly now: number; readonly view: gameplay.PlayerView }): PlacementResult {
  const first = placement.cells[0];
  if (!first) return fail('INTERNAL', 'Placement has no cells.');
  const { note } = placement;
  return {
    ok: true,
    result: {
      at: { x: first.x, y: first.y },
      color: first.color as domain.ColorIndex,
      seq: first.seq as domain.PerCanvasSequence,
      placedAt: first.placedAt.toISOString(),
      cooldownMs,
      cells: placement.cells.map((c) => ({ at: { x: c.x, y: c.y }, seq: c.seq as domain.PerCanvasSequence })),
      game: {
        free: note.free === true,
        earned: (note.earned ?? []).filter(gameplay.isPowerup),
        lost: (note.lost ?? []).filter(gameplay.isPowerup),
        ...(me ? { now: me.now, me: me.view } : {}),
      },
    },
  };
}

/** The rules a placement is judged by: the tenant's, reduced to the plain cooldown when switched off or not wired. */
export async function rulesInForce(deps: PlacementDeps, tenantId: string): Promise<gameplay.Rules> {
  return deps.rules ? gameplay.rulesInForce(await deps.rules(tenantId)) : gameplay.PLAIN_RULES;
}

/**
 * The cooldown in force on a canvas right now: the fixed floor, or — when load-based cooldown is
 * configured — a value between floor and ceiling driven by the recent canvas-wide placement rate
 * (count over the last window = per-minute rate). A CURRENT estimate, recomputed per request.
 */
export async function cooldownInForce(deps: PlacementDeps, canvasId: string): Promise<number> {
  if (!deps.dynamicCooldown) return deps.cooldownMs;
  // Fast path: the Redis window counter when wired; otherwise, or when Redis cannot be read, the
  // indexed DB count. The counter is advisory, so its failure degrades the load source and never
  // fails a placement, a game read or a power-up (docs/COOLDOWN.md).
  const fromDb = () => deps.repo.countRecentPlacements(canvasId, new Date(deps.now().getTime() - LOAD_WINDOW_MS));
  let recentRatePerMin: number;
  if (deps.rateCounter) {
    try {
      recentRatePerMin = await deps.rateCounter.recent(canvasId);
    } catch (err) {
      deps.warn?.('quad: the placement-rate counter could not be read; using the database count.', err);
      recentRatePerMin = await fromDb();
    }
  } else {
    recentRatePerMin = await fromDb();
  }
  return dynamicCooldownMs(recentRatePerMin, deps.dynamicCooldown);
}

/**
 * Where a member's cooldown stands (display only — placement still enforces it inside its own
 * transaction): how long until they can place at all. Null when the tenant has no canvas open.
 */
export async function cooldownStatus(deps: PlacementDeps, principal: domain.Principal): Promise<dto.CooldownResponse | null> {
  const canvas = await deps.repo.findCurrentCanvas(principal.tenantId);
  if (!canvas) return null;
  const cooldownMs = await cooldownInForce(deps, canvas.id);
  const rules = await rulesInForce(deps, principal.tenantId);
  const facts = await deps.repo.game.facts(canvas.id, principal.userId, NOW_ONLY);
  if (!facts) return null;
  const view = gameplay.playerView(rules, toPlayFacts(facts, cooldownMs, eventsAround(rules, facts, timeZoneOf(principal.tenantId), 0)));
  const wait = view.charges > 0 || view.nextChargeAt === null ? 0 : view.nextChargeAt - facts.now.getTime();
  return { cooldownMs, remainingMs: Math.max(0, Math.ceil(wait)) };
}

/**
 * Execute a placement for a verified principal. Returns a discriminated result (no HTTP/Fastify
 * coupling) so it is unit/integration-testable with an injected principal + repository.
 */
export async function placePixel(
  deps: PlacementDeps,
  principal: domain.Principal,
  tenant: PlacementTenant,
  input: PlacementInput,
): Promise<PlacementResult> {
  if (principal.tenantId !== (tenant.id as domain.TenantId)) {
    return fail('TENANT_MISMATCH', 'Principal does not belong to this tenant.');
  }
  if (input.idempotencyKey.length === 0) {
    return fail('VALIDATION_ERROR', 'Idempotency-Key is required.');
  }
  if (!Number.isInteger(input.x) || !Number.isInteger(input.y)) {
    return fail('VALIDATION_ERROR', 'Coordinates must be integers.');
  }
  if (!Number.isInteger(input.color)) {
    return fail('VALIDATION_ERROR', 'Color must be an integer color value.');
  }

  const burst = input.burst === true;
  const request = { tenantId: principal.tenantId, actorUserId: principal.userId, x: input.x, y: input.y, color: input.color, idempotencyKey: input.idempotencyKey, burst };
  // Idempotency replay first: a retried key returns the original persisted result, regardless of
  // new params or cooldown (placement commands are safe to repeat).
  const replay = await deps.repo.game.findPlacement(principal.tenantId, input.idempotencyKey);
  if (replay) {
    if (!deps.repo.game.samePlacement(replay, { ...request, canvasId: '' })) {
      return fail('CONFLICT', 'Idempotency-Key was already used for a different placement.');
    }
    return success(replay, deps.cooldownMs);
  }

  const canvas = await deps.repo.findCurrentCanvas(principal.tenantId);
  if (!canvas) {
    return fail('NOT_FOUND', 'No active canvas is open for placement.');
  }
  if (input.x < 0 || input.y < 0 || input.x >= canvas.width || input.y >= canvas.height) {
    return fail('VALIDATION_ERROR', 'Coordinate is out of canvas bounds.');
  }

  const palette = getPaletteByKey(tenant.palette);
  if (!palette) {
    return fail('INTERNAL', 'Tenant palette is not configured.');
  }
  if (!isAllowedColorValue(tenant.palette, input.color)) {
    return fail('VALIDATION_ERROR', 'Color is not in the tenant palette or a valid custom color.');
  }

  // The cooldown in force at this moment (COOLDOWN.md — clients display, never enforce). Under the
  // arcade rules it is what the charge spent by THIS placement takes to come back: the deadline is
  // written with the placement and never recomputed, so a busier or quieter canvas later changes
  // neither the charges a player has nor when a spent one returns. With the rules off it is the
  // plain cooldown, counted from the last placement as it always was. The sample is taken before
  // the per-canvas lock, so a concurrent burst may briefly under-count — acceptable for a fairness
  // throttle. (A replayed request returns the floor above, since it short-circuits before this.)
  const effectiveCooldownMs = await cooldownInForce(deps, canvas.id);
  const rules = await rulesInForce(deps, principal.tenantId);
  let after: PlayerAfter | undefined;

  // Battery, free event placements, shields, the Burst and the power-up grant are all judged here,
  // inside the canvas-serialized transaction, on facts read with the database clock. In a batch the
  // facts also carry this player's earlier placements in it, as a re-read would.
  const decide = placementDecider(rules, effectiveCooldownMs, timeZoneOf(principal.tenantId), { x: input.x, y: input.y }, burst, deps.random ?? serverRoll, (a) => {
    after = a;
  });
  const placeInput = { ...request, canvasId: canvas.id };
  // A batch that failed (or a placement shed by the queue) throws here: the route answers 503 or
  // 500, and nothing of it was written.
  const outcome = deps.batch ? await deps.batch.submit(canvas.id, { input: placeInput, decide }) : await deps.repo.game.place<gameplay.PlaceRefusal>(placeInput, NOW_ONLY, decide);

  if (outcome.kind === 'refused') {
    const refusal = outcome.refusal;
    if (refusal.reason === 'cooldown') return fail('COOLDOWN_ACTIVE', 'Placement is on cooldown.', { retryAfterMs: refusal.retryAfterMs });
    if (refusal.reason === 'shielded') return fail('CONFLICT', 'That pixel is shielded.', { reason: 'shielded', until: refusal.until });
    if (refusal.reason === 'no_powerup') return fail('CONFLICT', 'You are not holding a Burst.', { reason: 'no_powerup' });
    return fail('CONFLICT', 'Every pixel there is shielded.', { reason: 'nothing_to_paint' });
  }
  if (outcome.kind === 'inactive') {
    // The canvas was frozen/archived between resolution and the append (raced a lifecycle change).
    return fail('NOT_FOUND', 'The current canvas is not open for placement.');
  }
  if (outcome.kind === 'idempotency_conflict') {
    return fail('CONFLICT', 'Idempotency-Key was already used for a different placement.');
  }
  // Broadcast only genuinely-new placements (a duplicate replay was already broadcast originally).
  // A batched placement was already counted and broadcast by its batch, in seq order (`announceBatch`).
  if (outcome.kind === 'placed' && !deps.batch) {
    const { cells } = outcome.placement;
    // Count toward the rate fast-path (best-effort — load is an estimate, not truth). One unit per
    // command, like the database count it stands in for: a Burst is one play, whatever it painted.
    if (deps.rateCounter) {
      try {
        await deps.rateCounter.record(canvas.id);
      } catch {
        // swallow — the counter is advisory; a failure must never fail the (committed) placement
      }
    }
    let publicIdentity: Awaited<ReturnType<PlacementRepository['getPublicIdentity']>> = null;
    try {
      publicIdentity = await deps.repo.getPublicIdentity(principal.userId);
    } catch {
      // Attribution is display-only. The placement is already committed, so this cannot fail it.
    }
    const by = attribution(publicIdentity);
    // Best-effort fan-out: the placement is already durably committed in Postgres, so a transport
    // failure must NOT fail it — clients reconcile from the snapshot (watermark) on next connect.
    // A Burst is one message per cell in sequence order, exactly like that many placements.
    for (const cell of cells) {
      const broadcast: ws.PixelPlaced = { type: 'PixelPlaced', at: { x: cell.x, y: cell.y }, color: cell.color as domain.ColorIndex, seq: cell.seq as domain.PerCanvasSequence, ...by };
      try {
        await deps.bus.publish(principal.tenantId, canvas.id, broadcast);
      } catch {
        // swallow — broadcast is best-effort, never authoritative
      }
    }
  }
  if (outcome.kind === 'placed') {
    const first = outcome.placement.cells[0];
    try {
      // One play per command: a Burst is one move, whatever it painted.
      if (first) await deps.onPlaced?.({ tenantId: principal.tenantId, canvasId: canvas.id, userId: principal.userId, seq: first.seq, at: deps.now() });
    } catch {
      // swallow — what the platform does with a placement can never fail the placement
    }
  }
  return success(outcome.placement, effectiveCooldownMs, outcome.kind === 'placed' ? after : undefined);
}

type PlayerAfter = { readonly now: number; readonly view: gameplay.PlayerView };

/**
 * The rules' verdict on one placement, as the transaction asks for it: `facts` are read under the
 * canvas lock. `seen` hears the player's state after an accepted placement (for the answer).
 */
export function placementDecider(
  rules: gameplay.Rules,
  cooldownMs: number,
  timeZone: string,
  at: gameplay.Cell,
  burst: boolean,
  roll: () => number,
  seen?: (after: PlayerAfter) => void,
): (facts: GameFacts) => PlaceWrite | gameplay.PlaceRefusal {
  return (facts) => {
    const play = toPlayFacts(facts, cooldownMs, eventsAround(rules, facts, timeZone, 0));
    const verdict = gameplay.decidePlacement(rules, play, { at, burst, rolls: [roll(), roll()] });
    if (!verdict.ok) return verdict;
    seen?.({ now: play.now, view: gameplay.playerView(rules, { ...play, state: verdict.state }) });
    return { ok: true, cells: verdict.cells, state: toStateRow(verdict.state), note: noteOf(verdict, at) };
  };
}

type PublicIdentity = Awaited<ReturnType<PlacementRepository['getPublicIdentity']>>;

function attribution(identity: PublicIdentity): Pick<ws.PixelPlaced, 'by'> {
  if (!identity) return {};
  return {
    by: identity.displayName !== undefined
      ? { handle: identity.handle as domain.PublicHandle, displayName: identity.displayName }
      : { handle: identity.handle as domain.PublicHandle },
  };
}

/**
 * What a committed batch tells the world, before any of its placements is answered: one rate-counter
 * unit per accepted command, and every painted cell published in ascending seq, back to back on the
 * one publisher connection, so a client sees this process's deltas in order. Best effort throughout:
 * the batch is already committed. Duplicates, refusals and conflicts publish nothing.
 */
export async function announceBatch(
  deps: Pick<PlacementDeps, 'repo' | 'bus' | 'rateCounter'>,
  items: ReadonlyArray<BatchItem<gameplay.PlaceRefusal>>,
  outcomes: ReadonlyArray<BatchOutcome<gameplay.PlaceRefusal>>,
): Promise<void> {
  const placed = outcomes.flatMap((o, i) => (o.kind === 'placed' && items[i] ? [{ input: items[i].input, cells: o.placement.cells }] : []));
  if (placed.length === 0) return;
  const actors = [...new Set(placed.map((p) => p.input.actorUserId))];
  const [identities] = await Promise.all([
    Promise.all(actors.map(async (id) => [id, await deps.repo.getPublicIdentity(id).catch(() => null)] as const)).then((pairs) => new Map(pairs)),
    ...(deps.rateCounter ? placed.map((p) => deps.rateCounter?.record(p.input.canvasId).catch(() => undefined)) : []),
  ]);
  const sends: Array<Promise<void>> = [];
  for (const { input, cells } of placed) {
    const by = attribution(identities.get(input.actorUserId) ?? null);
    for (const cell of cells) {
      const message: ws.PixelPlaced = { type: 'PixelPlaced', at: { x: cell.x, y: cell.y }, color: cell.color as domain.ColorIndex, seq: cell.seq as domain.PerCanvasSequence, ...by };
      sends.push(deps.bus.publish(input.tenantId, input.canvasId, message).catch(() => undefined));
    }
  }
  await Promise.all(sends);
}

/** The group-commit queue for these placement deps (`QUAD_PLACE_BATCH=on`). */
export function placementBatcher(
  deps: Pick<PlacementDeps, 'repo' | 'bus' | 'rateCounter'>,
  config: PlacementBatchConfig,
  warn?: (message: string, detail: Record<string, unknown>) => void,
): PlacementBatcher<gameplay.PlaceRefusal> {
  return new PlacementBatcher<gameplay.PlaceRefusal>({
    config,
    execute: (items, onTiming) => deps.repo.game.placeBatch(items, NOW_ONLY, onTiming),
    afterCommit: (items, outcomes) => announceBatch(deps, items, outcomes),
    ...(warn ? { warn } : {}),
  });
}
