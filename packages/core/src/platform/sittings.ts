// @quad/core — sittings (docs/ANALYTICS.md §13.9, ADR-0032). A sitting is one signed-in player's
// unbroken time on Afterclass: it opens with the first page shown, takes in every page shown and thing
// done after it, and closes when nothing has arrived for half an hour. What is kept of one is small:
// when it ran, how long the page was in front, which pages it reached, where it did something, and
// where it ended.
//
// Pure: no I/O and no clock. The API holds open sittings in memory and feeds this the signals.
import type { Rate } from './growth.js';
import { wilson } from './growth-report.js';
import { isViewSurface, type ViewSurface } from './surfaces.js';

/** With nothing from a player for this long, their sitting is over. */
export const SITTING_IDLE_MS = 30 * 60_000;
/** A stored sitting is deleted this many days after it began (docs/PRIVACY.md §5). */
export const SITTING_KEEP_DAYS = 30;

/**
 * The things a player does that a sitting counts, by the route that does them. A fixed list: a
 * sitting can only hold ids from here, never a path, a handle or anything a browser sent.
 * `surface` is the page the thing belongs to.
 */
export const DID_ROUTES = [
  { method: 'POST', route: '/api/v1/canvas/current/pixels', did: 'quad.place', surface: 'canvas' },
  { method: 'POST', route: '/api/v1/daily/answer', did: 'daily.answer', surface: 'daily' },
  { method: 'POST', route: '/api/v1/daily/shared', did: 'daily.share', surface: 'daily' },
  { method: 'POST', route: '/api/v1/feed/mix/:id', did: 'feed.card', surface: 'feed', when: 'done' },
  { method: 'POST', route: '/api/v1/feed/said', did: 'feed.said', surface: 'feed' },
  { method: 'POST', route: '/api/v1/quick', did: 'quick.lock', surface: 'feed' },
  { method: 'POST', route: '/api/v1/moments/:id/try', did: 'moment.try', surface: 'feed' },
  { method: 'PUT', route: '/api/v1/room/placements/:itemId', did: 'room.place', surface: 'room' },
  { method: 'POST', route: '/api/v1/household/turns/:id/done', did: 'household.chore', surface: 'household' },
  { method: 'POST', route: '/api/v1/room/loans', did: 'room.loan', surface: 'room' },
  { method: 'POST', route: '/api/v1/rooms/:handle/stamp', did: 'room.stamp', surface: 'room.visit' },
  { method: 'POST', route: '/api/v1/drops/:code/claim', did: 'drop.claim', surface: 'drop' },
  { method: 'POST', route: '/api/v1/drops/:code/tap', did: 'drop.tap', surface: 'drop' },
  { method: 'POST', route: '/api/v1/bracket/vote', did: 'bracket.vote', surface: 'bracket' },
  { method: 'POST', route: '/api/v1/party/rooms', did: 'party.open', surface: 'party' },
  { method: 'POST', route: '/api/v1/party/rooms/:code/join', did: 'party.join', surface: 'party.room' },
  { method: 'POST', route: '/api/v1/party/rooms/:code/start', did: 'party.start', surface: 'party.room' },
  { method: 'POST', route: '/api/v1/rps/matches/:id/commit', did: 'rps.throw', surface: 'rps.tournament' },
  { method: 'POST', route: '/api/v1/rps/matches/:id/predict', did: 'rps.predict', surface: 'rps.tournament' },
  { method: 'POST', route: '/api/v1/store/checkout', did: 'store.checkout', surface: 'store' },
  { method: 'POST', route: '/api/v1/plus/checkout', did: 'plus.checkout', surface: 'plus' },
  { method: 'POST', route: '/api/v1/market/buy', did: 'market.buy', surface: 'market' },
  { method: 'POST', route: '/api/v1/workshop', did: 'workshop.submit', surface: 'workshop' },
  { method: 'POST', route: '/api/v1/shares', did: 'share', surface: 'invite' },
  { method: 'POST', route: '/api/v1/ground/ask', did: 'ground.day', surface: 'ground' },
  { method: 'POST', route: '/api/v1/list/runs', did: 'list.play', surface: 'list' },
  { method: 'PUT', route: '/api/v1/clubs/events/:id/going', did: 'club.going', surface: 'whats-on' },
] as const satisfies ReadonlyArray<{ method: string; route: string; did: string; surface: ViewSurface; when?: string }>;

/** Things done that no one route names: a match over a socket, and a solo run, whose route says which game. The server signals them itself. */
export const DID_LIVE = ['duel.play', 'run.play'] as const;

