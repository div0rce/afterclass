// One phone's live stream of a party room, for tests: read over a real socket, frame by frame.
import { request as httpRequest, type IncomingMessage } from 'node:http';
import type { party } from '@quad/core';
import { PLATFORM_HOST, type Player } from './harness.js';

export interface RoomStream {
  readonly frames: party.RoomFrame[];
  readonly ended: () => boolean;
  readonly close: () => void;
  /** The next frame that passes, waiting up to five seconds for it. */
  readonly next: (test: (f: party.RoomFrame) => boolean) => Promise<party.RoomFrame>;
}

/** The live stream over a real socket: frames as they arrive. */
export function stream(port: number, p: Player, code: string): Promise<RoomStream> {
  return new Promise((resolve, reject) => {
    const frames: party.RoomFrame[] = [];
    const waiters: Array<() => void> = [];
    let over = false;
    const req = httpRequest({ host: '127.0.0.1', port, timeout: 10_000, path: `/api/v1/party/rooms/${code}/stream`, headers: { host: PLATFORM_HOST, cookie: p.cookie } }, (res: IncomingMessage) => {
      if (res.statusCode !== 200) return reject(new Error(`stream answered ${res.statusCode}`));
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        buffer += chunk;
        let cut;
        while ((cut = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          if (block.startsWith('data: ')) frames.push(JSON.parse(block.slice(6)) as party.RoomFrame);
          waiters.splice(0).forEach((w) => w());
        }
      });
      res.on('end', () => void (over = true));
      let read = 0;
      const next = (test: (f: party.RoomFrame) => boolean): Promise<party.RoomFrame> =>
        new Promise((done, fail) => {
          const timer = setTimeout(() => fail(new Error(`no such frame; got ${JSON.stringify(frames.slice(read))}`)), 5_000);
          const scan = (): void => {
            for (; read < frames.length; read += 1) {
              const f = frames[read] as party.RoomFrame;
              if (test(f)) {
                read += 1;
                clearTimeout(timer);
                return done(f);
              }
            }
            waiters.push(scan);
          };
          scan();
        });
      resolve({ frames, ended: () => over, close: () => req.destroy(), next });
    });
    req.on('error', reject);
    req.end();
  });
}
export const isRoom = (test: (r: party.RoomView) => boolean) => (f: party.RoomFrame): boolean => f.type === 'room' && test(f.room);
