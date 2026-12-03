// @quad/core — Quad's arcade rules as pure functions (docs/GAMEPLAY.md). Facts in, a verdict out:
// no clock, no database, no randomness of their own (the caller passes `now` and the dice). The API
// calls them inside the canvas-serialized placement transaction with the database clock; the web
// app calls the same functions to draw what the server said and to run the practice board.
import { POWERUP_KINDS, type EventKind, type PowerupKind, type Rules } from './rules.js';
import { localParts, zonedInstant } from './time.js';

export interface Cell {
  readonly x: number;
  readonly y: number;
}

export interface Rect extends Cell {
  readonly w: number;
  readonly h: number;
}

export const inRect = (r: Rect, x: number, y: number): boolean => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
export const rectsOverlap = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// ---- Battery -----------------------------------------------------------------------------------

/** Banked placements, stored as two facts and computed on read: no job ever ticks it. */
export interface Battery {
  readonly charges: number;
  /** The instant (ms) the charge now refilling started; null when nothing is refilling. */
  readonly refillStartedAt: number | null;
}

/** A stretch of time in which a charge refills faster (`factor` < 1). */
export interface RefillWindow {
  readonly startsAt: number;
  readonly endsAt: number;
  readonly factor: number;
}

export interface SettledBattery extends Battery {
  readonly nextChargeAt: number | null;
  readonly fullAt: number | null;
}

/** When a charge that starts refilling at `from` is done, with every window on the way counted for exactly its own stretch. */
function chargeDoneAt(from: number, refillMs: number, floorMs: number, windows: readonly RefillWindow[]): number {
  let t = from;
  let left = 1;
  for (;;) {
    let factor = 1;
    let until = Infinity;
    for (const w of windows) {
      if (w.endsAt <= t) continue;
      if (w.startsAt > t) until = Math.min(until, w.startsAt);
      else {
        // Overlapping windows do not stack: the strongest one applies.
        factor = Math.min(factor, w.factor);
        until = Math.min(until, w.endsAt);
      }
    }
    // The floor limits modifiers only: it never lengthens a cooldown that is already shorter than it.
    const one = Math.max(refillMs * factor, Math.min(refillMs, floorMs));
    if (t + left * one <= until) return t + left * one;
    left -= (until - t) / one;
    t = until;
  }
}

/**
 * Bring a stored battery up to `now`. `refillMs` is one charge at the cooldown in force for this
 * player (Rally included, events not); `windows` are the event stretches that shorten it.
 * `idleSince` is when the cap last grew for a battery that was full (Rally began, a rule changed).
 */
export function settleBattery(b: Battery, now: number, cap: number, refillMs: number, floorMs: number, windows: readonly RefillWindow[], idleSince: number = now): SettledBattery {
  if (refillMs <= 0) return { charges: Math.max(b.charges, cap), refillStartedAt: null, nextChargeAt: null, fullAt: null };
  let charges = b.charges;
  let t = b.refillStartedAt ?? Math.min(idleSince, now);
  while (charges < cap) {
    const done = chargeDoneAt(t, refillMs, floorMs, windows);
    if (done > now) break;
    charges += 1;
    t = done;
  }
  if (charges >= cap) return { charges, refillStartedAt: null, nextChargeAt: null, fullAt: null };
  const nextChargeAt = chargeDoneAt(t, refillMs, floorMs, windows);
  let fullAt = nextChargeAt;
  for (let c = charges + 1; c < cap; c += 1) fullAt = chargeDoneAt(fullAt, refillMs, floorMs, windows);
  return { charges, refillStartedAt: t, nextChargeAt, fullAt };
}

/** What Rally changes for one player. */
export function playerLimits(rules: Rules, rally: boolean): { readonly cap: number; readonly refillFactor: number } {
  const on = rally && rules.rally.enabled;
  return { cap: rules.battery.cap + (on ? rules.rally.capBonus : 0), refillFactor: on ? rules.rally.refillFactor : 1 };
}

// ---- Power-ups ---------------------------------------------------------------------------------