export type Did = (typeof DID_ROUTES)[number]['did'] | (typeof DID_LIVE)[number];

const DID_IDS: readonly string[] = [...DID_ROUTES.map((d) => d.did), ...DID_LIVE];
export const isDid = (raw: unknown): raw is Did => typeof raw === 'string' && DID_IDS.includes(raw);

/** The thing done by a request to this route, or null when the route is not one a sitting counts. */
export function didOf(method: string, route: string, body?: unknown): { readonly did: Did; readonly surface: ViewSurface } | null {
  const hit: { readonly method: string; readonly route: string; readonly did: Did; readonly surface: ViewSurface; readonly when?: string } | undefined = DID_ROUTES.find((d) => d.method === method && d.route === route);
  if (!hit) return null;
  // A route that also carries passive reports (the feed's time on a card) counts only when the body
  // says the thing was done: `when` names the field that must be true.
  if (hit.when && !(typeof body === 'object' && body !== null && (body as Record<string, unknown>)[hit.when] === true)) return null;
  return { did: hit.did, surface: hit.surface };
}

/** What reaches a sitting: a page was shown, a thing was done, or the page left the front of the screen. */
export type SittingSignal =
  | { readonly kind: 'view'; readonly surface: ViewSurface }
  | { readonly kind: 'did'; readonly surface: ViewSurface; readonly did: Did }
  /** `ms`: how long the page says it was in front since it last said so. */
  | { readonly kind: 'left'; readonly surface: ViewSurface; readonly ms: number };

/** A sitting still open. Plain data, so it can sit in a map and be closed by a timer. */
export interface OpenSitting {
  readonly startedAt: number;
  /** The last signal's time; the sitting ends here when it closes. */
  readonly lastAt: number;
  /** Time in front that has been reported and believed. */
  readonly activeMs: number;
  /** Up to when time in front has been counted: a later report cannot claim time before this. */
  readonly countedUntil: number;
  readonly views: number;
  readonly did: number;
  /** Distinct pages shown, in the order first reached. */
  readonly reached: readonly ViewSurface[];
  /** Distinct pages something was done on. */
  readonly didOn: readonly ViewSurface[];
  readonly firstSurface: ViewSurface;
  readonly lastSurface: ViewSurface;
  readonly lastDid: Did | null;
}

/** A sitting that is over: what is stored. */
export interface ClosedSitting {
  readonly startedAt: number;
  readonly endedAt: number;
  readonly activeMs: number;
  readonly views: number;
  readonly did: number;
  readonly reached: readonly ViewSurface[];
  readonly didOn: readonly ViewSurface[];
  readonly firstSurface: ViewSurface;
  readonly lastSurface: ViewSurface;
  readonly lastDid: Did | null;
}

/** Whether an open sitting has gone quiet for long enough to be over at `at`. */
export const sittingIsOver = (open: OpenSitting, at: number): boolean => at - open.lastAt > SITTING_IDLE_MS;

/** An open sitting as it is stored once over. It ends at its last signal, not when the timer noticed. */
export function closeSitting(open: OpenSitting): ClosedSitting {
  return {
    startedAt: open.startedAt, endedAt: open.lastAt, activeMs: open.activeMs, views: open.views, did: open.did,
    reached: open.reached, didOn: open.didOn, firstSurface: open.firstSurface, lastSurface: open.lastSurface, lastDid: open.lastDid,
  };
}

const withSurface = (list: readonly ViewSurface[], surface: ViewSurface): readonly ViewSurface[] => (list.includes(surface) ? list : [...list, surface]);

/**
 * Take one signal at time `at`. A signal after the idle window closes the old sitting and, unless it
 * is only a page leaving the front, opens a new one. A page leaving the front never opens a sitting:
 * a tab left open overnight and closed in the morning is not a visit.
 */
