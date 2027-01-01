// apps/web — the server's clock on a page, for a room game that counts down and moves by itself
// (docs/PASSBACK.md, docs/SPACEBUS.md). Every picture of a room says when it was made. The picture that got
// here fastest was the least late, so the best guess of the server's clock is the furthest ahead any has put it.
import { useCallback, useEffect, useRef, useState } from 'react';

/** How far the server's clock is ahead of this phone's, after one more picture. */
export const ahead = (was: number | null, made: number, here: number): number => (was === null ? made - here : Math.max(was, made - here));

/** The server's time, read whenever it is asked for. */
export function useServerClock(made: number): () => number {
  const off = useRef<number | null>(null);
  const seen = useRef(0);
  useEffect(() => {
    if (seen.current === made) return;
    seen.current = made;
    off.current = ahead(off.current, made, Date.now());
  }, [made]);
  return useCallback(() => Date.now() + (off.current ?? 0), []);
}

/** The same, as a number that moves `every` ms, for what is drawn from it. */
export function useServerNow(made: number, every: number): number {
  const clock = useServerClock(made);
  const [now, setNow] = useState(made);
  useEffect(() => {
    const t = setInterval(() => setNow(clock()), every);
    return () => clearInterval(t);
  }, [clock, every]);
  return now;
}

/** Minutes and seconds left, never below nothing. */
export function left(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
