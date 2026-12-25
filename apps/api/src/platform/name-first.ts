// apps/api — a name first. Every account is created under a name nobody chose (`user_` and hex
// digits). Until its player picks one, the account may sign in and out, set itself up, change its
// own settings, say no to anything it is sent, or delete itself; any other write is refused here,
// on the server, whatever page sent it. So nothing a player does is ever shown to others under a
// name they did not pick (docs/API.md "A name first").
import type { FastifyReply, FastifyRequest } from 'fastify';
import { platform as contracts } from '@quad/core';
import type { PlatformRepository } from '@quad/db';
import { fail } from './http.js';

const READS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * The writes an account may make before it has a name, by route. Each is one of four kinds, and a
 * new route belongs here only if it is one of them:
 * - signing in and out, and first run itself;
 * - its own settings, which is where it says no: its details (the name is one) and deleting itself,
 *   its phone, what it is sent and on which devices, and how its feed is tailored. Turning a text,
 *   a mail or a notification off, or taking a phone number back, never waits for a name;
 * - what a mailed link or a shop's own page does: the token in the address is what is checked, not
 *   who happens to be signed in to the browser that opened it;
 * - the counters every page sends, which name nobody.
 * Nothing here plays, spends, earns, or is seen by another player.
 */
const BEFORE_NAME: readonly RegExp[] = [
  /^\/api\/v1\/auth\//,
  /^\/api\/v1\/account\/onboarding\//,
  /^\/api\/v1\/account$/,
  /^\/api\/v1\/account\/phone(\/verify)?$/,
  /^\/api\/v1\/notifications\/preferences$/,
  /^\/api\/v1\/push(\/(here|leave))?$/,
  /^\/api\/v1\/feed\/(me|reset)$/,
  /^\/api\/v1\/email\/unsubscribe$/,
  /^\/api\/v1\/schools\/interest(\/(confirm|unsubscribe))?$/,
  /^\/api\/v1\/partners\/plan\//,
  /^\/api\/v1\/(views|views\/left|visits)$/,
  /^\/api\/v1\/app\/installed$/,
];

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
