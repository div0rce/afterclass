'use client';

// apps/web — who is playing. One request to /api/v1/account, shared by the whole page through
// context and refreshed when the tab regains focus (a sign-in or purchase in another tab shows up).
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { platform } from '@quad/core';
import { api, forget } from './api';

export type Player = Extract<platform.AccountResponse, { authenticated: true }>;

interface PlayerState {
  /** undefined while loading, null when signed out. */
  readonly player: Player | null | undefined;
  readonly refresh: () => Promise<void>;
}

const PlayerContext = createContext<PlayerState>({ player: undefined, refresh: () => Promise.resolve() });

export function PlayerProvider({ children }: { readonly children: ReactNode }) {
  const [player, setPlayer] = useState<Player | null | undefined>(undefined);
  const refresh = useCallback(
    () =>
      api<platform.AccountResponse>('GET', '/api/v1/account').then((res) => {
        // A failed request keeps what we knew; only a real answer changes who is playing.
        if (res.ok && res.data) {
          const next = res.data.authenticated ? res.data : null;
          setPlayer((known) => {
            // Somebody else (or nobody) is playing now: nothing the last player was shown is kept.
            if (known !== undefined && (known?.card.handle ?? null) !== (next?.card.handle ?? null)) forget();
            return next;
          });
        }
        else setPlayer((known) => (known === undefined ? null : known));
      }),
    [],
  );
  useEffect(() => {
    void refresh();
    const onFocus = (): void => void refresh();
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onFocus);
    };
  }, [refresh]);
  return <PlayerContext.Provider value={{ player, refresh }}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerState {
  return useContext(PlayerContext);
}