export function advanceSitting(open: OpenSitting | null, signal: SittingSignal, at: number): { readonly open: OpenSitting | null; readonly closed: ClosedSitting | null } {
  const closed = open && sittingIsOver(open, at) ? closeSitting(open) : null;
  const current = closed ? null : open;
  if (!current) {
    if (signal.kind === 'left') return { open: null, closed };
    const fresh: OpenSitting = {
      startedAt: at, lastAt: at, activeMs: 0, countedUntil: at,
      views: signal.kind === 'view' ? 1 : 0,
      did: signal.kind === 'did' ? 1 : 0,
      reached: signal.kind === 'view' ? [signal.surface] : [],
      didOn: signal.kind === 'did' ? [signal.surface] : [],
      firstSurface: signal.surface, lastSurface: signal.surface,
      lastDid: signal.kind === 'did' ? signal.did : null,
    };
    return { open: fresh, closed };
  }
  const base = { ...current, lastAt: Math.max(current.lastAt, at) };
  if (signal.kind === 'view') return { open: { ...base, lastSurface: signal.surface, views: current.views + 1, reached: withSurface(current.reached, signal.surface) }, closed };
  // A thing done does not move the last page: a share from Quad's panel is filed under the invite
  // page, and the visit still ended where the player was.
  if (signal.kind === 'did') return { open: { ...base, did: current.did + 1, didOn: withSurface(current.didOn, signal.surface), lastDid: signal.did }, closed };
  // A page that was left adds its time and nothing else: its report can arrive after the next page's
  // view, and must not become the last page again.
  // Time in front is the page's word, so it is held to what the clock allows: never more than the
  // time since the last report that was counted, and never negative.
  const room = Math.max(0, at - current.countedUntil);
  const ms = Number.isFinite(signal.ms) ? Math.min(Math.max(0, Math.floor(signal.ms)), room) : 0;
  return { open: { ...base, activeMs: current.activeMs + ms, countedUntil: Math.max(current.countedUntil, at) }, closed };
}

/** How long a sitting ran, first signal to last, as the report groups it. */
export const SITTING_LENGTHS = ['under1', '1to5', '5to15', 'over15'] as const;
export type SittingLength = (typeof SITTING_LENGTHS)[number];

export function sittingLength(spanMs: number): SittingLength {
  if (spanMs < 60_000) return 'under1';
  if (spanMs < 5 * 60_000) return '1to5';
  if (spanMs < 15 * 60_000) return '5to15';
  return 'over15';
}

/** The counts the report is built from, as storage reads them. */
export interface SittingCounts {
  readonly sittings: number;
  /** Sittings in which nothing on `DID_ROUTES` was done. */
  readonly idle: number;
  /** Sittings with any time in front reported, and the sum of that time. */
  readonly timed: number;
  readonly activeMs: number;
  readonly lengths: Readonly<Partial<Record<SittingLength, number>>>;
  /** Per page: sittings that reached it, did something on it, and ended on it. */
  readonly surfaces: ReadonlyArray<{ readonly surface: string; readonly reached: number; readonly did: number; readonly ended: number }>;
}

export interface SittingSurfaceRow {
  readonly surface: ViewSurface;
  /** Sittings that showed this page. */
  readonly reached: number;
  /** Of those, the share that did something on it. */
  readonly did: Rate;
  /** Of every sitting, the share that ended on this page. */
  readonly ended: Rate;
}

/** GET /api/v1/staff/sittings */
export interface StaffSittingsResponse {
  readonly since: string;
  readonly days: number;
  readonly campus: string | null;
  readonly sittings: number;
  /** The share of sittings in which the player did nothing a sitting counts. */
  readonly idle: Rate;
  /** Mean time in front, in seconds, over the sittings that reported any; null when none did. */
  readonly activeSeconds: number | null;
  /** How many sittings reported time in front: the mean above is over these. */
  readonly timed: number;
  readonly lengths: ReadonlyArray<{ readonly length: SittingLength; readonly share: Rate }>;
  /** Busiest page first. */
  readonly surfaces: readonly SittingSurfaceRow[];
}

/** The report's arithmetic: every share is k of n with its range, never a bare percentage. */
export function sittingsReport(counts: SittingCounts, meta: { readonly since: string; readonly days: number; readonly campus: string | null }): StaffSittingsResponse {
  const surfaces = counts.surfaces
    .filter((row): row is { surface: ViewSurface; reached: number; did: number; ended: number } => isViewSurface(row.surface))
    .map((row) => ({ surface: row.surface, reached: row.reached, did: wilson(Math.min(row.did, row.reached), row.reached), ended: wilson(row.ended, counts.sittings) }))
    .sort((a, b) => b.reached - a.reached || (a.surface < b.surface ? -1 : 1));
  return {
    ...meta,
    sittings: counts.sittings,
    idle: wilson(counts.idle, counts.sittings),
    activeSeconds: counts.timed > 0 ? Math.round(counts.activeMs / counts.timed / 1000) : null,
    timed: counts.timed,
    lengths: SITTING_LENGTHS.map((length) => ({ length, share: wilson(counts.lengths[length] ?? 0, counts.sittings) })),
    surfaces,
  };
}
