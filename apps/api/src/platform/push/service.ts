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
    if (!transport) return { available: false, publicKey: null, on: false, earned: false };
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
      let sent = false;
      for (const target of targets) {
        const outcome = await transport.send(target, payload, { ttlSeconds: PUSH_TTL_SECONDS, topic: input.message.tag });
        if (outcome === 'gone') await repo.push.forget(target.id);
        if (outcome === 'sent') {
          sent = true;
          await repo.push.delivered(target.id, at);
        }
      }
      if (sent) count(input.day, input.tenantId, 'push_sent');
      return sent ? 'sent' : 'failed';
    } catch (err) {
      warn('a push failed', err);
      return 'failed';
    }
  }

  async function prune(): Promise<void> {
    await repo.push.prune(new Date(now().getTime() - SEND_KEEP_DAYS * 86_400_000));
  }

  return { available: transport !== undefined, state, subscribe, off, notify, prune, count };
}
