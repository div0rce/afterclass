// apps/web — the arcade layer of the game screen, pure (no DOM/React): what the battery, the event
// banner and the Place button say (docs/GAMEPLAY.md). Every instant is the server's; the browser only
// adds the offset it measured when an answer arrived, and the server still decides every placement.
import { gameplay, type ws } from '@quad/core';
import { isRecord } from '@/lib/api-response';
import { formatCountdown } from './cooldown';

export type Game = gameplay.GameStateResponse;
export type Me = gameplay.PlayerView;
export type GameMessage = ws.GameEventAnnounced | ws.GameEventCancelled | ws.ShieldRaised | ws.GameRulesChanged;

const num = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const numOrNull = (value: unknown): boolean => value === null || num(value);

function isRect(value: unknown): value is gameplay.Rect {
  return isRecord(value) && num(value['x']) && num(value['y']) && num(value['w']) && num(value['h']);
}

export function isGameEvent(value: unknown): value is gameplay.GameEvent {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['kind'] === 'string' &&
    value['kind'] in gameplay.EVENT_NAMES &&
    num(value['announcedAt']) &&
    num(value['startsAt']) &&
    num(value['endsAt']) &&
    (value['zone'] === undefined || value['zone'] === null || isRect(value['zone']))
  );
}

export function isShield(value: unknown): value is gameplay.ShieldView {
  return isRecord(value) && isRect(value) && typeof value['id'] === 'string' && num(value['endsAt']);
}

const isRefill = (value: unknown): value is gameplay.Refill => isRecord(value) && num(value['from']) && num(value['until']);

export function isPlayerView(value: unknown): value is Me {
  return (
    isRecord(value) &&
    num(value['charges']) &&
    num(value['cap']) &&
    Array.isArray(value['refills']) &&
    value['refills'].every(isRefill) &&
    numOrNull(value['nextChargeAt']) &&
    numOrNull(value['fullAt']) &&
    numOrNull(value['freeAt']) &&
    num(value['progress']) &&
    Array.isArray(value['powerups']) &&
    value['powerups'].every(gameplay.isPowerup)
  );
}

export function isGameState(value: unknown): value is Game {
  if (!isRecord(value) || !num(value['now']) || !num(value['cooldownMs']) || !isRecord(value['rules'])) return false;
  const rules = value['rules'];
  if (!isRecord(rules['battery']) || !isRecord(rules['powerups']) || !isRecord(rules['events']) || !isRecord(rules['rally'])) return false;
  if (!Array.isArray(value['events']) || !value['events'].every(isGameEvent)) return false;
  if (!Array.isArray(value['shields']) || !value['shields'].every(isShield)) return false;
  return value['me'] === undefined || isPlayerView(value['me']);
}

/** The arcade part of a placement result, or of a power-up's. */
export function isPlacementGame(value: unknown): value is gameplay.PlacementGame {
  const kinds = (list: unknown): boolean => Array.isArray(list) && list.every(gameplay.isPowerup);
  return isRecord(value) && typeof value['free'] === 'boolean' && kinds(value['earned']) && kinds(value['lost']) && (value['me'] === undefined || isPlayerView(value['me']));
}

export function isPowerupResponse(value: unknown): value is gameplay.PowerupResponse {
  return isRecord(value) && gameplay.isPowerup(value['used']) && num(value['now']) && (value['shield'] === undefined || isShield(value['shield'])) && (value['me'] === undefined || isPlayerView(value['me']));
}

/** A live message folded into what the screen holds. A rules change is not here: the screen asks again. */
export function applyGameMessage(game: Game, message: GameMessage): Game {
  switch (message.type) {
    case 'GameEventAnnounced':
      return { ...game, events: [...game.events.filter((e) => e.id !== message.event.id), message.event].sort((a, b) => a.startsAt - b.startsAt) };
    case 'GameEventCancelled':
      return { ...game, events: game.events.filter((e) => e.id !== message.id) };
    case 'ShieldRaised':
      return { ...game, shields: [...game.shields.filter((s) => s.id !== message.shield.id), message.shield] };
    default:
      return game;
  }
}

