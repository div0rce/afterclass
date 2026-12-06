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

/**
 * One spent charge on its way back. Both instants are fixed the moment the charge is spent and are
 * never recomputed: not when the canvas gets busier or quieter, not when an event starts or ends,
 * not when a rule changes.
 */
export interface Refill {
  /** When the charge was spent (ms). */
  readonly from: number;
  /** When it is back (ms). */
  readonly until: number;
}

/**
 * A bank of charges that come back independently. A charge is available unless it is listed in
 * `refills` with a deadline still ahead; charges regenerate side by side, never in a queue, and no
 * job ticks them: the count is read off the stored deadlines.
 */
export interface Battery {
  readonly refills: readonly Refill[];
  /** When a charge was last spent: what the plain cooldown counts from. */
  readonly spentAt: number | null;
}

export interface SettledBattery {
  readonly charges: number;
  /** The charges still on their way back at `now`, soonest first. */
  readonly refills: readonly Refill[];
  /** When the count next goes up; null when full. */
  readonly nextChargeAt: number | null;
  readonly fullAt: number | null;
}

/** Read a stored battery at `now`: what is available and when each spent charge is back. */
export function settleBattery(b: Battery, now: number, cap: number): SettledBattery {
  const refills = b.refills.filter((r) => r.until > now).sort((x, y) => x.until - y.until);
  // A cap lowered under what is already spent leaves the deadlines alone: the count just stays at zero for longer.
  const waiting = refills[Math.max(0, refills.length - cap)];
  return { charges: Math.max(0, cap - refills.length), refills, nextChargeAt: waiting?.until ?? null, fullAt: refills.at(-1)?.until ?? null };
}

/**
 * The plain cooldown, exactly as it was before the battery: one placement, then wait out the
 * cooldown in force NOW, counted from the last placement. Used when the arcade rules are off.
 */
export function settlePlain(b: Battery, now: number, cooldownMs: number): SettledBattery {
  const until = b.spentAt === null ? null : b.spentAt + cooldownMs;
  if (until === null || b.spentAt === null || until <= now) return { charges: 1, refills: [], nextChargeAt: null, fullAt: null };
  return { charges: 0, refills: [{ from: b.spentAt, until }], nextChargeAt: until, fullAt: until };
}

/**
 * How long a charge spent right now takes to come back: this player's cooldown at this moment
 * (`ownMs`: the canvas cooldown in force, Rally included), shortened by the strongest refill event
 * running at this moment. `floorMs` limits the events only: they never bring a refill under it, or
 * under the player's own cooldown when that is already shorter. Rally is not an event and always applies.
 */
