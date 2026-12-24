'use client';

// apps/web — the parts of the Afterclass homepage that run in the browser: a countdown that starts
// from the server-rendered time and re-renders the page when it reaches zero, and the Daily band's key,
// which asks what today holds for this player.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { daily } from '@quad/core';
import { useApi } from './api';
import { countdownParts } from './countdown';
import { usePlayer } from './player';

const pad = (n: number) => String(n).padStart(2, '0');

/** Ticks once a second on the server's clock; refreshes the page once when the target passes. */
export function useCountdown(target: string, serverNow: number) {
  const [now, setNow] = useState(serverNow);
  const router = useRouter();
  useEffect(() => {
    if (Date.parse(target) <= serverNow) return; // already at zero: nothing to tick or refresh
    // Tick on the server's clock (elapsed time since render), so a browser clock that runs ahead can't
    // reach zero early and refresh while the server still says "upcoming".
    const skew = serverNow - Date.now();
    const id = setInterval(() => {
      const t = Date.now() + skew;
      setNow(t);
      // At zero the lineup changes (a game goes live or ends): re-render the page once from the server.
      if (Date.parse(target) <= t) {
        clearInterval(id);
        router.refresh();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [target, serverNow, router]);
  return countdownParts(target, now);
}

/** "6d 16h 42m 05s" in tabular figures, so the digits never jitter while ticking. */
export function Countdown({ target, serverNow, label }: { readonly target: string; readonly serverNow: number; readonly label: string }) {
  const t = useCountdown(target, serverNow);
  return (
    <time className="ac-count" data-look="live" dateTime={target} aria-label={`${label} ${t.days} days ${t.hours} hours ${t.minutes} minutes`}>
      {t.days}d {pad(t.hours)}h {pad(t.minutes)}m <span aria-hidden="true">{pad(t.seconds)}s</span>
    </time>
  );
}

/** What the Daily band's key says for today's game as the server describes it for this player. */
export function dailyKeyLabel(status: daily.DailyStatus | undefined, httpStatus: number): { readonly text: string; readonly key: boolean } {
  // Not open on this campus, or no game today: there is nothing to play, so nothing looks like a key.
  if (httpStatus === 404) return { text: 'Not here yet', key: false };
  if (status === 'closed') return { text: 'Back tomorrow', key: false };
  if (status === 'done') return { text: 'Results', key: true };
  return { text: 'Play', key: true };
}

/**
 * The Daily band's key. It says Play until the server says otherwise for a signed-in player: a day
 * with no game says so here, instead of behind a key that leads to an empty page.
 */
export function DailyKey() {
  const { player } = usePlayer();
  const today = useApi<daily.DailyState>(player ? '/api/v1/daily' : null);
  const { text, key } = dailyKeyLabel(today.data?.status, today.status);
  return (
    <span className={key ? 'ac-daily-play' : 'ac-daily-note'} data-look="live">
      {text}
    </span>
  );
}
