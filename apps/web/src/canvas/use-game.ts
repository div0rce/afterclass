'use client';

// apps/web — the game state the screen holds: `GET /canvas/current/game` and the live messages folded
// into it. The clock every countdown reads is the server's: the offset between its `now` and this
// device's is measured on each answer, so a wrong phone clock changes nothing.
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiPath } from '@/lib/api-base';
import { applyGameMessage, isGameState, refreshAt, type Game, type GameMessage, type Me } from './game';

interface Held {
  readonly game: Game;
  /** Server clock minus this device's, in ms. */
  readonly offset: number;
}

export interface GameHandle {
  readonly game: Game | null;
  /** The server's clock, ticking once a second; 0 until the first answer. */
  readonly now: number;
  /** The player's standing after a play, as the server just reported it. */
  readonly setMe: (me: Me, serverNow?: number) => void;
  readonly onMessage: (message: GameMessage) => void;
  readonly reload: () => void;
}

async function fetchGame(): Promise<Held | null> {
  try {
    const res = await fetch(apiPath('/api/v1/canvas/current/game'), { credentials: 'include', cache: 'no-store' });
    const body = res.ok ? ((await res.json()) as unknown) : null;
    return isGameState(body) ? { game: body, offset: body.now - Date.now() } : null;
  } catch {
    return null; // display only: without it the screen is the plain one-pixel game
  }
}

/** The session cookie rides along, so a signed-in player's answer carries their own standing. */
export function useGame(): GameHandle {
  const [held, setHeld] = useState<Held | null>(null);
  const [tick, setTick] = useState(0);
  const [turn, setTurn] = useState(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    let active = true;
    void fetchGame().then((next) => {
      if (!active || !next) return;
      setHeld(next);
      setTick(Date.now());
    });
    return () => {
      active = false;
      alive.current = false;
    };
  }, [turn]);

  const reload = useCallback(() => setTurn((t) => t + 1), []);

  // One clock for every countdown on the screen.
  const loaded = held !== null;
  useEffect(() => {
    if (!loaded) return undefined;
    const id = setInterval(() => setTick(Date.now()), 1000);
    const onVisible = (): void => {
      if (!document.hidden) reload(); // a phone back from sleep asks again instead of trusting a stale tab
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loaded, reload]);

  // Ask again when a charge lands or an event starts or ends: the refill times change there.
  // ponytail: one GET per player per boundary, spread over 3 s; push the new standing over the socket if that ever shows up in load.
  useEffect(() => {
    if (!held) return undefined;
    const now = Date.now() + held.offset;
    const at = refreshAt(held.game, now);
    if (at === null) return undefined;
    const id = setTimeout(reload, Math.min(at - now, 3_600_000) + 300 + Math.random() * 3000);
    return () => clearTimeout(id);
  }, [held, reload]);

  const setMe = useCallback((me: Me, serverNow?: number) => {
    setHeld((current) => (current ? { game: { ...current.game, me }, offset: serverNow === undefined ? current.offset : serverNow - Date.now() } : current));
  }, []);

  const onMessage = useCallback(
    (message: GameMessage) => {
      if (message.type === 'GameRulesChanged') {
        setTimeout(() => alive.current && reload(), Math.random() * 3000);
        return;
      }
      setHeld((current) => (current ? { ...current, game: applyGameMessage(current.game, message) } : current));
    },
    [reload],
  );

  return { game: held?.game ?? null, now: held && tick ? tick + held.offset : 0, setMe, onMessage, reload };
}
