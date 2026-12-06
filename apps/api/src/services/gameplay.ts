// apps/api — Quad's arcade gameplay beyond the placement itself (docs/GAMEPLAY.md): what a client
// reads on load, the two power-ups that are their own command, the admin controls, and the
// once-a-minute tick that runs the director and asks for the few texts the game sends.
//
// Nothing here trusts a client or a caller's clock. Every command goes through @quad/db under the
// canvas lock and is judged by the pure rules in @quad/core on facts read with the database clock.
import { gameplay } from '@quad/core';
import type { domain, ws } from '@quad/core';
import { listTenants } from '@quad/config';
import type { NewEvent, ZoneRow } from '@quad/db';
import { batteryFull, eventStarting } from '../platform/texts/messages.js';
import type { Texts } from '../platform/texts/service.js';
import { eventsAround, NOW_ONLY, relockLookback, serverRoll, timeZoneOf, toEvent, toPlayFacts, toShield, toStateRow, type RulesLoader } from './game-facts.js';
import { cooldownInForce, type PlacementDeps, type PlacementError } from './placement.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A major event is texted about this long before it starts. */
const TEXT_LEAD_MS = 10 * MINUTE;
/** How far ahead the tick looks: past the longest event the director could start, so it never starts one into another. */
const AHEAD_MS = 30 * MINUTE;
/** The furthest ahead an admin may schedule an event, and the furthest a season end may be set. */
const SCHEDULE_AHEAD_MS = 14 * DAY;
const SEASON_AHEAD_MS = 366 * DAY;
/** The director's record is kept this long. */
const DECISIONS_KEPT_MS = 30 * DAY;

export interface GameDeps {
  /** The placement service's dependencies: the repository, the bus, the cooldown, the dice. */
  readonly placement: PlacementDeps;
  /** A tenant's rules as stored, the emergency switch included. */
  readonly rules: RulesLoader;
  readonly defaults: gameplay.Rules;
  /** Signed-in players connected to a canvas over WebSocket on this node. */
  readonly players: (canvasId: string) => number;
  /** Absent: the game asks for no texts. */
  readonly texts?: Pick<Texts, 'request'>;
  readonly warn: (message: string, err?: unknown) => void;
}

export type GameResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: PlacementError };

const refuse = (code: PlacementError['code'], message: string, details?: Record<string, unknown>): { ok: false; error: PlacementError } => ({
  ok: false,
  error: details ? { code, message, details } : { code, message },
});

/** Thrown inside an audited change to undo it and answer with a refusal: nothing is written, the audit row included. */
class Refused extends Error {
  constructor(readonly refusal: { ok: false; error: PlacementError }) {
    super(refusal.error.message);
  }
}

/** Who is acting: an admin, already checked by the route. */
export interface Actor {
  readonly tenantId: string;
  readonly userId: string;
}

export interface Applied {
  /** `replayed`: this exact change was already made with this key; nothing changed again. */
  readonly status: 'applied' | 'replayed';
}

/** One short sentence per event for a text: why to show up. */
const HOOKS: Readonly<Record<gameplay.EventKind, string>> = {
  power_hour: 'Charges refill faster for everyone.',
  finale: 'Last hour. Charges refill faster.',
  frenzy: 'Free pixels for everyone.',
  land_rush: 'Unlimited free pixels in one zone.',
  supply_drop: 'Place a pixel, get a power-up.',
};

const shieldView = (s: gameplay.Shield): gameplay.ShieldView => ({ id: s.id, x: s.x, y: s.y, w: s.w, h: s.h, endsAt: s.endsAt });

/**
 * A stored event of one kind with the numbers the rules give it right now. It carries them from
 * then on, so a later rule change never rewrites an event that was already announced.
 */
