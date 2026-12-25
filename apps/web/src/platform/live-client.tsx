'use client';

// apps/web — a game's live line, loaded in the browser (never server-rendered or put in a preview):
// how many people are here now, or the next live window in the viewer's own time zone.
import { useEffect, useState } from 'react';
import type { platform } from '@quad/core';
import { apiPath } from '@/lib/api-base';
import { liveLine, viewerTimeZone } from './live';

const POLL_MS = 30_000;

// Several lines on one page share one request.
let shared: { at: number; answer: Promise<platform.LiveGamesResponse | null> } | null = null;
function fetchLive(): Promise<platform.LiveGamesResponse | null> {
  if (shared && Date.now() - shared.at < POLL_MS / 2) return shared.answer;
  const answer = fetch(apiPath('/api/v1/games/live'), { credentials: 'omit', cache: 'no-store' })
    .then((res) => (res.ok ? (res.json() as Promise<platform.LiveGamesResponse>) : null))
    .catch(() => null);
  shared = { at: Date.now(), answer };
  return answer;
}

/** Nothing until the count arrives, and nothing when there is nothing true to say. */
export function LiveNow({ gameId, className, short = false }: { readonly gameId: string; readonly className?: string; readonly short?: boolean }): React.ReactElement | null {
  const [state, setState] = useState<{ game: platform.GameLive; now: number } | null>(null);
  useEffect(() => {
    let active = true;
    const load = (): void => {
      if (document.visibilityState === 'hidden') return;
      void fetchLive().then((res) => {
        const game = res?.games.find((g) => g.id === gameId);
        if (active) setState(res && game ? { game, now: res.now } : null);
      });
    };
    load();
    const id = setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      active = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', load);
    };
  }, [gameId]);
  const line = state ? liveLine(state.game, state.now, viewerTimeZone()) : null;
  if (!line) return null;
  return (
    <span className={className} data-look="live" data-lit={line.lit ? '' : undefined} data-kind={state?.game.here !== null ? 'count' : 'window'} title={line.label}>
      {short ? line.short : line.text}
    </span>
  );
}