/** Pick a power-up among the enabled ones by weight. `roll` is uniform in [0, 1). Null when none can be granted. */
export function rollPowerup(rules: Rules, roll: number): PowerupKind | null {
  const p = rules.powerups;
  const weights: ReadonlyArray<readonly [PowerupKind, number]> = [
    ['second_wind', p.secondWind.enabled ? p.secondWind.weight : 0],
    ['burst', p.burst.enabled ? p.burst.weight : 0],
    ['shield', p.shield.enabled ? p.shield.weight : 0],
  ];
  const total = weights.reduce((sum, [, w]) => sum + w, 0);
  if (total <= 0) return null;
  let at = Math.min(Math.max(roll, 0), 0.999999999) * total;
  for (const [kind, w] of weights) {
    if (at < w) return kind;
    at -= w;
  }
  return null;
}

export function isPowerup(value: unknown): value is PowerupKind {
  return POWERUP_KINDS.includes(value as PowerupKind);
}

function without(held: readonly PowerupKind[], kind: PowerupKind): PowerupKind[] {
  const i = held.indexOf(kind);
  return i < 0 ? [...held] : [...held.slice(0, i), ...held.slice(i + 1)];
}

// ---- Shields -----------------------------------------------------------------------------------

export interface Shield extends Rect {
  readonly id: string;
  readonly startsAt: number;
  readonly endsAt: number;
}

/** The block a shield on `at` covers: centred on the cell, moved (not shrunk) to stay on the canvas. */
export function shieldRect(at: Cell, size: number, width: number, height: number): Rect {
  const w = Math.min(size, width);
  const h = Math.min(size, height);
  const half = Math.floor(size / 2);
  return { x: Math.max(0, Math.min(at.x - half, width - w)), y: Math.max(0, Math.min(at.y - half, height - h)), w, h };
}

export const activeShields = (shields: readonly Shield[], now: number): Shield[] => shields.filter((s) => s.startsAt <= now && now < s.endsAt);

export type ShieldRefusal = 'overlap' | 'relock' | 'area';

/** May this block be shielded now? `shields` holds the active ones and those that ended within the relock time. */
export function shieldRefusal(rules: Rules, canvas: { readonly width: number; readonly height: number }, rect: Rect, shields: readonly Shield[], now: number): ShieldRefusal | null {
  const s = rules.powerups.shield;
  let covered = rect.w * rect.h;
  for (const other of shields) {
    const live = other.startsAt <= now && now < other.endsAt;
    if (live) covered += other.w * other.h;
    if (!rectsOverlap(rect, other)) continue;
    if (live) return 'overlap';
    if (other.endsAt <= now && now < other.endsAt + s.relockSec * 1000) return 'relock';
  }
  return covered > (canvas.width * canvas.height * s.maxAreaPct) / 100 ? 'area' : null;
}

/** The cells a Burst on `at` paints: the block around it, clipped to the canvas, shielded cells left alone. */
export function burstCells(at: Cell, size: number, width: number, height: number, shields: readonly Rect[]): Cell[] {
  const half = Math.floor(size / 2);
  const cells: Cell[] = [];
  for (let y = at.y - half; y <= at.y + half; y += 1) {
    for (let x = at.x - half; x <= at.x + half; x += 1) {
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      if (!shields.some((s) => inRect(s, x, y))) cells.push({ x, y });
    }
  }
  return cells;
}

// ---- Events ------------------------------------------------------------------------------------

export type EventSource = 'schedule' | 'director' | 'admin';

/** One swing moment. A stored event carries the numbers it was created with, so a later rule change never rewrites it. */
export interface GameEvent {
  readonly id: string;
  readonly kind: EventKind;
  readonly source: EventSource;
  /** From here the banner shows a countdown to `startsAt`. */
  readonly announcedAt: number;
  readonly startsAt: number;
  readonly endsAt: number;
  /** Power Hour, Finale: one charge refills in this share of the usual time. */
  readonly refillFactor?: number;
  /** Frenzy, Land Rush: each player may place for free this often. */
  readonly freeEverySec?: number;
  /** Land Rush: where the free placements count. Null until the event starts. */
  readonly zone?: Rect | null;
  readonly major?: boolean;
}

const MIN = 60_000;