export function refillMs(ownMs: number, floorMs: number, events: readonly GameEvent[], now: number): number {
  let factor = 1;
  // Overlapping events do not stack: the strongest one applies.
  for (const e of events) if (e.refillFactor !== undefined && isRunning(e, now)) factor = Math.min(factor, e.refillFactor);
  return Math.max(ownMs * factor, Math.min(ownMs, floorMs));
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

/** Whether a kind is switched on. A held power-up of a switched-off kind is kept, but cannot be used or seen until it is back. */
export function powerupEnabled(rules: Rules, kind: PowerupKind): boolean {
  const p = rules.powerups;
  return kind === 'second_wind' ? p.secondWind.enabled : kind === 'burst' ? p.burst.enabled : p.shield.enabled;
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
  /** Frenzy: each player may place for free this often. */
  readonly freeEverySec?: number;
  /** Land Rush: inside this block every placement is free, as many as a player makes. Null until the event starts. */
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

export const isRunning = (e: GameEvent, now: number): boolean => e.startsAt <= now && now < e.endsAt;
/** Announced or running: what the banner shows and what keeps the director quiet. */
export const isLive = (e: GameEvent, now: number): boolean => e.announcedAt <= now && now < e.endsAt;

/** When this player's next free placement of a running Frenzy opens. The clock is per player. */
export function nextFreeAt(event: GameEvent, freeAt: number | null): number {
  return freeAt === null || freeAt < event.startsAt ? event.startsAt : freeAt + (event.freeEverySec ?? 0) * 1000;
}

/** The running Frenzy, if any: free placements anywhere, paced per player. */
export const runningFrenzy = (events: readonly GameEvent[], now: number): GameEvent | null =>
  events.find((e) => e.kind !== 'land_rush' && e.freeEverySec !== undefined && isRunning(e, now)) ?? null;

/**
 * The running Land Rush whose zone holds `at`, if any. Inside it every placement is free: no
 * charge, no cooldown, no count. What bounds it is the event's own clock and the API's request limits.
 */
export const rushAt = (events: readonly GameEvent[], now: number, at: Cell): GameEvent | null =>
  events.find((e) => e.kind === 'land_rush' && isRunning(e, now) && e.zone != null && inRect(e.zone, at.x, at.y)) ?? null;

/**
 * The aligned zone with the most empty cells; ties go to a pick that depends only on `seed`.
 * It looks at emptiness and nothing else: not who painted there, not what. It always answers: on a
 * canvas with no empty cell left every zone ties and one is picked, so a full canvas still gets its
 * Land Rush and the fight is over painted ground.
 * Only whole zones compete, so a nearly full canvas does not send every rush to a sliver at the edge.
 * ponytail: the strip past the last whole zone never hosts a rush; anchor a last zone to the edge if that matters.
 */
export function emptiestZone(width: number, height: number, size: number, painted: ReadonlyMap<string, number>, seed: string): Rect {
  let best: Rect[] = [];
  let most = -1;
  // A canvas smaller than one zone is one (clipped) zone.
  const [cols, rows] = [Math.max(1, Math.floor(width / size)), Math.max(1, Math.floor(height / size))];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const [x, y] = [col * size, row * size];
      const zone = { x, y, w: Math.min(size, width - x), h: Math.min(size, height - y) };
      const empty = zone.w * zone.h - (painted.get(`${col},${row}`) ?? 0);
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
  /** Placements on this canvas that count toward "every N-th grants a power-up" (Land Rush ones do not). */
  readonly placements: number;
  readonly powerups: readonly PowerupKind[];
  /** The instant of the player's last free Frenzy placement. */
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
  /** The cooldown in force on the canvas at this moment (ms): what a charge spent now takes, before Rally and events. */
  readonly cooldownMs: number;
  readonly canvas: { readonly width: number; readonly height: number };
  /** Stored and scheduled events that are running or announced. */
  readonly events: readonly GameEvent[];
  /** Active shields, plus (for raising one) those that ended within the relock time. */
  readonly shields: readonly Shield[];
}

interface Standing {
  readonly state: PlayerState;
  readonly battery: SettledBattery;
  readonly cap: number;
  /** What a charge spent at `now` takes to come back. */
  readonly refill: number;
}

const FRESH: PlayerState = { refills: [], spentAt: null, placements: 0, powerups: [], freeAt: null, supplyEventId: null };

function standing(rules: Rules, f: PlayFacts): Standing {
  const { cap, refillFactor } = playerLimits(rules, f.rally !== null);
  const state = f.state ?? FRESH;
  // The emergency switch (and a deployment with no rules) is the plain cooldown, judged as it always was.
  if (!rules.enabled) return { state, battery: settlePlain(state, f.now, f.cooldownMs), cap, refill: f.cooldownMs };
  return { state, battery: settleBattery(state, f.now, cap), cap, refill: refillMs(f.cooldownMs * refillFactor, rules.battery.minRefillSec * 1000, f.events, f.now) };
}

/** Spend one charge at `now`: it gets its own deadline, and nothing already stored moves. */
function spend(s: Standing, now: number): Battery {
  return { refills: s.refill > 0 ? [...s.battery.refills, { from: now, until: now + s.refill }] : s.battery.refills, spentAt: now };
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
  const here = standing(rules, f);
  const { state, battery } = here;
  const shields = rules.powerups.shield.enabled ? activeShields(f.shields, f.now) : [];
  const wait = (...at: ReadonlyArray<number | null>): PlaceRefusal => {
    const soonest = Math.min(...at.filter((t): t is number => t !== null));
    return { ok: false, reason: 'cooldown', retryAfterMs: Math.max(1, Math.ceil(soonest - f.now)) };
  };

  let cells: readonly Cell[];
  let free = false;
  let rush = false;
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
    rush = rushAt(f.events, f.now, req.at) !== null;
    const frenzy = rush ? null : runningFrenzy(f.events, f.now);
    const freeFrom = frenzy ? nextFreeAt(frenzy, state.freeAt) : null;
    free = rush || (freeFrom !== null && freeFrom <= f.now);
    if (!free && battery.charges < 1) return wait(battery.nextChargeAt, freeFrom);
  }

  // A Land Rush placement is outside every count: no charge, no Frenzy clock, and no step toward a
  // power-up, so an event with no placement limit cannot be turned into a power-up tap.
  const placements = state.placements + (rush ? 0 : 1);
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
  if (!rush && placements % rules.powerups.every === 0) grant(req.rolls[0]);
  const drop = rules.events.supplyDrop.enabled ? f.events.find((e) => e.kind === 'supply_drop' && isRunning(e, f.now)) : undefined;
  let supplyEventId = state.supplyEventId;
  if (drop && drop.id !== supplyEventId) {
    grant(req.rolls[1]);
    supplyEventId = drop.id;
  }

  // A free placement leaves the battery exactly as stored: same charges, same deadlines.
  const next: Battery = free ? { refills: state.refills, spentAt: state.spentAt } : spend(here, f.now);
  return {
    ok: true,
    cells,
    free,
    burst: req.burst,
    earned,
    lost,
    state: { ...next, placements, powerups: held, freeAt: free && !rush ? f.now : state.freeAt, supplyEventId },
  };
}

export type PowerupRefusal = { readonly ok: false; readonly reason: 'no_powerup' | 'full' | ShieldRefusal };

/** Second Wind: the charge that was furthest from coming back is back at once. Only below the cap, so it is never wasted. */
export function decideSecondWind(rules: Rules, f: PlayFacts): PowerupRefusal | { readonly ok: true; readonly state: PlayerState } {
  const { state, battery, cap } = standing(rules, f);
  if (!rules.powerups.secondWind.enabled || !state.powerups.includes('second_wind')) return { ok: false, reason: 'no_powerup' };
  if (battery.charges >= cap || battery.refills.length === 0) return { ok: false, reason: 'full' };
  return { ok: true, state: { ...state, refills: battery.refills.slice(0, -1), powerups: without(state.powerups, 'second_wind') } };
}

/** Shield: close the block around `at` to everyone, the owner included, for a while. */
export function decideShield(rules: Rules, f: PlayFacts, at: Cell): PowerupRefusal | { readonly ok: true; readonly rect: Rect; readonly endsAt: number; readonly state: PlayerState } {
  const { state } = standing(rules, f);
  const s = rules.powerups.shield;
  if (!s.enabled || !state.powerups.includes('shield')) return { ok: false, reason: 'no_powerup' };
  const rect = shieldRect(at, s.size, f.canvas.width, f.canvas.height);
  const refusal = shieldRefusal(rules, f.canvas, rect, f.shields, f.now);
  if (refusal) return { ok: false, reason: refusal };
  return { ok: true, rect, endsAt: f.now + s.durationSec * 1000, state: { ...state, powerups: without(state.powerups, 'shield') } };
}

/** What one player sees: every time and amount here is the server's. */
export interface PlayerView {
  readonly charges: number;
  readonly cap: number;
  /** Each spent charge on its way back, soonest first, with the instant it was spent and the instant it returns. */
  readonly refills: readonly Refill[];
  readonly nextChargeAt: number | null;
  readonly fullAt: number | null;
  readonly powerups: readonly PowerupKind[];
  /** Placements toward the next power-up, out of `rules.powerups.every`. */
  readonly progress: number;
  /** During a Frenzy: when this player's next free placement opens. */
  readonly freeAt: number | null;
  readonly rally: boolean;
}

export function playerView(rules: Rules, f: PlayFacts): PlayerView {
  const { state, battery, cap } = standing(rules, f);
  const frenzy = runningFrenzy(f.events, f.now);
  return {
    charges: battery.charges,
    cap,
    refills: battery.refills,
    nextChargeAt: battery.nextChargeAt,
    fullAt: battery.fullAt,
    powerups: state.powerups.filter((kind) => powerupEnabled(rules, kind)),
    progress: state.placements % rules.powerups.every,
    freeAt: frenzy ? nextFreeAt(frenzy, state.freeAt) : null,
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