/** The one event the banner shows: what is running (ending soonest) before what is announced. */
export function bannerEvent(events: readonly gameplay.GameEvent[], now: number): gameplay.GameEvent | null {
  const live = events.filter((e) => gameplay.isLive(e, now));
  const running = live.filter((e) => gameplay.isRunning(e, now)).sort((a, b) => a.endsAt - b.endsAt);
  // The closing Frenzy says more than the Finale it sits inside.
  return running.find((e) => e.freeEverySec !== undefined) ?? running[0] ?? live.sort((a, b) => a.startsAt - b.startsAt)[0] ?? null;
}

const faster = (factor: number | undefined): string => (factor && factor < 1 ? `charges refill ${Math.round((1 / factor) * 10) / 10}× faster` : 'charges refill faster');

/** What an event does, in the words the banner and the rules sheet share. */
export function eventEffect(event: gameplay.GameEvent): string {
  switch (event.kind) {
    case 'power_hour':
    case 'finale':
      return faster(event.refillFactor);
    case 'frenzy':
      return `a free pixel every ${event.freeEverySec ?? 0}s`;
    case 'land_rush':
      return 'every pixel in the marked zone is free';
    case 'supply_drop':
      return 'place once for a power-up';
  }
}

export interface Banner {
  readonly id: string;
  readonly kind: gameplay.EventKind;
  readonly running: boolean;
  readonly title: string;
  readonly detail: string;
  /** "1:42": to the start while announced, to the end while running. */
  readonly countdown: string;
  readonly zone: gameplay.Rect | null;
}

export function banner(events: readonly gameplay.GameEvent[], now: number): Banner | null {
  const event = bannerEvent(events, now);
  if (!event) return null;
  const running = gameplay.isRunning(event, now);
  return {
    id: event.id,
    kind: event.kind,
    running,
    title: gameplay.EVENT_NAMES[event.kind],
    detail: running ? eventEffect(event) : 'starts soon',
    countdown: formatCountdown((running ? event.endsAt : event.startsAt) - now),
    zone: running ? (event.zone ?? null) : null,
  };
}

export const shieldAt = (shields: readonly gameplay.ShieldView[], cell: gameplay.Cell | null, now: number): gameplay.ShieldView | null =>
  (cell && shields.find((s) => now < s.endsAt && gameplay.inRect(s, cell.x, cell.y))) || null;

export interface Turn {
  /** A placement on `cell` would be accepted now, as far as the screen knows. */
  readonly can: boolean;
  /** ...and would cost no charge. */
  readonly free: boolean;
  /** Otherwise: how long until one would be. */
  readonly waitMs: number;
}

/** Whether the player can place now: a banked charge, or a free event placement on this cell. */
export function turn(game: Game, cell: gameplay.Cell | null, now: number, burst = false): Turn {
  const me = game.me;
  if (!me) return { can: true, free: false, waitMs: 0 };
  // A Land Rush has no pace and no limit: inside its zone every placement is free, one after another.
  if (!burst && game.events.some((e) => e.kind === 'land_rush' && gameplay.isRunning(e, now) && e.zone != null && (cell === null || gameplay.inRect(e.zone, cell.x, cell.y)))) {
    return { can: true, free: true, waitMs: 0 };
  }
  const charged = me.charges > 0 || (me.nextChargeAt !== null && me.nextChargeAt <= now);
  // The server sets freeAt only for a Frenzy running when it answered. One that started since (the
  // standing was read before it) gives its first free pixel at its start, as nextFreeAt does.
  const frenzy = burst ? null : gameplay.runningFrenzy(game.events, now);
  const freeFrom = frenzy ? (me.freeAt ?? frenzy.startsAt) : null;
  if (freeFrom !== null && freeFrom <= now) return { can: true, free: true, waitMs: 0 };
  if (charged) return { can: true, free: false, waitMs: 0 };
  const soonest = Math.min(me.nextChargeAt ?? Infinity, freeFrom ?? Infinity);
  // Nothing to count down to: let the press through and the server answer.
  return Number.isFinite(soonest) ? { can: false, free: false, waitMs: Math.max(0, soonest - now) } : { can: true, free: false, waitMs: 0 };
}

const filled = (r: gameplay.Refill, now: number): number => (r.until <= r.from ? 1 : Math.max(0, Math.min(1, (now - r.from) / (r.until - r.from))));

/**
 * How full each pip is, 0 to 1: the banked charges first, then every charge on its way back, soonest
 * first. Each one fills on its own timer, side by side.
 */
