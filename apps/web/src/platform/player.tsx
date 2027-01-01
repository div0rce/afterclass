'use client';

// apps/web — who is playing. One request to /api/v1/account, shared by the whole page through
// context and refreshed when the tab regains focus (a sign-in or purchase in another tab shows up).
// An account that left first run unfinished is sent back to it from here, whatever page it opened.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import type { platform } from '@quad/core';
import { api, forget, onEarning } from './api';
import { openBeforeSetup, setupAddress, unfinished } from './setup';
import { Bones } from './bones';

export type Player = Extract<platform.AccountResponse, { authenticated: true }>;

/** How long after a write the account is read again: a run of quick writes asks once. */
const EARNED_MS = 500;

interface PlayerState {
  /** undefined while loading, null when signed out. */
  readonly player: Player | null | undefined;
  readonly refresh: () => Promise<void>;
}

const PlayerContext = createContext<PlayerState>({ player: undefined, refresh: () => Promise.resolve() });

export function PlayerProvider({ children }: { readonly children: ReactNode }) {
  const [player, setPlayer] = useState<Player | null | undefined>(undefined);
  /** The handle last seen here: undefined until the first answer. */
  const seated = useRef<string | null | undefined>(undefined);
  const refresh = useCallback(
    () =>
      api<platform.AccountResponse>('GET', '/api/v1/account').then((res) => {
        // A failed request keeps what we knew; only a real answer changes who is playing.
        if (res.ok && res.data) {
          const next = res.data.authenticated ? res.data : null;
          const handle = next?.card.handle ?? null;
          // Somebody else (or nobody) is playing now: nothing the last player was shown is kept.
          if (seated.current !== undefined && seated.current !== handle) forget();
          seated.current = handle;
          setPlayer(next);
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
    // Something was just played, bought or accepted: a moment later, once, ask what it earned.
    let soon: ReturnType<typeof setTimeout> | undefined;
    const stop = onEarning(() => {
      clearTimeout(soon);
      soon = setTimeout(onFocus, EARNED_MS);
    });
    return () => {
      clearTimeout(soon);
      stop();
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onFocus);
    };
  }, [refresh]);
  // First run comes before everything else: an account that quit it halfway lands back in it, and
  // returns to this page when it is done. The page itself is not drawn for them in the meantime.
  const pathname = usePathname() ?? '';
  const held = player ? unfinished({ onboarded: player.onboarded, handle: player.card.handle, ageLine: player.details.ageLine }) && !openBeforeSetup(pathname) : false;
  useEffect(() => {
    if (held) window.location.replace(setupAddress(`${window.location.pathname}${window.location.search}`));
  }, [held]);
  return (
    <PlayerContext.Provider value={{ player, refresh }}>
      {held ? (
        <Bones of={['title', 'card 300']} />
      ) : (
        children
      )}
    </PlayerContext.Provider>
  );
}

export function usePlayer(): PlayerState {
  return useContext(PlayerContext);
}
