// apps/api — the plain rules behind text messages. Everything here is a pure function of its
// arguments (no clock, no database, no network), so each rule can be read and tested on its own.
// The order they are applied in is `decide` at the bottom; docs/NOTIFICATIONS.md says the same thing
// in words.
import { createHash, createPublicKey, verify } from 'node:crypto';
import type { platform as contracts } from '@quad/core';
import { safeReturnUrl } from '@quad/config';
import type { TextFacts, TextSpend, TextVerdict } from '@quad/db';

// ---- Configuration -----------------------------------------------------------------------------

export interface TextsConfig {
  /** Estimated all-in price of one 160-character segment, in millionths of a dollar. */
  readonly costPerSegmentMicros: number;
  readonly dailyBudgetCents: number;
  readonly monthlyBudgetCents: number;
  /** Verification codes per UTC day, platform-wide. Their own cap, so an attack cannot spend the budget. */
  readonly verifyDailyCap: number;
  /** Verification codes one address may ask for in an hour, across accounts. */
  readonly verifyPerIpHour: number;
  /** Share of players, per kind of text, who are deliberately not texted so the effect can be measured. */
  readonly holdoutPercent: number;
  readonly caps: { readonly categoryPerDay: number; readonly perDay: number; readonly perWeek: number };
  /** Local hours texts may go out: from `start` up to (not including) `end`; on Sunday not before `sundayStart`. */
  readonly hours: { readonly start: number; readonly end: number; readonly sundayStart: number };
  /** Wait after each failed try; when the list runs out the text has failed. */
  readonly retryMinutes: readonly number[];
  /** Zone for a university that does not name its own. */
  readonly timeZone: string;
  /** Where tracked links live: "https://<platform host>". */
  readonly linkBase: string;
  readonly supportEmail?: string;
  /** The provider's public key (base64) that webhook events are signed with. Without it the webhook answers 503. */
  readonly webhookPublicKey?: string;
}

export const DEFAULT_TEXTS_CONFIG: TextsConfig = {
  costPerSegmentMicros: 9800,
  dailyBudgetCents: 300,
  monthlyBudgetCents: 4000,
  verifyDailyCap: 200,
  verifyPerIpHour: 30,
  holdoutPercent: 10,
  caps: { categoryPerDay: 1, perDay: 2, perWeek: 6 },
  hours: { start: 10, end: 19, sundayStart: 12 },
  retryMinutes: [1, 5, 30],
  timeZone: 'America/New_York',
  linkBase: 'https://afterclass.localhost',
};

