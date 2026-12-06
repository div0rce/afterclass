'use client';

// apps/web — the one ticking part of the Afterclass homepage: a countdown that starts from the
// server-rendered time and re-renders the page when it reaches zero.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { countdownParts } from './countdown';
import { usePlayer } from './player';
import { StreakStrip } from './streak';

/** The streak line, for a signed-in player only; a visitor sees the page as it was. */
export function SignedInStreak() {
  const { player } = usePlayer();
  return player ? <StreakStrip /> : null;
}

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
    <time className="ac-count" dateTime={target} aria-label={`${label} ${t.days} days ${t.hours} hours ${t.minutes} minutes`}>
      {t.days}d {pad(t.hours)}h {pad(t.minutes)}m <span aria-hidden="true">{pad(t.seconds)}s</span>
    </time>
  );
}
