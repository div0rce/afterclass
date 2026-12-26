// apps/api — rival pushes and the weekly campus standing (docs/NOTIFICATIONS.md §12, LEADERBOARDS.md §14).
//
// Once a UTC day closes, each player who was passed on Quad's weekly board that day, or had at least
// PAINT_MIN of their pixels painted over, gets one inbox line and one email that say so with the real
// numbers. Once a week closes, players at every campus that scored get one email with the final
// campus standing, and only when two or more campuses scored. Every send is claimed in the database
// first (`rival_notices`), so a pass that runs twice or on two servers sends once.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyPluginAsync } from 'fastify';
import { getTenantBySlug, listTenants, promoPushesAllowed, universityName } from '@quad/config';
import type { platform as contracts } from '@quad/core';
import type { AccountPatch, CampusWeek } from '@quad/db';
import type { MailMessage } from '../auth/mail.js';
import { renderEmail } from '../auth/email-layout.js';
import type { Platform } from './platform.js';
import { body, fail, noStore, query, weekStart } from './http.js';
import { rank } from './ranking.js';

/** The fewest of a player's pixels painted over in a day that is worth telling them about. */
export const PAINT_MIN = 10;
/** A day's pushes go out only this soon after the day ends; a pass that comes later sends nothing stale. */
export const DAILY_FRESH_MS = 6 * 3600_000;
/** The weekly email goes out only on the first day of the new week. */
export const WEEKLY_FRESH_MS = 24 * 3600_000;
const DAY_MS = 24 * 3600_000;

// ---- Pure rules ----

/** A player's place on a board: the output of `rank`. */
export interface Placed {
  readonly id: string;
  readonly rank: number;
}

/** How many players passed one player, and their rank before and after. */
export interface Overtaken {
  readonly passed: number;
  readonly was: number;
  readonly rank: number;
}

/**
 * Who was passed between two rankings of one board. A player counts only if they were on the board
 * before. Someone passed them if that someone ranked at or below them before (or was not on the
 * board) and ranks strictly above them after.
 * ponytail: O(n²) per campus. Fine to a few thousand weekly players; sort by before-rank and use a
 * Fenwick tree past that.
 */
export function overtakes(before: readonly Placed[], after: readonly Placed[]): Map<string, Overtaken> {
  const was = new Map(before.map((p) => [p.id, p.rank]));
  const out = new Map<string, Overtaken>();
  for (const me of before) {
    const now = after.find((p) => p.id === me.id);
    if (!now) continue;
    let passed = 0;
    for (const other of after) {
      if (other.id === me.id || other.rank >= now.rank) continue;
      if ((was.get(other.id) ?? Infinity) >= me.rank) passed += 1;
    }
    if (passed > 0) out.set(me.id, { passed, was: me.rank, rank: now.rank });
  }
  return out;
}

/** A campus's display name: the registry's, else the stored title. */
const campusName = (w: CampusWeek): string => {
  const config = getTenantBySlug(w.slug);
  return universityName(config ?? { publicTitle: w.title });
};

/** The standing of the campuses that scored, best first. Empty unless at least two did: no rival is ever made up. */
export function standing(weeks: readonly CampusWeek[]): contracts.CampusStanding[] {
  const scored = weeks.filter((w) => w.points > 0);
  if (scored.length < 2) return [];
  return rank(scored.map((w) => ({ ...w, score: w.points, key: w.slug }))).map((w) => ({ slug: w.slug, name: campusName(w), rank: w.rank, points: w.points, players: w.players }));
}

/** What a rival notice says. */
export interface RivalFacts {
  readonly passed?: number;
  readonly was?: number;
  readonly rank?: number;
  readonly painted?: number;
  readonly painters?: number;
}

const n = (value: number): string => value.toLocaleString('en-US');
const plural = (count: number, one: string, many: string): string => `${n(count)} ${count === 1 ? one : many}`;

/** "7 PM EST": the end of a UTC day on the campus clock. */
export function dayEnd(end: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', timeZoneName: 'short' }).format(end).replace(/\s/g, ' ');
}

/** The subject and the lines of one rival notice. `until` names when the day ended ("7 PM EST"). */
/** Where the player stands after being passed. Passing others at the same time can still move them up. */
const rankLine = (rank: number, was: number): string =>
  rank > was ? `You are #${n(rank)} now, down from #${n(was)}` : rank < was ? `You are #${n(rank)} now, up from #${n(was)}` : `You are still #${n(rank)}`;

