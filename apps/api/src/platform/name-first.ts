// apps/api — a name first. Every account is created under a name nobody chose (`user_` and hex
// digits). Until its player picks one, the account may only sign in and out, set itself up or delete
// itself; any other write is refused here, on the server, whatever page sent it. So nothing a
// player does is ever shown to others under a name they did not pick (docs/API.md "A name first").
import type { FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts } from '@quad/core';
import type { PlatformRepository } from '@quad/db';
import { fail } from './http.js';

const READS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * The writes an account may make before it has a name, by route: signing in and out, its own
 * settings (the name is one of them) and deleting itself, first run, and the counters every page
 * sends (they name nobody).
 */
const BEFORE_NAME: readonly RegExp[] = [/^\/api\/v1\/auth\//, /^\/api\/v1\/account$/, /^\/api\/v1\/account\/onboarding\//, /^\/api\/v1\/(views|visits)$/, /^\/api\/v1\/app\/installed$/];

/** Whether a request to this route goes through for an account with no name yet. */
export function allowedBeforeName(method: string, route: string): boolean {
  return READS.has(method.toUpperCase()) || BEFORE_NAME.some((open) => open.test(route.split('?')[0] ?? ''));
}

/** Accounts known to have a name are not asked about again; the list starts over rather than grow without end. */
const REMEMBERED = 50_000;

/** The check, as a hook that runs before every route's own handler. */
export function makeNameFirst(accounts: PlatformRepository['accounts']) {
  // A name, once picked, can be changed but never given back: the placeholder shape is not a valid name.
  const named = new Set<string>();
  return async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | undefined> => {
    const account = request.account;
    if (!account || named.has(account.userId) || allowedBeforeName(request.method, request.routeOptions.url ?? request.url)) return undefined;
    if (await accounts.nameless(account.userId)) {
      return fail(reply, request, 409, 'CONFLICT', 'Pick your name to start playing.', { reason: contracts.NAME_REQUIRED });
    }
    if (named.size >= REMEMBERED) named.clear();
    named.add(account.userId);
    return undefined;
  };
}
