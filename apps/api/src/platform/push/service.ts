// apps/api — push to an installed Afterclass (docs/NOTIFICATIONS.md §14). One function sends:
// `notify`. It takes the player's one push for the campus day before anything leaves, so a player
// gets one a day at most whatever asks, and it forgets a browser the push service says is gone.
// Without a transport (no keys configured) push is "not available": nothing is asked, stored or sent.
import { push as rules } from '@quad/core';
import type { PlatformRepository } from '@quad/db';
import type { PushTransport } from './transport.js';

/** A push waits this long at the push service for a phone that is off, then is dropped: old news is not sent. */
export const PUSH_TTL_SECONDS = 12 * 3600;
/** The day's cap is a day's: its rows are kept this long, then pruned. */
const SEND_KEEP_DAYS = 14;
const PRUNE_EVERY_MS = 3600_000;

export interface PushDeps {
  readonly repo: PlatformRepository;
  readonly transport?: PushTransport;
  readonly now: () => Date;
  readonly warn: (message: string, err?: unknown) => void;
}

export type Push = ReturnType<typeof createPush>;

export function createPush({ repo, transport, now, warn }: PushDeps) {
  const count = (day: string, tenantId: string, step: rules.AppStep): void => {
    void repo.growth.count(day, tenantId, rules.APP_METRIC, step).catch((err: unknown) => warn('an app counter failed', err));
  };

  async function state(userId: string): Promise<rules.PushState> {
    // Without keys nothing new is offered, but a subscription kept from before is still reported, so
    // its owner can still see it and turn it off.
    if (!transport) return { available: false, publicKey: null, on: await repo.push.isOn(userId), earned: false };
    const [on, earned] = await Promise.all([repo.push.isOn(userId), repo.push.earned(userId)]);
    return { available: true, publicKey: transport.publicKey, on, earned };
  }

  /**
   * Turn push on in one browser. `unavailable`: no keys configured. `not_yet`: the account has not
   * finished a game, and the ask comes only after a first result, so the server refuses what the page
   * should not have offered.
   */
  async function subscribe(account: { userId: string; tenantId: string; day: string }, command: rules.SubscribeCommand): Promise<'ok' | 'unavailable' | 'not_yet'> {
    if (!transport) return 'unavailable';
    if (!(await repo.push.earned(account.userId))) return 'not_yet';
    const first = await repo.push.subscribe({ userId: account.userId, endpoint: command.endpoint, p256dh: command.keys.p256dh, auth: command.keys.auth, max: rules.MAX_DEVICES, now: now() });
    if (first && !(await repo.accounts.isSynthetic(account.userId))) count(account.day, account.tenantId, 'push_on');
    return 'ok';
  }

  /** Off, on every device, at once. Works whether or not push is configured: off is never refused. */
  async function off(account: { userId: string; tenantId: string; day: string }): Promise<void> {
    const had = await repo.push.off(account.userId);
    if (had > 0 && !(await repo.accounts.isSynthetic(account.userId))) count(account.day, account.tenantId, 'push_off');
  }

  /**
   * Signing out takes push with it, so the next person to hold the phone is not shown someone else's
   * score: one browser when its owner signs out there (`endpoint`), every browser on "sign out
   * everywhere". Not counted as turning push off: the player did not ask for that.
   */
  /**
   * Whether a browser's own subscription is still one of the account's. Off on one device deletes
   * them all, and the other browsers still hold theirs: this is how one of those finds out.
   */
  function here(userId: string, endpoint: string): Promise<boolean> {
    return repo.push.has(userId, endpoint);
  }

  async function signedOut(userId: string, endpoint?: string): Promise<void> {
    if (endpoint === undefined) await repo.push.off(userId);
    else await repo.push.leave(userId, endpoint);
  }

  /**
   * Send a player their one push for `day` (their campus's day). Never throws. `off`: push is not on
   * for them. `capped`: today's was already taken. Whether it reached a phone is the push service's
   * business; `sent` means at least one of the player's browsers accepted it.
   */
  async function notify(input: { userId: string; tenantId: string; day: string; kind: string; message: rules.PushMessage }): Promise<'sent' | 'off' | 'capped' | 'failed' | 'unavailable'> {
    if (!transport) return 'unavailable';
    try {
      const targets = await repo.push.targets(input.userId);
      if (targets.length === 0) return 'off';
      const at = now();
      if (!(await repo.push.take(input.userId, input.day, input.kind, at))) return 'capped';
      const payload = rules.payloadOf(input.message);
      // A player's devices are sent to together: one that does not answer holds up none of the others.
      const outcomes = await Promise.all(
        targets.map(async (target) => {
          const outcome = await transport.send(target, payload, { ttlSeconds: PUSH_TTL_SECONDS, topic: input.message.tag }).catch((): 'failed' => 'failed');
          if (outcome === 'gone') await repo.push.forget(target.id);
          if (outcome === 'sent') await repo.push.delivered(target.id, at);
          return outcome;
        }),
      );
      const sent = outcomes.includes('sent');
      const failed = outcomes.filter((o) => o === 'failed').length;
      // How many and of what kind, never where to or what it said.
      if (failed > 0) warn(`a push service did not take a ${input.kind} push (${failed} of ${outcomes.length} devices)`);
      if (sent) count(input.day, input.tenantId, 'push_sent');
      return sent ? 'sent' : 'failed';
    } catch (err) {
      warn('a push failed', err);
      return 'failed';
    }
  }

  /** Drop the cap's old rows. Asked on every daily pass, whether or not a game is on; does the work once an hour. */
  let prunedAt = Number.NEGATIVE_INFINITY;
  async function prune(): Promise<void> {
    const at = now().getTime();
    if (at - prunedAt < PRUNE_EVERY_MS) return;
    prunedAt = at;
    await repo.push.prune(new Date(at - SEND_KEEP_DAYS * 86_400_000));
  }

  return { available: transport !== undefined, state, subscribe, off, here, signedOut, notify, prune, count };
}
