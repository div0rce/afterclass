// @quad/realtime — presence coalescing (WEBSOCKETS.md §16). Broadcasting the count on every join
// or leave costs N sends per change, so a burst of N joins (a reconnect storm after a deploy) costs
// O(N²). Instead a canvas is broadcast at most once per interval: the first change on a quiet canvas
// goes out at once, later changes in the same interval mark it dirty and one trailing broadcast
// carries the count as of that moment. A burst of any size costs O(N) sends per interval.
import type { SubscriptionRegistry } from './subscription-registry.js';

export const PRESENCE_INTERVAL_MS = 1000;

interface Cooldown {
  dirty: boolean;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class PresenceCoalescer {
  readonly #registry: SubscriptionRegistry;
  readonly #intervalMs: number;
  readonly #cooling = new Map<string, Cooldown>();

  constructor(registry: SubscriptionRegistry, intervalMs = PRESENCE_INTERVAL_MS) {
    this.#registry = registry;
    this.#intervalMs = intervalMs;
  }

  /** The subscriber count of `canvasId` changed. */
  changed(tenantId: string, canvasId: string): void {
    const key = `${tenantId}\u0000${canvasId}`;
    const cooldown = this.#cooling.get(key);
    if (cooldown) {
      cooldown.dirty = true;
      return;
    }
    this.#flush(key, tenantId, canvasId);
  }

  #flush(key: string, tenantId: string, canvasId: string): void {
    const cooldown: Cooldown = {
      dirty: false,
      timer: setTimeout(() => {
        this.#cooling.delete(key);
        if (cooldown.dirty) this.#flush(key, tenantId, canvasId);
      }, this.#intervalMs),
    };
    cooldown.timer.unref?.();
    // Cool down before sending: a send that drops a slow socket calls changed() synchronously, and
    // that must mark this canvas dirty (one trailing correction), not start a nested broadcast.
    this.#cooling.set(key, cooldown);
    this.#registry.broadcast(tenantId, canvasId, { type: 'PresenceUpdated', approximateActive: this.#registry.subscriberCount(canvasId) });
  }

  /** Cancel pending broadcasts (server shutdown). */
  close(): void {
    for (const { timer } of this.#cooling.values()) clearTimeout(timer);
    this.#cooling.clear();
  }
}
