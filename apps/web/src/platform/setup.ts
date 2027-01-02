// apps/web — who still has first run ahead of them, where a page sends them for it, and which step
// of it they are shown. Used by the platform's pages (player.tsx), a game's own pages
// (auth/auth-client.ts) and first run itself (start.tsx). It only moves the player: what an
// unfinished account may do is decided by the API (docs/API.md "A name first").
import { platform } from '@quad/core';

/**
 * What stays open before first run is finished: first run itself, signing in, the settings (signing
 * out everywhere and deleting the account live there) and the pages anyone may read.
 */
const OPEN = ['/start', '/signin', '/settings', '/privacy', '/terms', '/unsubscribe', '/partners', '/schools', '/policy'] as const;

/**
 * Whether an account has first run ahead of it: not finished, still under the name it was created with, or not
 * yet past the line that Afterclass is 18 and over (docs/adr/0059-eighteen-and-over.md).
 */
export function unfinished(account: { readonly onboarded: boolean; readonly handle: string; readonly ageLine: boolean }): boolean {
  return !account.onboarded || !account.ageLine || platform.isPlaceholderHandle(account.handle);
}

/** Whether a path is one an unfinished account may stay on. */
export function openBeforeSetup(pathname: string): boolean {
  return OPEN.some((open) => pathname === open || pathname.startsWith(`${open}/`));
}

/**
 * First run, coming back to this page when it ends. `here` is a path on this site with its query; the
 * API checks it again before anyone is sent there.
 */
export function setupAddress(here: string): string {
  return here === '/' || !here.startsWith('/') ? '/start' : `/start?next=${encodeURIComponent(here)}`;
}

/**
 * A new account's steps, in order, after the opening and the sign-in that every first run begins with.
 * `name` and `class` are required, and so is `phone` where texts can be sent (the server will not finish
 * first run without them). `look` and `room` can be skipped. `line` is for an account from before the 18 and
 * over line: a new one went past it at the email, and says so with its class.
 */
export const STEPS = ['line', 'name', 'class', 'look', 'phone', 'room'] as const;
export type Step = (typeof STEPS)[number];

/**
 * The steps this account is asked. A new account gets them all, less the phone when no code can be
 * texted (or a number is verified already). An account that finished first run before a name was asked for comes back for what it is missing and nothing
 * else: the line it was never shown, its name, and its phone where one is owed. None left means it has no business in first run.
 */
export function stepsFor(account: { readonly onboarded: boolean; readonly named: boolean; readonly ageLine: boolean }, offer: { readonly phone: boolean }): readonly Step[] {
  if (account.onboarded) return STEPS.filter((s) => (s === 'line' && !account.ageLine) || (s === 'name' && !account.named) || (s === 'phone' && offer.phone));
  return STEPS.filter((s) => s !== 'line' && (s !== 'phone' || offer.phone));
}

/**
 * The step to show: always one of `steps`, when there are any. `at` is where this browser says the
 * player left off.
 * Without a name there is only the name, whatever a stale tab remembers; with one, carry on where
 * the tab left off, or just after the name. Nothing after the phone opens until the number is
 * verified, and nothing after the class until it is answered.
 */
export function stepAt(
  steps: readonly Step[],
  at: string | null,
  has: { readonly ageLine: boolean; readonly named: boolean; readonly phoneVerified: boolean; readonly answered: boolean },
): Step {
  const first = steps[0] ?? 'name';
  if (!has.ageLine && steps.includes('line')) return 'line';
  if (!has.named && steps.includes('name')) return 'name';
  const afterName = steps[steps.indexOf('name') + 1] ?? first;
  // A tab left on the phone step comes back with the number verified and that step gone: go on from it.
  // So does one left on the friends step or the daily's, which first run used to have after it.
  const past = at === 'phone' || at === 'friends' || at === 'daily' ? steps.find((s) => STEPS.indexOf(s) > STEPS.indexOf('phone')) : undefined;
  const resumed = steps.find((s) => s === at) ?? past ?? afterName;
  const verified = steps.includes('phone') && !has.phoneVerified && steps.indexOf(resumed) > steps.indexOf('phone') ? 'phone' : resumed;
  return steps.includes('class') && !has.answered && steps.indexOf(verified) > steps.indexOf('class') ? 'class' : verified;
}