export function rivalCopy(f: RivalFacts, until: string): { subject: string; lines: string[] } {
  const lines: string[] = [];
  if (f.passed && f.rank && f.was) {
    lines.push(`${plural(f.passed, 'player', 'players')} passed you on Quad's weekly board in the day to ${until}. ${rankLine(f.rank, f.was)}.`);
  }
  if (f.painted) {
    lines.push(`${plural(f.painted, 'of your pixels was', 'of your pixels were')} painted over in the day to ${until}, by ${plural(f.painters ?? 1, 'other player', 'other players')}.`);
  }
  const subject = f.passed ? `${plural(f.passed, 'player', 'players')} passed you on Quad` : `${plural(f.painted ?? 0, 'of your pixels', 'of your pixels')} got painted over`;
  return { subject, lines };
}

// ---- Unsubscribe tokens: `<user id>.<kind>.<signature>`, signed with the platform's hash secret ----

const KINDS: readonly contracts.MailKind[] = ['rival', 'weekly', 'release', 'offer'];
const sign = (secret: string, userId: string, kind: string): string => createHmac('sha256', secret).update(`mail-unsubscribe:${userId}:${kind}`).digest('hex');

export function unsubscribeToken(secret: string, userId: string, kind: contracts.MailKind): string {
  return `${userId}.${kind}.${sign(secret, userId, kind)}`;
}

/** The player and kind a token stops, or null for anything this server did not sign. */
export function readUnsubscribeToken(secret: string, token: unknown): { userId: string; kind: contracts.MailKind } | null {
  if (typeof token !== 'string' || token.length > 300) return null;
  const [userId = '', kind = '', signature = ''] = token.split('.');
  const known = KINDS.find((k) => k === kind);
  if (!userId || !known) return null;
  const expected = sign(secret, userId, known);
  // Compare bytes, not characters: a multi-byte character would make timingSafeEqual throw.
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, Buffer.from(expected)) ? { userId, kind: known } : null;
}

/** What each unsubscribe link turns off. Release alerts are one opt-in, so their link withdraws it. */
const STOP: Readonly<Record<contracts.MailKind, AccountPatch>> = { rival: { mail: { rivalEmail: false } }, weekly: { mail: { weeklyEmail: false } }, release: { releaseEmail: false }, offer: { mail: { offers: false } } };

// ---- The passes ----

const utcDay = (at: Date): Date => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));

/** What an email needs to know of the platform: the address its links and pictures live at. */
export type Site = Pick<Platform, 'siteUrl'>;
type To = { readonly userId: string; readonly email: string };