/** The events that follow the calendar and the canvas's end, between two instants. Nothing is stored for these. */
export function scheduledEvents(rules: Rules, timeZone: string, canvasEndsAt: number | null, from: number, to: number): GameEvent[] {
  const { powerHour, finale, frenzy } = rules.events;
  const lead = frenzy.announceSec * 1000;
  const out: GameEvent[] = [];
  if (powerHour.enabled) {
    const first = localParts(from - powerHour.durationMin * MIN, timeZone);
    for (let day = first.day; ; day += 1) {
      const startsAt = zonedInstant(first.year, first.month, day, powerHour.startHour, timeZone);
      if (startsAt >= to) break;
      const endsAt = startsAt + powerHour.durationMin * MIN;
      if (endsAt > from) {
        out.push({ id: `power_hour:${startsAt}`, kind: 'power_hour', source: 'schedule', announcedAt: startsAt - lead, startsAt, endsAt, refillFactor: powerHour.refillFactor });
      }
    }
  }
  if (finale.enabled && canvasEndsAt !== null) {
    const startsAt = canvasEndsAt - finale.durationMin * MIN;
    if (canvasEndsAt > from && startsAt < to) {
      out.push({ id: `finale:${canvasEndsAt}`, kind: 'finale', source: 'schedule', announcedAt: startsAt - lead, startsAt, endsAt: canvasEndsAt, refillFactor: finale.refillFactor, major: true });
      if (frenzy.enabled && finale.frenzyMin > 0) {
        const frenzyAt = canvasEndsAt - finale.frenzyMin * MIN;
        out.push({ id: `finale_frenzy:${canvasEndsAt}`, kind: 'frenzy', source: 'schedule', announcedAt: frenzyAt - lead, startsAt: frenzyAt, endsAt: canvasEndsAt, freeEverySec: frenzy.freeEverySec });
      }
    }
  }
  return out;
}

const RULE_OF: Readonly<Record<EventKind, keyof Rules['events']>> = { power_hour: 'powerHour', finale: 'finale', frenzy: 'frenzy', land_rush: 'landRush', supply_drop: 'supplyDrop' };

/** The settings of one kind of event. */
export const eventRule = <K extends EventKind>(rules: Rules, kind: K): Rules['events'][(typeof RULE_OF)[K]] => rules.events[RULE_OF[kind]] as Rules['events'][(typeof RULE_OF)[K]];

/** Drop events of a kind that is switched off: turning a kind off stops one that is running, at once. */
export const eventsInForce = (rules: Rules, events: readonly GameEvent[]): GameEvent[] => events.filter((e) => rules.events[RULE_OF[e.kind]].enabled);

export const refillWindows = (events: readonly GameEvent[]): RefillWindow[] =>
  events.flatMap((e) => (e.refillFactor !== undefined && e.refillFactor < 1 ? [{ startsAt: e.startsAt, endsAt: e.endsAt, factor: e.refillFactor }] : []));

export const isRunning = (e: GameEvent, now: number): boolean => e.startsAt <= now && now < e.endsAt;
/** Announced or running: what the banner shows and what keeps the director quiet. */
export const isLive = (e: GameEvent, now: number): boolean => e.announcedAt <= now && now < e.endsAt;

/** When this player's next free placement of a running Frenzy or Land Rush opens. The clock is per player. */
export function nextFreeAt(event: GameEvent, freeAt: number | null): number {
  return freeAt === null || freeAt < event.startsAt ? event.startsAt : freeAt + (event.freeEverySec ?? 0) * 1000;
}

function freeEvent(events: readonly GameEvent[], now: number, at: Cell | null): GameEvent | null {
  for (const e of events) {
    if (e.freeEverySec === undefined || !isRunning(e, now)) continue;
    if (e.kind !== 'land_rush') return e;
    if (e.zone && (at === null || inRect(e.zone, at.x, at.y))) return e;
  }
  return null;
}

/**
 * The aligned zone with the most empty cells; ties go to a pick that depends only on `seed`.
 * It looks at emptiness and nothing else: not who painted there, not what.
 */
export function emptiestZone(width: number, height: number, size: number, painted: ReadonlyMap<string, number>, seed: string): Rect {
  let best: Rect[] = [];
  let most = -1;
  for (let y = 0; y < height; y += size) {
    for (let x = 0; x < width; x += size) {
      const zone = { x, y, w: Math.min(size, width - x), h: Math.min(size, height - y) };
      const empty = zone.w * zone.h - (painted.get(`${x / size},${y / size}`) ?? 0);
      if (empty > most) [most, best] = [empty, [zone]];
      else if (empty === most) best.push(zone);
    }
  }
  let hash = 2166136261; // FNV-1a over the seed
  for (let i = 0; i < seed.length; i += 1) hash = Math.imul(hash ^ seed.charCodeAt(i), 16777619);
  return best[(hash >>> 0) % Math.max(1, best.length)] ?? { x: 0, y: 0, w: Math.min(size, width), h: Math.min(size, height) };
}

