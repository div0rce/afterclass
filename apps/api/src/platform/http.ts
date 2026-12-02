// apps/api — small helpers shared by every platform route.
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { art, domain, dto, platform as contracts } from '@quad/core';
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
  const avatar = asArt(row.avatar);
  const frame = asArt(row.frame);
  return {
    handle: row.handle,
    ...(row.displayName ? { displayName: row.displayName } : {}),
    ...(avatar ? { avatar } : {}),
    ...(frame ? { frame } : {}),
    ...(row.title ? { title: row.title } : {}),
    ...(row.guild?.tag ? { guildTag: row.guild.tag } : {}),
  };
}

/** Monday 00:00 UTC of the week `now` falls in: where weekly boards and challenges start over. */
export function weekStart(now: Date): Date {
  const day = (now.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day));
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
