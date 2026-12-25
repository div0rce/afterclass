'use client';

// apps/web — the parts of the Afterclass homepage that run in the browser: a countdown that starts
// from the server-rendered time and re-renders the page when it reaches zero, and the Daily band's key,
// which asks what today holds for this player.
import { DAILY_CLOSED } from './daily-here';
import { useEffect, useRef, useState } from 'react';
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

/** The longest a browser timer runs. */
const TIMER_MAX_MS = 2 ** 31 - 1;

/**
 * How long until the Daily band's answer is yesterday's: a moment after today's game closes. Null when
 * there is nothing to wait for (no game today, or the close already passed).
 */
export function dailyAskAgainIn(closesAt: string | undefined, now: number): number | null {
  const wait = closesAt ? Date.parse(closesAt) - now : Number.NaN;
  return Number.isFinite(wait) && wait > 0 ? Math.min(wait + 1000, TIMER_MAX_MS) : null;
}

/** An answer younger than this is not asked for again when the page is looked at again. */
const DAILY_FRESH_MS = 60_000;

/**
 * The Daily band's key. It says Play until the server says otherwise for a signed-in player: a day
 * with no game says so here, instead of behind a key that leads to an empty page. The answer is one
 * player's: when somebody else signs in from another tab, the key starts over and asks for them.
 */
export function DailyKey() {
  const handle = usePlayer().player?.card.handle;
  return <DailyKeyOf key={handle ?? ''} signedIn={handle !== undefined} />;
}

/** One player's key. The answer is for one day, so it is asked for again when today's game closes and when the page is looked at again. */
function DailyKeyOf({ signedIn }: { readonly signedIn: boolean }) {
  const today = useApi<daily.DailyState>(signedIn ? '/api/v1/daily' : null);
  const { reload } = today;
  const closesAt = today.data?.closesAt;
  const asked = useRef(0);
  useEffect(() => {
    if (!signedIn) return undefined;
    asked.current = Date.now();
    const again = (): void => {
      asked.current = Date.now();
      reload();
    };
    const looked = (): void => {
      if (document.visibilityState === 'visible' && Date.now() - asked.current > DAILY_FRESH_MS) again();
    };
    const wait = dailyAskAgainIn(closesAt, Date.now());
    const timer = wait === null ? null : setTimeout(again, wait);
    document.addEventListener('visibilitychange', looked);
    // Played over this page (daily-here.tsx): the key says so as the game closes.
    window.addEventListener(DAILY_CLOSED, again);
    return () => {
      window.removeEventListener(DAILY_CLOSED, again);
      if (timer !== null) clearTimeout(timer);
      document.removeEventListener('visibilitychange', looked);
    };
  }, [signedIn, closesAt, reload]);
  const { text, key } = dailyKeyLabel(today.data?.status, today.status);
  return (
    <span className={key ? 'ac-daily-play' : 'ac-daily-note'} data-look="live">
      {text}
    </span>
  );
}
