// apps/api — small helpers shared by every platform route.
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts, type art, type domain, type dto } from '@quad/core';
import type { CardRow } from '@quad/db';

export function fail(
  reply: FastifyReply,
  request: FastifyRequest,
  status: number,
  code: dto.ErrorCode,
  message: string,
  details?: Record<string, unknown>,
): FastifyReply {
  const body: dto.ErrorResponse = { error: { code, message, requestId: request.id, ...(details ? { details } : {}) } };
  return reply.status(status).send(body);
}

/** The signed-in account, or a 401 already sent (then the caller just returns). */
export function requireAccount(request: FastifyRequest, reply: FastifyReply): domain.Account | null {
  if (request.account) return request.account;
  void fail(reply, request, 401, 'UNAUTHENTICATED', 'Sign in to do that.');
  return null;
}

const STAFF: readonly domain.Role[] = ['moderator', 'admin', 'operator'];

/** A moderator or above, or a 401/403 already sent. Permission is always decided here, on the server. */
export function requireStaff(request: FastifyRequest, reply: FastifyReply, min: 'moderator' | 'admin' = 'moderator'): domain.Account | null {
  const account = requireAccount(request, reply);
  if (!account) return null;
  const allowed = min === 'admin' ? account.role === 'admin' || account.role === 'operator' : STAFF.includes(account.role);
  if (allowed) return account;
  void fail(reply, request, 403, 'FORBIDDEN', 'You do not have permission to do that.');
  return null;
}

export function isStaff(account: domain.Account | null): boolean {
  return account !== null && STAFF.includes(account.role);
}

/** Per-user responses must never be stored by a shared cache. */
export function noStore(reply: FastifyReply): void {
  void reply.header('Cache-Control', 'no-store');
}

const pack = promisify(gzip);
/** Whether a caller takes gzip: it is named, and not at q=0. */
const takesGzip = (accept: string): boolean =>
  accept.toLowerCase().split(',').some((part) => {
    const [name, ...rest] = part.trim().split(/\s*;\s*/);
    return name === 'gzip' && !rest.some((r) => /^q=0(\.0*)?$/.test(r));
  });
/** Below this an answer fits in a few packets either way. */
const WORTH_PACKING = 8 * 1024;

/**
 * An `onSend` hook for routes whose answers are mostly drawings: a big one goes out gzipped to whoever
 * takes that. A furnished room is some 300 KB of rows of cells and a tenth of it packed, and nothing on
 * the way out of the machine packs JSON.
 */
export async function packed(request: FastifyRequest, reply: FastifyReply, payload: unknown): Promise<unknown> {
  if (typeof payload !== 'string' || payload.length < WORTH_PACKING || reply.hasHeader('content-encoding')) return payload;
  void reply.header('vary', [reply.getHeader('vary'), 'accept-encoding'].flat().filter(Boolean).join(', '));
  if (!takesGzip(String(request.headers['accept-encoding'] ?? ''))) return payload;
  const small = await pack(payload);
  void reply.header('content-encoding', 'gzip').header('content-length', small.length);
  return small;
}

export function body(request: FastifyRequest): Record<string, unknown> {
  const value = request.body;
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function query(request: FastifyRequest): Record<string, string | undefined> {
  return (request.query ?? {}) as Record<string, string | undefined>;
}

export function param(request: FastifyRequest, name: string): string {
  return ((request.params ?? {}) as Record<string, string | undefined>)[name] ?? '';
}

/** A bounded integer from a query string, falling back when absent or junk. */
export function intParam(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  return Number.isInteger(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

/** Trim and bound free text; null when empty. Control characters are dropped. */
export function cleanText(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();
  return text.length === 0 ? null : text.slice(0, max);
}

/** Stored art was validated on the way in; this only narrows the type on the way out. */
function asArt(value: unknown): art.ItemArt | undefined {
  return value && typeof value === 'object' ? (value as art.ItemArt) : undefined;
}

export function toCard(row: CardRow): contracts.PlayerCard {
  const frame = asArt(row.frame);
  return {
    handle: row.handle,
    ...(row.displayName ? { displayName: row.displayName } : {}),
    look: row.look,
    ...(frame ? { frame } : {}),
    ...(row.title ? { title: row.title } : {}),
    ...(row.guild?.tag ? { guildTag: row.guild.tag } : {}),
  };
}

/**
 * The Monday of the week `now` falls in on a campus clock (`zone`, an IANA name), as that calendar
 * day's 00:00 UTC: the day weekly boards and challenges start over, and the first campus day they
 * count (docs/LEADERBOARDS.md "Windows"). It names a day, not an instant: `campusMidnight` gives the instant.
 */
export function weekStart(now: Date, zone = 'UTC'): Date {
  const today = new Date(`${contracts.localDay(now, zone)}T00:00:00Z`);
  const day = (today.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(today.getTime() - day * 86_400_000);
}

/** The instant a campus day begins: `day` is that day's 00:00 UTC, as `weekStart` returns it. */
export function campusMidnight(day: Date, zone: string): Date {
  // Noon UTC of the day before is inside that day on every clock within 12 hours of UTC.
  return contracts.nextMidnight(new Date(day.getTime() - 12 * 3_600_000), zone);
}

/** Cards for a list of player ids, in the same order, skipping any that no longer resolve. */
export function cardsOf<T extends { readonly userId: string }>(rows: readonly T[], cards: ReadonlyMap<string, CardRow>): Array<T & { readonly card: contracts.PlayerCard }> {
  const out: Array<T & { readonly card: contracts.PlayerCard }> = [];
  for (const row of rows) {
    const card = cards.get(row.userId);
    if (card) out.push({ ...row, card: toCard(card) });
  }
  return out;
}
