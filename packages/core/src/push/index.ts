// @quad/core — push notifications to an installed Afterclass (docs/NOTIFICATIONS.md §14).
// Pure: which addresses a browser may hand us, the words of the one push there is, and the types the
// API sends. One push a day at most, when a player's daily score settles, and only to a player who
// turned it on after seeing a result.

/** Devices one account may have push on at once. A sixth replaces the one added longest ago. */
export const MAX_DEVICES = 5;
/** The longest address a push service gives out that we keep. */
export const ENDPOINT_MAX = 1024;

/**
 * The push services browsers use: Chrome and Edge (FCM), Safari (Apple), Firefox (Mozilla) and Windows.
 * The server posts to the address a browser hands it, so it posts only to these, over HTTPS, on the
 * default port: a made-up address cannot point our server at another machine.
 */
const PUSH_HOSTS: readonly RegExp[] = [/^fcm\.googleapis\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

/** Why an address cannot be a push subscription's, or null. */
export function endpointProblem(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > ENDPOINT_MAX) return 'endpoint is the address the browser gave.';
  // https, a plain lowercase host, the default port, no user part, and a path of printable characters:
  // nothing a URL parser could read another way than this does.
  const host = /^https:\/\/([a-z0-9.-]+)\/[!-[\]-~]*$/.exec(raw)?.[1];
  if (host === undefined) return 'endpoint is an https address.';
  return PUSH_HOSTS.some((pattern) => pattern.test(host)) ? null : "That browser's push service is not one we send to.";
}

const B64URL = /^[A-Za-z0-9_-]+$/;
/** A P-256 public point, uncompressed (65 bytes), and a 16-byte secret, both base64url without padding. */
export const P256DH_LENGTH = 87;
export const AUTH_LENGTH = 22;

/** Why a subscription's keys cannot be used, or null. */
export function keysProblem(p256dh: unknown, auth: unknown): string | null {
  if (typeof p256dh !== 'string' || p256dh.length !== P256DH_LENGTH || !B64URL.test(p256dh) || !p256dh.startsWith('B')) return 'keys.p256dh is the key the browser gave.';
  if (typeof auth !== 'string' || auth.length !== AUTH_LENGTH || !B64URL.test(auth)) return 'keys.auth is the secret the browser gave.';
  return null;
}

/** What a push carries to the service worker, which shows it and opens `path` on a tap. */
export interface PushMessage {
  readonly title: string;
  readonly body: string;
  /** A path on the site, never a full address: the worker opens it on its own origin. */
  readonly path: string;
  /** One notification per tag: a later one replaces an earlier one still on the screen. */
  readonly tag: string;
}

/** The one line the ask shows before the browser's own prompt: what turning it on sends. */
export const ASK_LINE = 'Tell me when my score settles.';
export const ASK_DETAIL = 'One a day at most.';

/**
 * The push for a settled day: the score and where it placed, the real numbers (ADR-0015), then, when
 * the player has not played yet today, that today's game is open. The words turn over by `variant`
 * (the campus day's number), so no player reads the same line two days running.
 */
export function settledMessage(result: { readonly dayLabel: string; readonly score: number; readonly topPercent?: number | undefined; readonly campus: string; readonly open?: boolean; readonly variant?: number }): PushMessage {
  const placed = result.topPercent !== undefined && result.campus ? `Top ${result.topPercent}% at ${result.campus}` : '';
  const turn = (((result.variant ?? 0) % 3) + 3) % 3;
  const lead = [
    placed ? `Your score settled. ${placed}.` : 'Your score settled.',
    placed ? `${placed} yesterday.` : "Yesterday's score is in.",
    placed ? `Final score. ${placed}.` : 'Your final score is in.',
  ][turn] as string;
  const next = result.open ? ` ${["Today's is open.", "Today's game is open.", "Today's is waiting."][turn] as string}` : '';
  return { title: `${result.dayLabel}: ${result.score}`, body: `${lead}${next}`, path: '/daily', tag: 'daily-settled' };
}

// ---- When it is sent -----------------------------------------------------------------------------

/** A push follows a game by this long: the same time of day, a little early. */
export const SEND_AFTER_MS = 23.5 * 3600_000;
/** Nobody is pushed from 1 AM to 9 AM on the campus clock. */
export const QUIET_FROM_MINUTE = 60;
export const QUIET_UNTIL_MINUTE = 9 * 60;
/** A time in the first half of the quiet hours moves back to here (12:50 AM); the rest moves on to 9 AM. */
const QUIET_SPLIT_MINUTE = 5 * 60;
const BEFORE_QUIET_MINUTE = 50;

const clocks = new Map<string, Intl.DateTimeFormat>();
/** Minutes since midnight at `at` on a clock in `timeZone`. */
function minuteOfDay(at: Date, timeZone: string): number {
  let f = clocks.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    clocks.set(timeZone, f);
  }
  const [hour, minute] = f.format(at).split(':').map(Number) as [number, number];
  return hour * 60 + minute;
}

/** The quiet hours are on at `at`, on a clock in `timeZone`. */
export function quiet(at: Date, timeZone: string): boolean {
  const minute = minuteOfDay(at, timeZone);
  return minute >= QUIET_FROM_MINUTE && minute < QUIET_UNTIL_MINUTE;
}

/**
 * When a player who finished a game at `finishedAt` is told how it settled: the time of day they
 * played, the next day, on the reasoning that when they played is when they can play. A time in the
 * quiet hours moves to the nearer edge of them. The day settles at midnight, so a time before that
 * simply waits for it: the caller sends nothing for a day that has not settled.
 */
export function sendAt(finishedAt: Date, timeZone: string): Date {
  const due = finishedAt.getTime() + SEND_AFTER_MS;
  const minute = minuteOfDay(new Date(due), timeZone);
  if (minute < QUIET_FROM_MINUTE || minute >= QUIET_UNTIL_MINUTE) return new Date(due);
  const to = minute < QUIET_SPLIT_MINUTE ? BEFORE_QUIET_MINUTE : QUIET_UNTIL_MINUTE;
  return new Date(due + (to - minute) * 60_000);
}

/** The message as the worker receives it. Bounded so the encrypted body always fits one push record. */
export function payloadOf(message: PushMessage): string {
  return JSON.stringify({ title: message.title.slice(0, 80), body: message.body.slice(0, 200), path: message.path.slice(0, 200), tag: message.tag.slice(0, 40) });
}

// ---- What the API sends --------------------------------------------------------------------------

/** GET /api/v1/push: everything the ask and the settings switch need. */
export interface PushState {
  /** Push is configured on this server. False: nothing is asked and the switch is absent. */
  readonly available: boolean;
  /** The server's public key (VAPID), which the browser subscribes with. Null when not available. */
  readonly publicKey: string | null;
  /** The account has push on, on this or another device. */
  readonly on: boolean;
  /** The account has finished a game, so it may be asked (the ask comes only after a first result). */
  readonly earned: boolean;
}

/** POST /api/v1/push: the subscription a browser made, as `PushSubscription.toJSON()` gives it. */
export interface SubscribeCommand {
  readonly endpoint: string;
  readonly keys: { readonly p256dh: string; readonly auth: string };
}

/** The counters the hit bar reads (docs/ANALYTICS.md §13.1): one per day and campus. Where, never who. */
export const APP_METRIC = 'app';
export type AppStep = 'installed' | 'push_on' | 'push_off' | 'push_sent';