// ---- A player's stored state and the commands that change it --------------------------------------

export interface PlayerState extends Battery {
  /** Placements on this canvas, for "every N-th grants a power-up". */
  readonly placements: number;
  readonly powerups: readonly PowerupKind[];
  /** The instant of the player's last free event placement. */
  readonly freeAt: number | null;
  /** The Supply Drop this player already collected from. */
  readonly supplyEventId: string | null;
}

/** What the rules need to know about one player right now. Everything else comes from `Rules`. */
export interface PlayFacts {
  readonly now: number;
  /** Null: this player has no row on this canvas yet, so they start with a full battery. */
  readonly state: PlayerState | null;
  /** An unexpired Rally buff for this canvas, and when it began. */
  readonly rally: { readonly since: number } | null;
  /** The cooldown in force on the canvas (ms): one charge's refill before Rally and events. */
  readonly cooldownMs: number;
  readonly canvas: { readonly width: number; readonly height: number };
  /** Stored and scheduled events that touch the time between the oldest refill and now. */
  readonly events: readonly GameEvent[];
  /** Active shields, plus (for raising one) those that ended within the relock time. */
  readonly shields: readonly Shield[];
}

interface Standing {
  readonly state: PlayerState;
  readonly battery: SettledBattery;
  readonly cap: number;
}

function standing(rules: Rules, f: PlayFacts): Standing {
  const { cap, refillFactor } = playerLimits(rules, f.rally !== null);
  const state = f.state ?? { charges: cap, refillStartedAt: null, placements: 0, powerups: [], freeAt: null, supplyEventId: null };
  // The emergency switch can drop the cap under what a player has banked; they keep one placement, not three.
  const charges = rules.enabled ? state.charges : Math.min(state.charges, cap);
  const battery = settleBattery({ charges, refillStartedAt: state.refillStartedAt }, f.now, cap, f.cooldownMs * refillFactor, rules.battery.minRefillSec * 1000, refillWindows(f.events), f.rally?.since);
  return { state, battery, cap };
}

function spend(b: SettledBattery, now: number): Battery {
  return { charges: b.charges - 1, refillStartedAt: b.refillStartedAt ?? now };
}

export type PlaceRefusal =
  | { readonly ok: false; readonly reason: 'cooldown'; readonly retryAfterMs: number }
  | { readonly ok: false; readonly reason: 'shielded'; readonly until: number }
  | { readonly ok: false; readonly reason: 'no_powerup' | 'nothing_to_paint' };

export interface PlaceAccepted {
  readonly ok: true;
  /** One cell, or a Burst's block. Each becomes its own PixelPlaced event. */
  readonly cells: readonly Cell[];
  /** A free event placement: no charge was spent. */
  readonly free: boolean;
  readonly burst: boolean;
  readonly earned: readonly PowerupKind[];
  /** Earned while already holding the most allowed: gone. */
  readonly lost: readonly PowerupKind[];
  readonly state: PlayerState;
}

export interface PlaceRequest {
  readonly at: Cell;
  readonly burst: boolean;
  /** Two uniform draws in [0, 1): the every-N-th grant and a Supply Drop's. */
  readonly rolls: readonly [number, number];
}

