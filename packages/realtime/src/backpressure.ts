// @quad/realtime — per-socket send bound (WEBSOCKETS.md §14). A send never waits on the client: if
// the socket's outbound buffer is already over the cap, the client is too slow (or dead) to keep up,
// so it is closed with SLOW_CONSUMER_CLOSE_CODE and every later send to it is a no-op. The client
// reconnects and resyncs from the snapshot (§12). Memory per socket is bounded by the cap plus one
// message, and fan-out to everyone else never stalls behind it.

/** RFC 6455 "Try Again Later": the server dropped this client for falling behind. */
export const SLOW_CONSUMER_CLOSE_CODE = 1013;

/** The part of a `ws` WebSocket the bound needs. */
export interface BufferedSocket {
  readonly bufferedAmount: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

/**
 * Wrap `socket.send` so it never queues past `maxBufferedBytes`. The first over-cap send closes the
 * socket and calls `onDrop` once; it and every later send return false without queueing anything.
 */
export function boundedSend(socket: BufferedSocket, maxBufferedBytes: number, onDrop: () => void): (data: string) => boolean {
  let dropped = false;
  return (data) => {
    if (dropped) return false;
    if (socket.bufferedAmount > maxBufferedBytes) {
      dropped = true;
      try {
        socket.close(SLOW_CONSUMER_CLOSE_CODE, 'slow consumer');
      } catch {
        /* already closing */
      }
      onDrop();
      return false;
    }
    try {
      socket.send(data);
      return true;
    } catch {
      return false; // socket already closed
    }
  };
}