export function pipFills(me: Me, now: number): number[] {
  // With more on the way than the battery holds (the cap was lowered), the last `cap` are the ones that land in it.
  const coming = me.refills.slice(Math.max(0, me.refills.length - me.cap)).map((r) => filled(r, now));
  return [...Array.from({ length: Math.min(me.charges, me.cap) }, () => 1), ...coming, ...Array.from({ length: me.cap }, () => 0)].slice(0, me.cap);
}

/** How far along the next charge to land is, 0 to 1 (for the ring on the Place button). */
export function refillProgress(me: Me, now: number): number {
  return pipFills(me, now).find((fill) => fill < 1) ?? 0;
}

export function batteryLabel(me: Me, now: number): string {
  const count = `${me.charges} of ${me.cap} charges`;
  if (me.nextChargeAt === null || me.charges >= me.cap) return `${count}, full`;
  return `${count}, next in ${formatCountdown(Math.max(1000, me.nextChargeAt - now))}`;
}

/** When the screen should ask the server again: a charge lands, or an event starts or ends (refill times change). */
export function refreshAt(game: Game, now: number): number | null {
  const times = [game.me?.nextChargeAt ?? null, ...game.events.flatMap((e) => [e.startsAt, e.endsAt])].filter((t): t is number => t !== null && t > now);
  return times.length > 0 ? Math.min(...times) : null;
}

/** The block an armed power-up would cover around `cell`, for the preview on the board. */
export function armedRect(game: Game, armed: gameplay.PowerupKind | null, cell: gameplay.Cell | null, width: number, height: number): gameplay.Rect | null {
  if (!cell || !armed || armed === 'second_wind') return null;
  if (armed === 'shield') return gameplay.shieldRect(cell, game.rules.powerups.shield.size, width, height);
  const half = Math.floor(game.rules.powerups.burst.size / 2);
  const x = Math.max(0, cell.x - half);
  const y = Math.max(0, cell.y - half);
  return { x, y, w: Math.min(width, cell.x + half + 1) - x, h: Math.min(height, cell.y + half + 1) - y };
}

export const REFUSALS: Readonly<Record<string, string>> = {
  shielded: 'That spot is shielded. Nobody can paint there until it drops.',
  no_powerup: "You don't have that power-up any more.",
  nothing_to_paint: 'Every cell there is shielded. Pick another spot.',
  full: 'Your battery is already full. Save it for later.',
  overlap: 'A shield is already up there.',
  relock: 'That spot was shielded a moment ago. It has to stay open for a while first.',
  area: 'Too much of the canvas is shielded right now. Try again when one drops.',
};

/** What to say when the server refuses a play (`409` with `details.reason`). */
export const refusalMessage = (reason: unknown): string | undefined => (typeof reason === 'string' ? REFUSALS[reason] : undefined);

/** One pixel and nothing more to tell: the landing on the board has already shown it. */
export const PLACED = 'Pixel placed.';

/** What a placement did, said once over the board. */
export function placedMessage(cells: number, game: gameplay.PlacementGame | undefined): string {
  const parts = [cells > 1 ? `Burst landed: ${cells} pixels.` : game?.free ? 'Free pixel placed.' : PLACED];
  for (const kind of game?.earned ?? []) parts.push(`You earned ${gameplay.POWERUP_NAMES[kind]}.`);
  for (const kind of game?.lost ?? []) parts.push(`Slots full: a ${gameplay.POWERUP_NAMES[kind]} was lost.`);
  return parts.join(' ');
}

/**
 * Quad Pulse's jump (ADR-0022): `?at=x,y,w,h` from the homepage card, the region to open the canvas on.
 * Anything malformed, empty or off the board is ignored (null); a region that runs past an edge is cut to it.
 */
export function jumpTarget(search: string, width: number, height: number): gameplay.Rect | null {
  const raw = new URLSearchParams(search).get('at');
  if (!raw || !/^\d{1,5}(,\d{1,5}){3}$/.test(raw)) return null;
  const [x, y, w, h] = raw.split(',').map(Number) as [number, number, number, number];
  if (w < 1 || h < 1 || x >= width || y >= height) return null;
  return { x, y, w: Math.min(w, width - x), h: Math.min(h, height - y) };
}