/** A marketing email with its signed unsubscribe link and RFC 8058 headers. */
export function email(platform: Site, secret: string, to: To, kind: contracts.MailKind, content: {
  subject: string; preheader: string; heading: string; lead: string[]; reason: string; button: { label: string; href: string };
}): MailMessage {
  const token = unsubscribeToken(secret, to.userId, kind);
  const page = new URL('/unsubscribe', platform.siteUrl);
  page.searchParams.set('token', token);
  const oneClick = new URL('/api/v1/email/unsubscribe', platform.siteUrl);
  oneClick.searchParams.set('token', token);
  return {
    to: to.email,
    subject: content.subject,
    ...renderEmail({
      siteUrl: platform.siteUrl,
      ...content,
      footerLinks: [{ label: 'Unsubscribe', href: page.toString() }, { label: 'All email settings', href: new URL('/settings', platform.siteUrl).toString() }],
    }),
    // RFC 8058: mail apps show their own unsubscribe button and POST here.
    headers: { 'List-Unsubscribe': `<${oneClick.toString()}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}

/** "Someone passed you" or "your pixels got painted over", for one player and one day. */
export function rivalEmail(site: Site, secret: string, to: To, facts: RivalFacts, until: string): MailMessage {
  const copy = rivalCopy(facts, until);
  return email(site, secret, to, 'rival', {
    subject: copy.subject,
    preheader: copy.lines[0] ?? '',
    heading: copy.subject,
    lead: copy.lines,
    reason: 'You got this because you play Quad. At most one of these a day, and only when something happened.',
    // The platform host sends /canvas on to Quad's own host.
    button: { label: 'Play Quad', href: new URL('/canvas', site.siteUrl).toString() },
  });
}

/** Last week's campus standing, to one player of the campus `mine` who scored `own` points. */
export function weeklyEmail(site: Site, secret: string, to: To, table: readonly contracts.CampusStanding[], mine: contracts.CampusStanding, own: number): MailMessage {
  const heading = `${mine.name} finished #${mine.rank} of ${table.length} campuses`;
  const lines = table.map((c) => `${c.rank}. ${c.name}: ${n(c.points)} points from ${plural(c.players, 'player', 'players')}`);
  return email(site, secret, to, 'weekly', {
    subject: heading,
    preheader: `Last week's campus standing. You scored ${n(own)} points.`,
    heading,
    lead: ['Last week, by points scored in every Afterclass game:', ...lines, `You scored ${n(own)} of ${mine.name}'s points. The new week started Monday at 00:00 UTC.`],
    reason: 'You got this because you played Afterclass last week. One a week at most.',
    button: { label: 'Play this week', href: site.siteUrl },
  });
}

/** Send one email; a failure is logged (address scrubbed), never thrown and never retried. */
export async function send(platform: Platform, message: MailMessage, done: () => Promise<void>): Promise<void> {
  try {
    await platform.mail.send(message);
    await done();
  } catch (err) {
    platform.warn('an email could not be sent', new Error(err instanceof Error ? err.message.replace(/\S+@\S+/g, '[address]') : 'mail error'));
  }
}

/** One campus's rival pushes for the UTC day that starts at `day`. */
async function dailyFor(platform: Platform, tenantId: string, day: Date): Promise<void> {
  const { repo } = platform;
  const since = weekStart(day);
  const after = await repo.scores.game(tenantId, 'quad', { since, until: day });
  // A Monday starts a new board: nobody was on it before, so nobody was passed.
  const before = day.getTime() === since.getTime() ? [] : await repo.scores.game(tenantId, 'quad', { since, until: new Date(day.getTime() - DAY_MS) });
  const keys = await repo.scores.eligible(tenantId, 'quad.placed', [...new Set([...after, ...before].map((r) => r.id))]);
  const ranked = (rows: typeof after) => rank(rows.flatMap((r) => (keys.has(r.id) ? [{ ...r, key: keys.get(r.id) as string }] : [])));
  const passed = overtakes(ranked(before), ranked(after));
  const painted = new Map((await repo.rivals.paintedOver(tenantId, day, new Date(day.getTime() + DAY_MS))).filter((p) => p.painted >= PAINT_MIN).map((p) => [p.userId, p]));

  const timeZone = listTenants().find((t) => t.id === tenantId)?.timeZone ?? 'UTC';
  const until = dayEnd(new Date(day.getTime() + DAY_MS), timeZone);
  const secret = platform.hashSecret;
  for (const r of await repo.rivals.recipients(tenantId, [...new Set([...passed.keys(), ...painted.keys()])])) {
    if (!r.rivalInbox && !r.rivalEmail) continue;
    const o = passed.get(r.userId);
    const p = painted.get(r.userId);
    const facts: RivalFacts = { ...(o ?? {}), ...(p ? { painted: p.painted, painters: p.painters } : {}) };
    const claimed = await repo.rivals.claim({
      userId: r.userId, tenantId, kind: 'daily', period: day, data: { ...facts },
      inbox: r.rivalInbox ? { type: 'rival.push', data: { ...facts } } : null,
    });
    // Mail only with a signed unsubscribe link: no secret, no email.
    if (!claimed || !r.rivalEmail || !secret) continue;
    await send(platform, rivalEmail(platform, secret, r, facts, until), () => repo.rivals.emailed(r.userId, 'daily', day, platform.now()));
  }
}

/** The weekly campus standing email for the UTC week that starts at `week`. */
async function weeklyFor(platform: Platform, week: Date): Promise<void> {
  const { repo } = platform;
  const last = new Date(week.getTime() + 6 * DAY_MS);
  const weeks = await repo.rivals.campusWeeks(week, last);
  const table = standing(weeks);
  const secret = platform.hashSecret;
  if (table.length === 0 || !secret) return;
  for (const w of weeks) {
    const mine = table.find((c) => c.slug === w.slug);
    // A campus on a break gets no weekly email: dropped, not delayed (LIVEOPS.md §3).
    if (!mine || !promoPushesAllowed(w.tenantId, platform.now().getTime())) continue;
    const players = await repo.rivals.weekPlayers(w.tenantId, week, last);
    const points = new Map(players.map((p) => [p.userId, p.points]));
    for (const r of await repo.rivals.recipients(w.tenantId, players.map((p) => p.userId))) {
      if (!r.weeklyEmail) continue;
      const own = points.get(r.userId) ?? 0;
      const data = { rank: mine.rank, campuses: table.length, points: own };
      if (!(await repo.rivals.claim({ userId: r.userId, tenantId: w.tenantId, kind: 'weekly', period: week, data, inbox: null }))) continue;
      await send(platform, weeklyEmail(platform, secret, r, table, mine, own), () => repo.rivals.emailed(r.userId, 'weekly', week, platform.now()));
    }
  }
}

/**
 * The timed pass. Sends the last closed day's pushes, campus by campus, while they are fresh, and
 * the last closed week's email on the first day of the new week. Each campus-day and week is marked
 * finished once done, so later passes skip it without counting anything.
 */
export async function runRivals(platform: Platform): Promise<void> {
  const { repo } = platform;
  const now = platform.now();
  const today = utcDay(now);
  if (now.getTime() - today.getTime() < DAILY_FRESH_MS) {
    const day = new Date(today.getTime() - DAY_MS);
    for (const tenantId of await repo.rivals.campusesOn(day)) {
      if (await repo.rivals.finished('daily', tenantId, day)) continue;
      // On a break the day's pushes are dropped, not delayed: the day is marked done unsent.
      if (promoPushesAllowed(tenantId, now.getTime())) await dailyFor(platform, tenantId, day);
      await repo.rivals.finish('daily', tenantId, day);
    }
  }
  const week = weekStart(now);
  if (now.getTime() - week.getTime() < WEEKLY_FRESH_MS) {
    const lastWeek = new Date(week.getTime() - 7 * DAY_MS);
    if (!(await repo.rivals.finished('weekly', '*', lastWeek))) {
      await weeklyFor(platform, lastWeek);
      await repo.rivals.finish('weekly', '*', lastWeek);
    }
  }
}

// ---- Routes ----

/** The campus standing is the same for everyone, so one read serves a minute of requests. */
const STANDING_CACHE_MS = 60_000;

export function makeRivalRoutes(platform: Platform): FastifyPluginAsync {
  let cached: { at: number; week: number; answer: Promise<contracts.RivalryResponse> } | null = null;
  const read = { preHandler: platform.limit('rivalry', 120, 60, 'ip') };
  // Keyed by the token, not the address: mail apps post one-click unsubscribes from a few shared
  // addresses, and a per-address budget would refuse real players' requests after a weekly send.
  const stop = { preHandler: platform.limit('unsubscribe', 30, 600, (request) => String(query(request)['token'] ?? body(request)['token'] ?? '').slice(0, 300)) };

  return async (app) => {
    // Mail apps send the one-click unsubscribe as a form post (RFC 8058). The token is in the address,
    // so the body is not needed; this lets it through instead of answering 415.
    // RFC 8058 allows either form encoding.
    app.addContentTypeParser(['application/x-www-form-urlencoded', 'multipart/form-data'], { parseAs: 'string' }, (_request, _body, done) => done(null, {}));

    app.get('/api/v1/rivalry', read, async (_request, reply) => {
      const now = platform.now();
      const week = weekStart(now);
      if (!cached || cached.week !== week.getTime() || Date.now() - cached.at > STANDING_CACHE_MS) {
        const answer = platform.repo.rivals.campusWeeks(week, utcDay(now)).then((weeks): contracts.RivalryResponse => ({
          weekStart: week.toISOString(),
          weekEnd: new Date(week.getTime() + 7 * DAY_MS).toISOString(),
          campuses: standing(weeks),
        }));
        cached = { at: Date.now(), week: week.getTime(), answer };
        answer.catch(() => {
          cached = null;
        });
      }
      return reply.header('Cache-Control', 'public, max-age=60').send(await cached.answer);
    });

    // A mail app that opens the List-Unsubscribe address instead of posting to it: show the page.
    app.get('/api/v1/email/unsubscribe', async (request, reply) => {
      const page = new URL('/unsubscribe', platform.siteUrl);
      const token = query(request)['token'];
      if (typeof token === 'string') page.searchParams.set('token', token.slice(0, 300));
      noStore(reply);
      return reply.redirect(page.toString(), 302);
    });

    // One press on the emailed link, or the mail app's own button. Works without signing in and takes
    // effect at once: the next pass reads the switch before it sends.
    app.post('/api/v1/email/unsubscribe', stop, async (request, reply) => {
      const raw = query(request)['token'] ?? body(request)['token'];
      const found = platform.hashSecret ? readUnsubscribeToken(platform.hashSecret, raw) : null;
      noStore(reply);
      if (!found) return fail(reply, request, 422, 'VALIDATION_ERROR', 'This unsubscribe link is not valid. Turn emails off in Settings instead.');
      await platform.repo.accounts.update(found.userId, STOP[found.kind], platform.now());
      return reply.send({ status: 'unsubscribed', kind: found.kind });
    });
  };
}