/** Read the TEXTS_* keys. A value that is missing or makes no sense keeps the safe default and says so. */
export function loadTextsConfig(env: Record<string, string | undefined>, linkBase: string, warn: (message: string) => void = () => undefined): TextsConfig {
  const d = DEFAULT_TEXTS_CONFIG;
  const int = (key: string, fallback: number, min: number, max: number): number => {
    const raw = env[key]?.trim();
    if (!raw) return fallback;
    const n = Number(raw);
    if (Number.isInteger(n) && n >= min && n <= max) return n;
    warn(`${key} is not a whole number from ${min} to ${max}; using ${fallback}.`);
    return fallback;
  };
  const hours = {
    start: int('TEXTS_SEND_FROM_HOUR', d.hours.start, 0, 23),
    end: int('TEXTS_SEND_UNTIL_HOUR', d.hours.end, 1, 24),
    sundayStart: int('TEXTS_SUNDAY_FROM_HOUR', d.hours.sundayStart, 0, 23),
  };
  const rawRetry = env['TEXTS_RETRY_MINUTES']?.trim();
  const retry = rawRetry ? rawRetry.split(',').map((s) => Number(s.trim())) : [];
  const retryOk = retry.length >= 1 && retry.length <= 6 && retry.every((n) => Number.isInteger(n) && n >= 1 && n <= 1440);
  if (rawRetry && !retryOk) warn('TEXTS_RETRY_MINUTES must be up to six whole minutes like "1,5,30"; using 1,5,30.');
  const zone = env['TEXTS_TIME_ZONE']?.trim();
  if (zone && !validTimeZone(zone)) warn(`TEXTS_TIME_ZONE "${zone}" is not a known zone; using ${d.timeZone}.`);
  const support = env['AFTERCLASS_SUPPORT_EMAIL']?.trim();
  const publicKey = env['TELNYX_PUBLIC_KEY']?.trim();
  // A window that never opens would hold every text for ever: keep the default instead.
  const hoursOk = hours.start < hours.end && hours.sundayStart < hours.end;
  if (!hoursOk) warn('TEXTS_SEND_FROM_HOUR / TEXTS_SUNDAY_FROM_HOUR must be before TEXTS_SEND_UNTIL_HOUR; using 10 to 19 (Sunday from 12).');
  return {
    costPerSegmentMicros: int('TEXTS_COST_PER_SEGMENT_MICROS', d.costPerSegmentMicros, 0, 1_000_000),
    dailyBudgetCents: int('TEXTS_DAILY_BUDGET_CENTS', d.dailyBudgetCents, 0, 10_000_000),
    monthlyBudgetCents: int('TEXTS_MONTHLY_BUDGET_CENTS', d.monthlyBudgetCents, 0, 100_000_000),
    verifyDailyCap: int('TEXTS_VERIFY_DAILY_CAP', d.verifyDailyCap, 0, 1_000_000),
    verifyPerIpHour: int('TEXTS_VERIFY_IP_HOURLY', d.verifyPerIpHour, 1, 100_000),
    holdoutPercent: int('TEXTS_HOLDOUT_PERCENT', d.holdoutPercent, 0, 90),
    caps: {
      categoryPerDay: int('TEXTS_CAP_PER_CATEGORY_DAY', d.caps.categoryPerDay, 0, 100),
      perDay: int('TEXTS_CAP_PER_DAY', d.caps.perDay, 0, 100),
      perWeek: int('TEXTS_CAP_PER_WEEK', d.caps.perWeek, 0, 700),
    },
    hours: hoursOk ? hours : d.hours,
    retryMinutes: retryOk ? retry : d.retryMinutes,
    timeZone: zone && validTimeZone(zone) ? zone : d.timeZone,
    linkBase,
    ...(support ? { supportEmail: support } : {}),
    ...(publicKey ? { webhookPublicKey: publicKey } : {}),
  };
}

// ---- Phone numbers -----------------------------------------------------------------------------

// +1 is shared by 25 countries. These area codes are the ones that are NOT the United States
// (Canada, the Caribbean, Bermuda): texting them costs international rates and is how SMS pumping
// pays. US territories stay in.
// ponytail: a list like this goes stale when a new code is assigned abroad; the provider's
// "allowed destinations: US" setting is the backstop (docs/NOTIFICATIONS.md).
const NOT_US = new Set(
  (
    '204 226 236 249 250 257 263 289 306 343 354 365 367 368 382 387 403 416 418 428 431 437 438 450 460 468 474 506 514 519 537 548 ' +
    '579 581 584 587 604 613 639 647 672 683 705 709 742 753 778 780 782 807 819 825 851 867 873 879 902 905 942 ' +
    '242 246 264 268 284 345 441 473 649 658 664 721 758 767 784 809 829 849 868 869 876'
  ).split(' '),
);

/**
 * A US mobile-style number in any common spelling ("(201) 555-0123", "201.555.0123", "+1 201 555 0123")
 * as E.164, or null. Refused: other countries, area codes and exchanges that cannot exist, and the
 * codes that are not places (toll-free, premium, 555: every area code whose last two numbers match).
 */
export function normalizeUsPhone(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 32) return null;
  const value = raw.trim();
  if (!/^\+?[\d\s().-]+$/.test(value)) return null;
  let digits = value.replace(/\D/g, '');
  if (value.startsWith('+') && !(digits.length === 11 && digits.startsWith('1'))) return null;
  if (digits.length === 11 && digits.startsWith('1')) digits = digits.slice(1);
  if (digits.length !== 10) return null;
  const area = digits.slice(0, 3);
  const exchange = digits.slice(3, 6);
  if (!/^[2-9]/.test(area) || !/^[2-9]/.test(exchange)) return null;
  if (area[1] === area[2] || exchange.endsWith('11') || NOT_US.has(area)) return null;
  return `+1${digits}`;
}

/** All a player is ever shown of their own number. */
export function maskPhone(last4: string): string {
  return `•••• ${last4}`;
}

/** A stand-in for the number in per-number limits. A pseudonym, not anonymity: ten numbers is a small space. */
export function toHash(phone: string): string {
  return createHash('sha256').update(`phone:${phone}`).digest('hex');
}

export function codeHash(userId: string, code: string): string {
  return createHash('sha256').update(`code:${userId}:${code}`).digest('hex');
}

