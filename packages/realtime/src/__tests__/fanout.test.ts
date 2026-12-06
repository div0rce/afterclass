import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ws } from '@quad/core';
import { SubscriptionRegistry, type RealtimeConnection } from '../subscription-registry.js';
import { boundedSend, SLOW_CONSUMER_CLOSE_CODE, type BufferedSocket } from '../backpressure.js';
import { PresenceCoalescer } from '../presence.js';

const DELTA: ws.ServerToClientMessage = { type: 'Heartbeat' };
const CAP = 1024;

/** A socket that never drains: every send stays in its buffer, like a client that stopped reading. */
function stuckSocket(): BufferedSocket & { closes: Array<[number | undefined, string | undefined]>; sends: number } {
  const socket = {
    bufferedAmount: 0,
    sends: 0,
    closes: [] as Array<[number | undefined, string | undefined]>,
    send(data: string) {
      socket.sends += 1;
      socket.bufferedAmount += data.length;
    },
    close(code?: number, reason?: string) {
      socket.closes.push([code, reason]);
    },
  };
  return socket;
}

function socketConn(registry: SubscriptionRegistry, id: string, socket: BufferedSocket): RealtimeConnection {
  const sendRaw = boundedSend(socket, CAP, () => registry.remove(id));
  return { id, tenantId: 't', send: (m) => void sendRaw(JSON.stringify(m)) };
}

describe('boundedSend', () => {
  it('never lets a stuck socket buffer grow past the cap plus one message', () => {
    const socket = stuckSocket();
    const send = boundedSend(socket, CAP, () => {});
    const message = 'x'.repeat(100);
    for (let i = 0; i < 10_000; i += 1) send(message);
    expect(socket.bufferedAmount).toBeLessThanOrEqual(CAP + message.length);
    expect(socket.sends).toBeLessThan(20);
  });

  it('closes a slow consumer once with the slow-consumer code and reports the drop once', () => {
    const socket = stuckSocket();
    const onDrop = vi.fn();
    const send = boundedSend(socket, CAP, onDrop);
    const results = Array.from({ length: 50 }, () => send('x'.repeat(100)));
    expect(results.filter(Boolean).length).toBeLessThan(results.length);
    expect(socket.closes).toEqual([[SLOW_CONSUMER_CLOSE_CODE, 'slow consumer']]);
    expect(onDrop).toHaveBeenCalledTimes(1);
  });

  it('keeps sending to a socket that drains', () => {
    const socket = stuckSocket();
    const send = boundedSend(socket, CAP, () => {});
    for (let i = 0; i < 1000; i += 1) {
      expect(send('x'.repeat(100))).toBe(true);
      socket.bufferedAmount = 0; // the client read it
    }
    expect(socket.closes).toEqual([]);
  });

  it('drops a slow consumer from fan-out without stalling the others', () => {
    const registry = new SubscriptionRegistry();
    const slow = stuckSocket();
    registry.add(socketConn(registry, 'slow', slow));
    registry.subscribe('slow', 'c');
    const healthy = Array.from({ length: 10 }, (_, i) => {
      const socket = stuckSocket();
      registry.add(socketConn(registry, `ok${i}`, socket));
      registry.subscribe(`ok${i}`, 'c');
      return socket;
    });
    for (let i = 0; i < 500; i += 1) {
      registry.broadcast('t', 'c', DELTA);
      for (const socket of healthy) socket.bufferedAmount = 0;
    }
    expect(slow.closes).toEqual([[SLOW_CONSUMER_CLOSE_CODE, 'slow consumer']]);
    expect(registry.subscriberCount('c')).toBe(10); // removed, so presence no longer counts it
    for (const socket of healthy) expect(socket.sends).toBe(500);
  });
});

describe('PresenceCoalescer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function counted(registry: SubscriptionRegistry, id: string, inbox: ws.ServerToClientMessage[]): void {
    registry.add({ id, tenantId: 't', send: (m) => inbox.push(m) });
  }

  it('costs O(N) presence sends for N joins, not O(N²)', () => {
    const N = 500;
    const registry = new SubscriptionRegistry();
    const presence = new PresenceCoalescer(registry, 1000);
    const inbox: ws.ServerToClientMessage[] = [];
    for (let i = 0; i < N; i += 1) {
      counted(registry, `c${i}`, inbox);
      registry.subscribe(`c${i}`, 'canvas');
      presence.changed('t', 'canvas');
    }
    vi.runAllTimers();
    // One leading broadcast (1 subscriber) and one trailing broadcast (N subscribers).
    expect(inbox.length).toBeLessThanOrEqual(2 * N);
    expect(inbox.length).toBe(1 + N);
    // Every subscriber ends on the true count.
    expect(inbox.at(-1)).toEqual({ type: 'PresenceUpdated', approximateActive: N });
    presence.close();
  });

  it('broadcasts the first change at once and at most once per interval after that', () => {
    const registry = new SubscriptionRegistry();
    const presence = new PresenceCoalescer(registry, 1000);
    const inbox: ws.ServerToClientMessage[] = [];
    counted(registry, 'a', inbox);
    registry.subscribe('a', 'canvas');
    presence.changed('t', 'canvas');
    expect(inbox).toEqual([{ type: 'PresenceUpdated', approximateActive: 1 }]);

    presence.changed('t', 'canvas');
    presence.changed('t', 'canvas');
    expect(inbox).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(inbox).toHaveLength(2);
    vi.advanceTimersByTime(5000); // nothing changed since: no more sends
    expect(inbox).toHaveLength(2);

    presence.changed('t', 'canvas'); // quiet again, so immediate
    expect(inbox).toHaveLength(3);
    presence.close();
  });

  it('coalesces the leaves caused by its own broadcast dropping slow sockets, then corrects the count', () => {
    const registry = new SubscriptionRegistry();
    const presence = new PresenceCoalescer(registry, 1000);
    for (let i = 0; i < 3; i += 1) {
      const socket = stuckSocket();
      socket.bufferedAmount = CAP + 1; // already over the cap: the next send drops it
      const sendRaw = boundedSend(socket, CAP, () => {
        registry.remove(`slow${i}`);
        presence.changed('t', 'canvas'); // what the route does on a drop, synchronously
      });
      registry.add({ id: `slow${i}`, tenantId: 't', send: (m) => void sendRaw(JSON.stringify(m)) });
      registry.subscribe(`slow${i}`, 'canvas');
    }
    const inbox: ws.ServerToClientMessage[] = [];
    counted(registry, 'ok', inbox);
    registry.subscribe('ok', 'canvas');

    presence.changed('t', 'canvas');
    expect(inbox).toEqual([{ type: 'PresenceUpdated', approximateActive: 4 }]); // one broadcast, not one per drop
    vi.advanceTimersByTime(1000);
    expect(inbox.at(-1)).toEqual({ type: 'PresenceUpdated', approximateActive: 1 });
    expect(inbox).toHaveLength(2);
    presence.close();
  });

  it('sends nothing after close', () => {
    const registry = new SubscriptionRegistry();
    const presence = new PresenceCoalescer(registry, 1000);
    const inbox: ws.ServerToClientMessage[] = [];
    counted(registry, 'a', inbox);
    registry.subscribe('a', 'canvas');
    presence.changed('t', 'canvas');
    presence.changed('t', 'canvas');
    presence.close();
    vi.runAllTimers();
    expect(inbox).toHaveLength(1);
  });
});