function newEvent(
  rules: gameplay.Rules,
  kind: Exclude<gameplay.EventKind, 'finale'>,
  source: NewEvent['source'],
  now: number,
  canvas: { readonly width: number; readonly height: number },
  opts: { readonly startsAt?: number; readonly major?: boolean; readonly createdBy?: string } = {},
): NewEvent {
  const e = rules.events;
  const shape =
    kind === 'power_hour'
      ? { leadSec: 0, durationSec: e.powerHour.durationMin * 60, params: { refillFactor: e.powerHour.refillFactor } }
      : kind === 'frenzy'
        ? { leadSec: e.frenzy.announceSec, durationSec: e.frenzy.durationSec, params: { freeEverySec: e.frenzy.freeEverySec } }
        : kind === 'land_rush'
          ? { leadSec: e.landRush.announceSec, durationSec: e.landRush.durationSec, params: {} }
          : { leadSec: e.supplyDrop.announceSec, durationSec: e.supplyDrop.durationSec, params: {} };
  const startsAt = opts.startsAt ?? now + shape.leadSec * 1000;
  return {
    kind,
    source,
    announcedAt: new Date(Math.max(now, startsAt - shape.leadSec * 1000)),
    startsAt: new Date(startsAt),
    endsAt: new Date(startsAt + shape.durationSec * 1000),
    params: shape.params,
    ...(opts.major ? { major: true } : {}),
    ...(opts.createdBy ? { createdBy: opts.createdBy } : {}),
    // Land Rush goes where the canvas is emptiest when it starts. A full canvas still gets one: every zone ties and one is picked.
    ...(kind === 'land_rush' ? { zone: { size: e.landRush.zoneSize, pick: zonePicker(canvas, e.landRush.zoneSize) } } : {}),
  };
}

const zonePicker =
  (canvas: { readonly width: number; readonly height: number }, size: number) =>
  (painted: ReadonlyMap<string, number>, eventId: string): ZoneRow =>
    gameplay.emptiestZone(canvas.width, canvas.height, size, painted, eventId);