// ---- One segment -------------------------------------------------------------------------------

const GSM_BASIC = new Set('@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà');
const GSM_EXTENDED = new Set('^{}\\[~]|€');

/** Length in GSM-7 units (a few characters cost two), or null when a character is not in that alphabet. */
export function gsmLength(text: string): number | null {
  let length = 0;
  for (const ch of text) {
    if (GSM_BASIC.has(ch)) length += 1;
    else if (GSM_EXTENDED.has(ch)) length += 2;
    else return null;
  }
  return length;
}

/** One 160-unit segment, plain alphabet only: the only size of text this service sends. */
export function fitsOneSegment(text: string): boolean {
  const length = gsmLength(text);
  return length !== null && length > 0 && length <= 160;
}

/** "ana", "ana and 1 other", "ana and 2 others". */
export function whoOf(names: readonly string[]): string {
  const [first = 'Someone', ...rest] = names;
  return rest.length === 0 ? first : `${first} and ${rest.length} other${rest.length === 1 ? '' : 's'}`;
}

/** The words of a text: the body (with `{who}` filled in for a batch), a space, the tracked link. */
export function composeText(body: string, who: string, link: string): string {
  return `${body.replace('{who}', who)} ${link}`;
}

/** A path on our own site ("/friends"), or null. A tracked link never points anywhere else. */
export function sameSitePath(raw: string | null | undefined): string | null {
  const safe = safeReturnUrl(raw, {});
  return safe !== null && safe.startsWith('/') && safe.length <= 200 ? safe : null;
}

// ---- Hours -------------------------------------------------------------------------------------

const formatters = new Map<string, Intl.DateTimeFormat>();

function localParts(at: Date, timeZone: string): { sunday: boolean; minutes: number } {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    formatters.set(timeZone, f);
  }
  const parts = Object.fromEntries(f.formatToParts(at).map((p) => [p.type, p.value]));
  return { sunday: parts['weekday'] === 'Sun', minutes: Number(parts['hour']) * 60 + Number(parts['minute']) };
}

export function validTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

const QUARTER_MS = 15 * 60_000;

/**
 * The first moment at or after `from` when a text may go out in that zone: `from` itself inside the
 * window, otherwise the next opening.
 * ponytail: walks forward a quarter hour at a time and asks the zone what time it is, so daylight
 * saving needs no arithmetic here. Every zone's offset is a multiple of a quarter hour.
 */
export function nextSendTime(from: Date, timeZone: string, hours: TextsConfig['hours']): Date {
  const open = (at: Date): boolean => {
    const local = localParts(at, timeZone);
    return local.minutes >= (local.sunday ? Math.max(hours.start, hours.sundayStart) : hours.start) * 60 && local.minutes < hours.end * 60;
  };
  if (open(from)) return from;
  let at = new Date(Math.floor(from.getTime() / QUARTER_MS) * QUARTER_MS + QUARTER_MS);
  for (let i = 0; i < 4 * 24 * 8 && !open(at); i++) at = new Date(at.getTime() + QUARTER_MS);
  return at;
}

// ---- Measuring ---------------------------------------------------------------------------------

/** Whether this player is in the group that is not texted for this kind. The same answer every time. */
export function inHoldout(userId: string, kind: string, percent: number): boolean {
  return createHash('sha256').update(`${userId}:${kind}`).digest().readUInt32BE(0) % 100 < percent;
}

// ---- Replies from a phone ----------------------------------------------------------------------

const STOP_WORDS = new Set(['STOP', 'STOPALL', 'STOP ALL', 'END', 'UNSUBSCRIBE', 'CANCEL', 'QUIT', 'REVOKE', 'OPT OUT', 'OPTOUT', 'OPT-OUT']);

/** What a reply means. Case, spacing and a trailing full stop do not matter; "stop texting me" is a stop. */
export function keywordOf(text: string): 'stop' | 'start' | 'help' | null {
  const said = text.trim().replace(/\s+/g, ' ').replace(/[.!]+$/, '').toUpperCase();
  if (STOP_WORDS.has(said) || /^STOP\b/.test(said)) return 'stop';
  if (said === 'START' || said === 'UNSTOP') return 'start';
  if (said === 'HELP' || said === 'INFO') return 'help';
  return null;
}

// ---- Provider webhook signature ----------------------------------------------------------------