/** Decide one placement. `rules` are the rules in force (`rulesInForce`). */
export function decidePlacement(rules: Rules, f: PlayFacts, req: PlaceRequest): PlaceRefusal | PlaceAccepted {
  const { state, battery } = standing(rules, f);
  const shields = rules.powerups.shield.enabled ? activeShields(f.shields, f.now) : [];
  const wait = (...at: ReadonlyArray<number | null>): PlaceRefusal => {
    const soonest = Math.min(...at.filter((t): t is number => t !== null));
    return { ok: false, reason: 'cooldown', retryAfterMs: Math.max(1, Math.ceil(soonest - f.now)) };
  };

  let cells: readonly Cell[];
  let free = false;
  let held = [...state.powerups];
  if (req.burst) {
    if (!rules.powerups.burst.enabled || !held.includes('burst')) return { ok: false, reason: 'no_powerup' };
    cells = burstCells(req.at, rules.powerups.burst.size, f.canvas.width, f.canvas.height, shields);
    if (cells.length === 0) return { ok: false, reason: 'nothing_to_paint' };
    // A Burst always costs a charge, event or not: free placements stay one cell each.
    if (battery.charges < 1) return wait(battery.nextChargeAt);
    held = without(held, 'burst');
  } else {
    const over = shields.find((s) => inRect(s, req.at.x, req.at.y));
    if (over) return { ok: false, reason: 'shielded', until: over.endsAt };
    cells = [req.at];
    const event = freeEvent(f.events, f.now, req.at);
    const freeFrom = event ? nextFreeAt(event, state.freeAt) : null;
    free = freeFrom !== null && freeFrom <= f.now;
    if (!free && battery.charges < 1) return wait(battery.nextChargeAt, freeFrom);
  }

  const placements = state.placements + 1;
  const earned: PowerupKind[] = [];
  const lost: PowerupKind[] = [];
  const grant = (roll: number): void => {
    const kind = rollPowerup(rules, roll);
    if (!kind) return;
    if (held.length < rules.powerups.holdMax) {
      held.push(kind);
      earned.push(kind);
    } else lost.push(kind);
  };
  if (placements % rules.powerups.every === 0) grant(req.rolls[0]);
  const drop = rules.events.supplyDrop.enabled ? f.events.find((e) => e.kind === 'supply_drop' && isRunning(e, f.now)) : undefined;
  let supplyEventId = state.supplyEventId;
  if (drop && drop.id !== supplyEventId) {
    grant(req.rolls[1]);
    supplyEventId = drop.id;
  }

  const next = free ? { charges: battery.charges, refillStartedAt: battery.refillStartedAt } : spend(battery, f.now);
  return {
    ok: true,
    cells,
    free,
    burst: req.burst,
    earned,
    lost,
    state: { ...next, placements, powerups: held, freeAt: free ? f.now : state.freeAt, supplyEventId },
  };
}

export type PowerupRefusal = { readonly ok: false; readonly reason: 'no_powerup' | 'full' | ShieldRefusal };

/** Second Wind: one charge back at once. Only below the cap, so it is never wasted and never exceeds it. */
export function decideSecondWind(rules: Rules, f: PlayFacts): PowerupRefusal | { readonly ok: true; readonly state: PlayerState } {
  const { state, battery, cap } = standing(rules, f);
  if (!rules.powerups.secondWind.enabled || !state.powerups.includes('second_wind')) return { ok: false, reason: 'no_powerup' };
  if (battery.charges >= cap) return { ok: false, reason: 'full' };
  const charges = battery.charges + 1;
  return { ok: true, state: { ...state, charges, refillStartedAt: charges >= cap ? null : battery.refillStartedAt, powerups: without(state.powerups, 'second_wind') } };
}

/** Shield: close the block around `at` to everyone, the owner included, for a while. */
export function decideShield(rules: Rules, f: PlayFacts, at: Cell): PowerupRefusal | { readonly ok: true; readonly rect: Rect; readonly endsAt: number; readonly state: PlayerState } {
  const { state, battery } = standing(rules, f);
  const s = rules.powerups.shield;
  if (!s.enabled || !state.powerups.includes('shield')) return { ok: false, reason: 'no_powerup' };
  const rect = shieldRect(at, s.size, f.canvas.width, f.canvas.height);
  const refusal = shieldRefusal(rules, f.canvas, rect, f.shields, f.now);
  if (refusal) return { ok: false, reason: refusal };
  return {
    ok: true,
    rect,
    endsAt: f.now + s.durationSec * 1000,
    state: { ...state, charges: battery.charges, refillStartedAt: battery.refillStartedAt, powerups: without(state.powerups, 'shield') },
  };
}

/** What one player sees: every time and amount here is the server's. */
export interface PlayerView {
  readonly charges: number;
  readonly cap: number;
  readonly refillStartedAt: number | null;
  readonly nextChargeAt: number | null;
  readonly fullAt: number | null;
  readonly powerups: readonly PowerupKind[];
  /** Placements toward the next power-up, out of `rules.powerups.every`. */
  readonly progress: number;
  /** During a Frenzy or Land Rush: when this player's next free placement opens. */
  readonly freeAt: number | null;
  readonly rally: boolean;
}