export function createGame(deps: GameDeps) {
  const p = deps.placement;
  const repo = p.repo;
  const game = repo.game;
  const roll = p.random ?? serverRoll;
  const inForce = async (tenantId: string): Promise<gameplay.Rules> => gameplay.rulesInForce(await deps.rules(tenantId));

  async function publish(tenantId: string, canvasId: string, message: ws.ServerToClientMessage): Promise<void> {
    try {
      await p.bus.publish(tenantId, canvasId, message);
    } catch {
      // Best-effort: the change is committed, and a client that missed this reads the state on its next load.
    }
  }

  // ---- What a client reads -----------------------------------------------------------------------

  /** The rules in force, what is running and coming, the shields, and (signed in) the caller's own standing. */
  async function state(tenantId: string, userId: string | null): Promise<gameplay.GameStateResponse | null> {
    const canvas = await repo.findCurrentCanvas(tenantId);
    if (!canvas) return null;
    const cooldownMs = await cooldownInForce(p, canvas.id);
    const rules = await inForce(tenantId);
    const facts = await game.facts(canvas.id, userId, NOW_ONLY);
    if (!facts) return null;
    const now = facts.now.getTime();
    const events = eventsAround(rules, facts, timeZoneOf(tenantId), DAY);
    return {
      now,
      canvasId: canvas.id,
      rules,
      cooldownMs,
      events: events.filter((e) => e.endsAt > now),
      shields: rules.powerups.shield.enabled ? gameplay.activeShields(facts.shields.map(toShield), now).map(shieldView) : [],
      ...(userId ? { me: gameplay.playerView(rules, toPlayFacts(facts, cooldownMs, events)) } : {}),
    };
  }

  // ---- Power-ups that are their own command ---------------------------------------------------------

  type PowerVerdict = gameplay.PowerupRefusal | { readonly ok: true; readonly state: gameplay.PlayerState; readonly rect?: gameplay.Rect; readonly endsAt?: number };

  const REFUSALS: Readonly<Record<gameplay.PowerupRefusal['reason'], string>> = {
    no_powerup: 'You are not holding that power-up.',
    full: 'Your battery is already full.',
    overlap: 'Part of that block is already shielded.',
    relock: 'That block was shielded a moment ago and is open to everyone for now.',
    area: 'Too much of the canvas is shielded right now.',
  };

  async function spend(
    principal: domain.Principal,
    kind: gameplay.PowerupKind,
    idempotencyKey: string,
    fingerprint: string,
    at: gameplay.Cell | null,
    decide: (rules: gameplay.Rules, facts: gameplay.PlayFacts) => PowerVerdict,
  ): Promise<GameResult<gameplay.PowerupResponse>> {
    const { tenantId, userId } = principal;
    const canvas = await repo.findCurrentCanvas(tenantId);
    if (!canvas) return refuse('NOT_FOUND', 'No active canvas is open.');
    if (at && (!Number.isInteger(at.x) || !Number.isInteger(at.y) || at.x < 0 || at.y < 0 || at.x >= canvas.width || at.y >= canvas.height)) {
      return refuse('VALIDATION_ERROR', 'Coordinate is out of canvas bounds.');
    }
    const cooldownMs = await cooldownInForce(p, canvas.id);
    const rules = await inForce(tenantId);
    // Only raising a shield reads the ones that already ended (the relock rule).
    const look = kind === 'shield' ? relockLookback(rules) : NOW_ONLY;
    let me: gameplay.PlayerView | undefined;

    const outcome = await game.usePowerup<gameplay.PowerupRefusal>({ tenantId, canvasId: canvas.id, userId, kind, idempotencyKey, fingerprint }, look, (facts) => {
      const play = toPlayFacts(facts, cooldownMs, eventsAround(rules, facts, timeZoneOf(tenantId), 0));
      const verdict = decide(rules, play);
      if (!verdict.ok) return verdict;
      me = gameplay.playerView(rules, { ...play, state: verdict.state });
      return {
        ok: true,
        state: toStateRow(verdict.state),
        ...(verdict.rect && verdict.endsAt !== undefined ? { shield: { ...verdict.rect, endsAt: new Date(verdict.endsAt) } } : {}),
      };
    });

    if (outcome.kind === 'refused') return refuse('CONFLICT', REFUSALS[outcome.refusal.reason], { reason: outcome.refusal.reason });
    if (outcome.kind === 'inactive') return refuse('NOT_FOUND', 'The current canvas is not open.');
    if (outcome.kind === 'idempotency_conflict') return refuse('CONFLICT', 'Idempotency-Key was already used for something else.');
    const shield = outcome.shield ? shieldView(toShield(outcome.shield)) : undefined;
    const now = (outcome.facts?.now ?? (await game.now())).getTime();
    // Only a shield that was just raised is news; a replay was announced the first time.
    if (outcome.kind === 'used' && shield) await publish(tenantId, canvas.id, { type: 'ShieldRaised', shield, now });
    return { ok: true, value: { used: kind, now, ...(shield ? { shield } : {}), ...(outcome.kind === 'used' && me ? { me } : {}) } };
  }

  const secondWind = (principal: domain.Principal, idempotencyKey: string): Promise<GameResult<gameplay.PowerupResponse>> =>
    spend(principal, 'second_wind', idempotencyKey, 'second_wind', null, (rules, facts) => gameplay.decideSecondWind(rules, facts));

  const raiseShield = (principal: domain.Principal, at: gameplay.Cell, idempotencyKey: string): Promise<GameResult<gameplay.PowerupResponse>> =>
    spend(principal, 'shield', idempotencyKey, `shield:${at.x},${at.y}`, at, (rules, facts) => gameplay.decideShield(rules, facts, at));

  // ---- Texts ---------------------------------------------------------------------------------------

  // What this node already asked for. The text service's own dedupe key is what makes a text single;
  // these only save asking again every tick.
  const texted = new Set<string>();
  const announced = new Set<string>();
  const remember = (set: Set<string>, key: string): void => {
    if (set.size > 20_000) set.clear(); // ponytail: forget everything rather than track age; a repeat is refused by the dedupe key anyway
    set.add(key);
  };

  /** "Finale hits Quad in 10 min": to everyone who has placed on this canvas, once per event. */
  async function textEvent(canvasId: string, e: gameplay.GameEvent, now: number): Promise<void> {
    const key = `quad:event:${e.id}`;
    if (!deps.texts || texted.has(key)) return;
    remember(texted, key);
    // The link opens the board the event runs on, not the platform's competitive events.
    const draft = { ...eventStarting(gameplay.EVENT_NAMES[e.kind], 'Quad', Math.max(1, Math.round((e.startsAt - now) / MINUTE)), HOOKS[e.kind]), path: '/canvas' };
    // ponytail: one request after the other, 5,000 players at most; hand the text service a batch if a canvas outgrows that.
    for (const userId of await game.players(canvasId, 5000)) await deps.texts.request({ userId, ...draft, dedupeKey: key, expiresAt: new Date(e.endsAt) });
  }

  // ---- Admin ---------------------------------------------------------------------------------------

  async function overview(tenantId: string): Promise<gameplay.AdminOverview> {
    const stored = await deps.rules(tenantId);
    const base = { rules: stored, defaults: deps.defaults, bounds: gameplay.RULE_BOUNDS };
    const canvas = await repo.findCurrentCanvas(tenantId);
    const rules = gameplay.rulesInForce(stored);
    const facts = canvas ? await game.facts(canvas.id, null, NOW_ONLY) : null;
    if (!canvas || !facts) return { ...base, now: (await game.now()).getTime(), canvasId: null, endsAt: null, connected: 0, running: [], upcoming: [], history: [], decisions: [] };
    const now = facts.now.getTime();
    const events = eventsAround(rules, facts, timeZoneOf(tenantId), SCHEDULE_AHEAD_MS).filter((e) => e.endsAt > now);
    const [history, decisions] = await Promise.all([game.eventHistory(canvas.id, 20), game.decisions(canvas.id, 30)]);
    return {
      ...base,
      now,
      canvasId: canvas.id,
      endsAt: facts.canvas.endsAt?.getTime() ?? null,
      connected: deps.players(canvas.id),
      running: events.filter((e) => gameplay.isLive(e, now)),
      upcoming: events.filter((e) => !gameplay.isLive(e, now)),
      history: await Promise.all(
        history.map(async (row) => ({
          event: toEvent(row),
          cancelled: row.cancelledAt !== null,
          // What happened while it ran, up to now or to the moment it was cancelled.
          ...(await game.participation(canvas.id, row.startsAt, new Date(Math.min(row.endsAt.getTime(), row.cancelledAt?.getTime() ?? now, now)))),
        })),
      ),
      decisions: decisions.map((d) => ({ minute: d.minute.getTime(), fired: d.fired, reason: d.reason, inputs: (d.inputs ?? {}) as Record<string, unknown> })),
    };
  }

  /** Run an admin change with its audit row, once per key. A `Refused` thrown inside undoes both. */
  async function audited<T>(actor: Actor, actionType: string, targetRef: string, reason: string, idempotencyKey: string, work: Parameters<typeof game.audited<T>>[1]): Promise<GameResult<Applied & { readonly value?: T }>> {
    try {
      const done = await game.audited<T>({ ...actor, actorUserId: actor.userId, actionType, targetRef, reason, idempotencyKey }, work);
      if (done.kind === 'conflict') return refuse('CONFLICT', 'Idempotency-Key was already used for a different action.');
      return { ok: true, value: done.kind === 'applied' ? { status: 'applied', value: done.value } : { status: 'replayed' } };
    } catch (err) {
      if (err instanceof Refused) return err.refusal;
      throw err;
    }
  }

  async function rulesChanged(tenantId: string): Promise<void> {
    const canvas = await repo.findCurrentCanvas(tenantId);
    if (canvas) await publish(tenantId, canvas.id, { type: 'GameRulesChanged' });
  }

  /**
   * Lay a partial change over the tenant's stored overrides. The result must pass every bound, or
   * nothing is stored. `actionType` only names the audit entry (the emergency switch has its own).
   */
  async function changeRules(actor: Actor, patch: unknown, idempotencyKey: string, actionType = 'quad_rules'): Promise<GameResult<Applied>> {
    // Refused up front too, so a bad request never opens a transaction.
    const alone = gameplay.applyRulesPatch(deps.defaults, patch);
    if (!alone.ok) return refuse('VALIDATION_ERROR', 'Those rules are not allowed.', { errors: alone.errors });
    const done = await audited(actor, actionType, `tenant:${actor.tenantId}`, JSON.stringify(patch), idempotencyKey, (tx) =>
      game.saveRules(tx, actor.tenantId, actor.userId, (current) => {
        // Stored overrides that no longer pass (a bound was tightened since) are dropped, not built on.
        // The emergency switch survives that: a thrown switch is never dropped along with the rest.
        const kept = gameplay.applyRulesPatch(deps.defaults, current).ok ? current : gameplay.switchedOff(current) ? { enabled: false } : {};
        const merged = gameplay.mergePatches(kept, patch);
        const applied = gameplay.applyRulesPatch(deps.defaults, merged);
        if (!applied.ok) throw new Refused(refuse('VALIDATION_ERROR', 'Those rules are not allowed.', { errors: applied.errors }));
        return merged as Record<string, unknown>;
      }),
    );
    if (!done.ok) return done;
    if (done.value.status === 'applied') await rulesChanged(actor.tenantId);
    return { ok: true, value: { status: done.value.status } };
  }

  /** The emergency switch. On: every modifier is ignored at once and placement is the plain cooldown. */
  const setEmergency = (actor: Actor, on: boolean, idempotencyKey: string): Promise<GameResult<Applied>> => changeRules(actor, { enabled: !on }, idempotencyKey, 'quad_emergency');

  /** Start an event now (no `startsAt`) or schedule one. `major` also texts players who asked for event texts. */
  async function createEvent(
    actor: Actor,
    input: { readonly kind: string; readonly startsAt?: number; readonly major?: boolean },
    idempotencyKey: string,
  ): Promise<GameResult<Applied & { readonly event?: gameplay.GameEvent }>> {
    const kind = gameplay.TRIGGERABLE_EVENTS.find((k) => k === input.kind);
    if (!kind || kind === 'finale') return refuse('VALIDATION_ERROR', `kind must be one of: ${gameplay.TRIGGERABLE_EVENTS.join(', ')}.`);
    const canvas = await repo.findCurrentCanvas(actor.tenantId);
    if (!canvas) return refuse('CONFLICT', 'No canvas is open.');
    const rules = await inForce(actor.tenantId);
    if (!gameplay.eventRule(rules, kind).enabled) return refuse('CONFLICT', 'That event is switched off.', { reason: 'disabled' });
    const now = (await game.now()).getTime();
    if (input.startsAt !== undefined && (!Number.isFinite(input.startsAt) || input.startsAt < now - MINUTE || input.startsAt > now + SCHEDULE_AHEAD_MS)) {
      return refuse('VALIDATION_ERROR', 'startsAt must be between now and 14 days from now.');
    }
    const event = newEvent(rules, kind, 'admin', now, canvas, {
      ...(input.startsAt !== undefined ? { startsAt: Math.max(now, input.startsAt) } : {}),
      ...(input.major ? { major: true } : {}),
      createdBy: actor.userId,
    });
    const reason = JSON.stringify({ kind, startsAt: input.startsAt ?? null, major: input.major === true });
    const done = await audited(actor, 'quad_event', `canvas:${canvas.id}`, reason, idempotencyKey, async (tx) => {
      const row = await game.createEvent(tx, actor.tenantId, canvas.id, event);
      if (!row) throw new Refused(refuse('CONFLICT', 'Another event already holds part of that time.', { reason: 'overlap' }));
      return toEvent(row);
    });
    if (!done.ok) return done;
    const created = done.value.value;
    if (created) {
      await publish(actor.tenantId, canvas.id, { type: 'GameEventAnnounced', event: created, now });
      if (created.major && created.startsAt - now <= TEXT_LEAD_MS) await textEvent(canvas.id, created, now);
    }
    return { ok: true, value: { status: done.value.status, ...(created ? { event: created } : {}) } };
  }

  async function cancelEvent(actor: Actor, eventId: string, idempotencyKey: string): Promise<GameResult<Applied>> {
    const canvas = await repo.findCurrentCanvas(actor.tenantId);
    if (!canvas) return refuse('CONFLICT', 'No canvas is open.');
    const done = await audited(actor, 'quad_event_cancel', `event:${eventId}`, 'cancelled', idempotencyKey, async (tx) => {
      if (!(await game.cancelEvent(tx, canvas.id, eventId))) throw new Refused(refuse('NOT_FOUND', 'No such event is announced or running.'));
    });
    if (!done.ok) return done;
    if (done.value.status === 'applied') await publish(actor.tenantId, canvas.id, { type: 'GameEventCancelled', id: eventId });
    return { ok: true, value: { status: done.value.status } };
  }

  /** When the season ends. The Finale is the hour before it; null clears the end and with it the Finale. */
  async function setSeasonEnd(actor: Actor, endsAt: number | null, idempotencyKey: string): Promise<GameResult<Applied>> {
    const canvas = await repo.findCurrentCanvas(actor.tenantId);
    if (!canvas) return refuse('CONFLICT', 'No canvas is open.');
    const now = (await game.now()).getTime();
    if (endsAt !== null && (!Number.isFinite(endsAt) || endsAt <= now || endsAt > now + SEASON_AHEAD_MS)) {
      return refuse('VALIDATION_ERROR', 'endsAt must be in the future, within a year.');
    }
    const done = await audited(actor, 'quad_season_end', `canvas:${canvas.id}`, endsAt === null ? 'cleared' : new Date(endsAt).toISOString(), idempotencyKey, (tx) =>
      game.setCanvasEnd(tx, canvas.id, endsAt === null ? null : new Date(endsAt)),
    );
    if (!done.ok) return done;
    if (done.value.status === 'applied') await publish(actor.tenantId, canvas.id, { type: 'GameRulesChanged' });
    return { ok: true, value: { status: done.value.status } };
  }

  /**
   * Staff and tests: give a player Rally on the current canvas for some hours. Players earn it
   * through invites (docs/INVITES.md); this writes the same kind of row by hand.
   */
  async function grantRally(actor: Actor, handle: string, hours: number, idempotencyKey: string): Promise<GameResult<Applied>> {
    if (!Number.isInteger(hours) || hours < 1 || hours > 24 * 30) return refuse('VALIDATION_ERROR', 'hours must be a whole number from 1 to 720.');
    const canvas = await repo.findCurrentCanvas(actor.tenantId);
    if (!canvas) return refuse('CONFLICT', 'No canvas is open.');
    const userId = await game.memberByHandle(actor.tenantId, handle);
    if (!userId) return refuse('NOT_FOUND', 'No such player at this university.');
    const now = await game.now();
    const expiresAt = new Date(now.getTime() + hours * 60 * MINUTE);
    const done = await audited(actor, 'quad_rally', `user:${userId}`, `${hours}h on ${canvas.id}`, idempotencyKey, (tx) => game.grantRally(tx, canvas.id, userId, now, expiresAt));
    return done.ok ? { ok: true, value: { status: done.value.status } } : done;
  }

  // ---- The tick: the director, zones, announcements and texts --------------------------------------

  /** The minute this node last put a decision to the database, per canvas: one attempt a minute is enough. */
  const decided = new Map<string, number>();

  async function direct(tenantId: string, canvas: { readonly id: string; readonly width: number; readonly height: number }, rules: gameplay.Rules, events: readonly gameplay.GameEvent[], now: number): Promise<void> {
    if (!rules.enabled || !rules.director.enabled) return; // switched off: there is no decision to make or to record
    const minute = Math.floor(now / MINUTE) * MINUTE;
    if (decided.get(canvas.id) === minute) return;
    const players = deps.players(canvas.id);
    // Presence is per node. A node nobody is connected to holds back for the first half of the
    // minute, so a node that does have players is the one that decides.
    if (players < 1 && now - minute < MINUTE / 2) return;
    const timeZone = timeZoneOf(tenantId);
    const [activity, budget] = await Promise.all([game.activity(canvas.id, new Date(minute)), game.directorBudget(canvas.id, new Date(gameplay.localDayStart(now, timeZone)))]);
    const inputs: gameplay.DirectorInputs = { now, timeZone, ...activity, players, events, firedToday: budget.firedToday, notBefore: budget.notBefore?.getTime() ?? null, pick: roll() };
    const decision = gameplay.directorDecision(rules, inputs);
    const fired = decision.fire ? newEvent(rules, decision.fire, 'director', now, canvas) : undefined;
    // The next one may start no sooner than the gap after this one, plus a random stretch so events never fall on a clock.
    const event = fired ? { ...fired, notBefore: new Date(fired.startsAt.getTime() + (rules.director.minGapMin + roll() * rules.director.jitterMin) * MINUTE) } : undefined;
    const stored = await game.decide({
      tenantId,
      canvasId: canvas.id,
      minute: new Date(minute),
      fired: decision.fire,
      reason: decision.reason,
      inputs: { last10: inputs.last10, last60: inputs.last60, players, firedToday: inputs.firedToday, notBefore: inputs.notBefore, localHour: gameplay.localParts(now, timeZone).hour, pick: inputs.pick },
      ...(event ? { event } : {}),
    });
    decided.set(canvas.id, minute);
    // Null: another node decided this minute. Its event, if any, is announced by that node.
    if (stored?.event) await publish(tenantId, canvas.id, { type: 'GameEventAnnounced', event: toEvent(stored.event), now });
    if (minute % (60 * MINUTE) === 0) await game.pruneDecisions(canvas.id, new Date(now - DECISIONS_KEPT_MS));
  }

  /** "Your Quad battery is full", for players whose battery filled while they were away. Once per fill. */
  async function textFullBatteries(canvasId: string, rules: gameplay.Rules, facts: NonNullable<Awaited<ReturnType<typeof game.facts>>>, cooldownMs: number, events: readonly gameplay.GameEvent[]): Promise<void> {
    if (!deps.texts || !rules.enabled) return;
    const now = facts.now.getTime();
    // Charges come back side by side, so a battery is full one refill after its last spend at the
    // latest: look back as far as the longest a refill can be, and a little more.
    const since = new Date(now - Math.max(cooldownMs, p.dynamicCooldown?.maxMs ?? p.cooldownMs) - 2 * MINUTE);
    // ponytail: the 500 players who spent a charge first, each tick; page through them if more than that fill at once.
    const rows = await game.refilling(canvasId, since, 500);
    const waiting = rows.filter((r) => r.spentAt !== null && !texted.has(`${r.userId}:${r.spentAt.getTime()}`));
    if (waiting.length === 0) return;
    const rallies = await game.rallies(canvasId, waiting.map((r) => r.userId), facts.now);
    for (const row of waiting) {
      const spent = row.spentAt?.getTime() ?? 0;
      const rally = rallies.get(row.userId);
      const view = gameplay.playerView(rules, { ...toPlayFacts({ ...facts, state: row }, cooldownMs, events), rally: rally ? { since: rally.getTime() } : null });
      if (view.charges < view.cap) continue;
      remember(texted, `${row.userId}:${spent}`);
      await deps.texts.request({ userId: row.userId, ...batteryFull(view.cap), dedupeKey: `quad:battery:${canvasId}:${spent}` });
    }
  }

  /** One university's game work. Returns its texts as work for later, so a long send never holds a director back. */
  async function tickTenant(tenantId: string): Promise<(() => Promise<void>) | undefined> {
    const canvas = await repo.findCurrentCanvas(tenantId);
    if (!canvas) return;
    const rules = await inForce(tenantId);
    const cooldownMs = await cooldownInForce(p, canvas.id);
    // A Land Rush that was scheduled ahead gets its zone when it starts, from the canvas as it is then.
    // ponytail: the zone size is the rule's at that moment, not the one when the event was scheduled.
    if (rules.events.landRush.enabled) {
      const size = rules.events.landRush.zoneSize;
      for (const row of await game.pickZones(canvas.id, size, zonePicker(canvas, size))) {
        await publish(tenantId, canvas.id, { type: 'GameEventAnnounced', event: toEvent(row), now: (await game.now()).getTime() });
      }
    }
    const facts = await game.facts(canvas.id, null, NOW_ONLY);
    if (!facts) return;
    const now = facts.now.getTime();
    const events = eventsAround(rules, facts, timeZoneOf(tenantId), AHEAD_MS);
    // Calendar events are computed, not stored, so nothing "creates" them: say so when one goes live.
    for (const e of events) {
      if (e.source !== 'schedule' || !gameplay.isLive(e, now) || announced.has(e.id)) continue;
      remember(announced, e.id);
      await publish(tenantId, canvas.id, { type: 'GameEventAnnounced', event: e, now });
    }
    await direct(tenantId, canvas, rules, events, now);
    return async () => {
      for (const e of events) if (e.major && now < e.endsAt && e.startsAt - now <= TEXT_LEAD_MS) await textEvent(canvas.id, e, now);
      await textFullBatteries(canvas.id, rules, facts, cooldownMs, events);
    };
  }

  /** One pass over every university. Called a few times a minute by the listener; safe on every node at once. */
  async function tick(): Promise<void> {
    const texts: Array<() => Promise<void>> = [];
    for (const tenant of listTenants()) {
      try {
        const later = await tickTenant(tenant.id);
        if (later) texts.push(later);
      } catch (err) {
        deps.warn('quad: a game tick failed', err);
      }
    }
    // Zones, announcements and directors first, for every university; then the texts, which can be thousands of requests.
    for (const send of texts) {
      try {
        await send();
      } catch (err) {
        deps.warn('quad: sending game texts failed', err);
      }
    }
  }

  return { state, secondWind, raiseShield, overview, changeRules, setEmergency, createEvent, cancelEvent, setSeasonEnd, grantRally, tick };
}

export type Game = ReturnType<typeof createGame>;
