'use client';

// apps/web — the two moving parts of the landing page: a ticking countdown and the live Quad canvas.
// Both start from server-rendered values (no hydration mismatch) and only then update in the browser.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { colorHexForValue } from '@quad/config';
import { countdownParts } from './countdown';
import type { QuadLive } from './quad-live';

const pad = (n: number) => String(n).padStart(2, '0');

export function Countdown({ target, serverNow, label }: { readonly target: string; readonly serverNow: number; readonly label: string }) {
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
  const t = countdownParts(target, now);
  return (
    <time className="ac-countdown" dateTime={target} aria-label={`${label}: ${t.days} days ${t.hours} hours ${t.minutes} minutes`}>
      <span>{t.days}<small>d</small></span>
      <span>{pad(t.hours)}<small>h</small></span>
      <span>{pad(t.minutes)}<small>m</small></span>
      <span aria-hidden="true">{pad(t.seconds)}<small>s</small></span>
    </time>
  );
}

const EMPTY = '#16151c';

/** Share of the canvas painted, without rounding a real but tiny share down to "0%". */
export function formatCoverage(pct: number): string {
  if (pct === 0) return '0%';
  if (pct < 0.1) return '<0.1%';
  return pct < 10 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
}
const REFRESH_MS = 30_000;

/**
 * Paints the real Quad snapshot; refreshes it (and the stats) from /live/quad every 30 seconds.
 * With no initial data it shows `fallback` and keeps retrying, so a brief API outage at render recovers.
 */
export function LiveQuad({ initial, fallback }: { readonly initial: QuadLive | null; readonly fallback: ReactNode }) {
  const [live, setLive] = useState(initial);
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.hidden) return;
      void fetch('/live/quad', { cache: 'no-store' })
        .then((r) => (r.ok ? (r.json() as Promise<QuadLive>) : null))
        .then((next) => next && setLive(next))
        .catch(() => undefined);
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!live || !canvas || !ctx) return;
    canvas.width = live.width;
    canvas.height = live.height;
    ctx.fillStyle = EMPTY;
    ctx.fillRect(0, 0, live.width, live.height);
    for (const cell of live.cells) {
      ctx.fillStyle = colorHexForValue(live.palette, cell.color, EMPTY);
      ctx.fillRect(cell.x, cell.y, 1, 1);
    }
  }, [live]);

  if (!live) return fallback;
  const coverage = live.width * live.height > 0 ? (live.painted / (live.width * live.height)) * 100 : 0;
  return (
    <>
      <div className="ac-screen">
        <canvas ref={ref} className="ac-screen-canvas" role="img" aria-label={`Live Quad canvas, ${live.painted} of ${live.width * live.height} pixels painted`} />
        {live.painted === 0 ? (
          <p className="ac-screen-empty">
            Blank canvas.
            <strong>Place the first pixel.</strong>
          </p>
        ) : null}
        <span className="ac-screen-glare" aria-hidden="true" />
      </div>
      <dl className="ac-stats">
        <div>
          <dt>Pixels painted</dt>
          <dd>{live.painted.toLocaleString('en-US')}</dd>
        </div>
        <div>
          <dt>Canvas painted</dt>
          <dd>{formatCoverage(coverage)}</dd>
        </div>
        <div>
          <dt>Canvas</dt>
          <dd>{live.width}×{live.height}</dd>
        </div>
      </dl>
    </>
  );
}