// A raw 32-byte Ed25519 key needs this fixed header to be read as a standard public key.
const ED25519_SPKI = Buffer.from('302a300506032b6570032100', 'hex');
const SIGNATURE_MAX_AGE_SEC = 300;

/**
 * True when `signature` (base64) is the provider's Ed25519 signature over "<timestamp>|<body>" and
 * the timestamp is within five minutes of now. Anything malformed is simply false.
 */
export function signatureValid(input: { publicKey: string; signature: string | undefined; timestamp: string | undefined; rawBody: string; now: Date }): boolean {
  const { signature, timestamp } = input;
  if (!signature || !timestamp || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(input.now.getTime() / 1000 - Number(timestamp)) > SIGNATURE_MAX_AGE_SEC) return false;
  try {
    const raw = Buffer.from(input.publicKey, 'base64');
    if (raw.length !== 32) return false;
    const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI, raw]), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(`${timestamp}|${input.rawBody}`), key, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

// ---- Money -------------------------------------------------------------------------------------

/** Would one more segment pass today's or this month's budget? `waiting` texts are money already promised. */
export function overBudget(spend: TextSpend, waiting: number, config: TextsConfig): boolean {
  const next = (waiting + 1) * config.costPerSegmentMicros;
  return spend.dayMicros + next > config.dailyBudgetCents * 10_000 || spend.monthMicros + next > config.monthlyBudgetCents * 10_000;
}

// ---- The decision ------------------------------------------------------------------------------

export const ACTIVE_MS = 10 * 60_000;
export const BATCH_WAIT_MS = 15 * 60_000;

export interface DecisionInput {
  readonly userId: string;
  readonly category: contracts.TextCategory;
  readonly kind: string;
  readonly now: Date;
  readonly expiresAt?: Date;
  /** The text cannot be sent as written (too long for one segment, or a character texts cannot carry). */
  readonly unsendable: boolean;
  /** Batched texts wait a quarter hour so later requests can join. */
  readonly batched: boolean;
  /** The game's own answer to "is this player in a game right now"; otherwise worked out from the facts. */
  readonly active?: boolean;
  readonly timeZone: string;
}

function latest(...dates: ReadonlyArray<Date | null>): number {
  return Math.max(0, ...dates.map((d) => d?.getTime() ?? 0));
}

/**
 * Whether a requested text is queued, and if not, the first reason why. The order is the contract:
 *
 *   too_long, no_phone, stopped, category_off, duplicate, active, reminder_repeat,
 *   cap_category, cap_day, cap_week, budget, quiet_hours (expired), holdout
 *
 * Game reminders (category `game`) are the only texts the `active` and `reminder_repeat` rules
 * apply to. Holdout is last on purpose: a held-out text is one that would otherwise have gone, so
 * the two groups being compared differ in nothing but the text.
 */
export function decide(facts: TextFacts, input: DecisionInput, config: TextsConfig): TextVerdict {
  const no = (reason: string, keyed: boolean): TextVerdict => ({ status: 'suppressed', reason, keyed });
  if (input.unsendable) return no('too_long', false);
  if (!facts.phone) return no('no_phone', false);
  if (facts.stopped) return no('stopped', false);
  if (!facts.on) return no('category_off', false);
  if (facts.duplicate) return no('duplicate', true);

  const now = input.now.getTime();
  if (input.category === 'game') {
    if (input.active ?? latest(facts.seenAt, facts.playedAt) > now - ACTIVE_MS) return no('active', true);
    // One reminder of a kind, then silence until they have played again.
    if (facts.lastOfKindAt && latest(facts.playedAt) <= facts.lastOfKindAt.getTime()) return no('reminder_repeat', true);
  }
  if (facts.dayCategory >= config.caps.categoryPerDay) return no('cap_category', true);
  if (facts.day >= config.caps.perDay) return no('cap_day', true);
  if (facts.week >= config.caps.perWeek) return no('cap_week', true);
  if (overBudget(facts.spend, facts.spend.queued, config)) return no('budget', true);

  const dueAt = nextSendTime(new Date(now + (input.batched ? BATCH_WAIT_MS : 0)), input.timeZone, config.hours);
  if (input.expiresAt && dueAt >= input.expiresAt) return { status: 'expired', reason: 'quiet_hours', keyed: true };
  if (inHoldout(input.userId, input.kind, config.holdoutPercent)) return { status: 'suppressed', reason: 'holdout', keyed: true, dueAt };
  return { status: 'queued', keyed: true, dueAt };
}