export function playerView(rules: Rules, f: PlayFacts): PlayerView {
  const { state, battery, cap } = standing(rules, f);
  const event = freeEvent(f.events, f.now, null);
  return {
    charges: battery.charges,
    cap,
    refillStartedAt: battery.refillStartedAt,
    nextChargeAt: battery.nextChargeAt,
    fullAt: battery.fullAt,
    powerups: state.powerups,
    progress: state.placements % rules.powerups.every,
    freeAt: event ? nextFreeAt(event, state.freeAt) : null,
    rally: f.rally !== null && rules.rally.enabled,
  };
}

// ---- The game director ---------------------------------------------------------------------------

export interface DirectorInputs {
  readonly now: number;
  readonly timeZone: string;
  /** Placements in the last 10 full minutes and the last 60 (which include those 10). */
  readonly last10: number;
  readonly last60: number;
  /** Signed-in players connected over WebSocket to this canvas. */
  readonly players: number;
  /** Stored and scheduled events around now. */
  readonly events: readonly GameEvent[];
  /** Director events already started this local calendar day. */
  readonly firedToday: number;
  /** The earliest the next director event may start (last one's start, plus the gap, plus its jitter). */
  readonly notBefore: number | null;
  /** Uniform in [0, 1): Frenzy or Supply Drop when the canvas is quiet. */
  readonly pick: number;
}

export type DirectorReason = 'disabled' | 'finale' | 'event_running' | 'night' | 'no_player' | 'daily_limit' | 'gap' | 'steady' | 'kind_disabled' | 'quiet' | 'busy';

export interface DirectorDecision {
  readonly fire: 'frenzy' | 'supply_drop' | 'land_rush' | null;
  readonly reason: DirectorReason;
}

/** One minute's decision. Every guard that says no names itself, so the stored record explains every quiet minute. */
export function directorDecision(rules: Rules, i: DirectorInputs): DirectorDecision {
  const d = rules.director;
  const no = (reason: DirectorReason): DirectorDecision => ({ fire: null, reason });
  if (!rules.enabled || !d.enabled) return no('disabled');
  if (i.events.some((e) => e.kind === 'finale' && isRunning(e, i.now))) return no('finale');
  // Not while anything is announced or running, and not when something would begin before an event
  // started now could end: two events never share a minute.
  const { frenzy, supplyDrop, landRush } = rules.events;
  const longest = Math.max(frenzy.announceSec + frenzy.durationSec, supplyDrop.announceSec + supplyDrop.durationSec, landRush.announceSec + landRush.durationSec) * 1000;
  if (i.events.some((e) => e.announcedAt < i.now + longest && i.now < e.endsAt)) return no('event_running');
  const hour = localParts(i.now, i.timeZone).hour;
  const night = d.quietFromHour <= d.quietUntilHour ? hour >= d.quietFromHour && hour < d.quietUntilHour : hour >= d.quietFromHour || hour < d.quietUntilHour;
  if (night) return no('night');
  // Nobody connected: an event would fire into an empty room. This stands in for a placement floor,
  // so a five-player canvas still gets events whenever one of the five is there.
  if (i.players < 1) return no('no_player');
  if (i.firedToday >= d.maxPerDay) return no('daily_limit');
  if (i.notBefore !== null && i.now < i.notBefore) return no('gap');
  // Compare rates: the last 10 minutes against the hour's average 10 minutes.
  const recent = i.last10 * 6;
  if (recent > i.last60 * (1 + d.highPct / 100)) return landRush.enabled ? { fire: 'land_rush', reason: 'busy' } : no('kind_disabled');
  // An hour with no placement at all and someone watching is as quiet as a canvas gets.
  if (recent < i.last60 * (1 - d.lowPct / 100) || i.last60 === 0) {
    const options = [...(frenzy.enabled ? (['frenzy'] as const) : []), ...(supplyDrop.enabled ? (['supply_drop'] as const) : [])];
    const fire = options[Math.min(options.length - 1, Math.floor(i.pick * options.length))];
    return fire ? { fire, reason: 'quiet' } : no('kind_disabled');
  }
  return no('steady');
}
