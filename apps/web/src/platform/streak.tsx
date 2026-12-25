'use client';

// apps/web — the streak, its freezes and today's dailies (docs/RETENTION.md). Every number here is
// the server's (GET /api/v1/streak): the count, the freezes held, each daily's progress and the
// instant the campus day ends. The card shows them as things, without sentences; the rules are the
// tutorial's, opened from the card (ADR-0015: nothing happens to a streak that was not said first).
import './streak.css';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { api, useApi } from './api';
import { countdownParts } from './countdown';
import { Sprite, runs } from './pixels';
import { Notice, Tickets } from './ui';
import { SurfaceView } from './surface-view';
import { Bones } from './bones';

const pad = (n: number): string => String(n).padStart(2, '0');

/** "4h 05m 09s" to the end of the campus day; reloads the streak once it passes. */
function UntilMidnight({ endsAt, onEnd, seconds = true }: { readonly endsAt: string; readonly onEnd: () => void; readonly seconds?: boolean }): ReactElement {
  const [now, setNow] = useState(() => Date.now());
  const ended = useRef(false);
  // A reload brings the next day's deadline; each deadline gets its own one call to onEnd.
  useEffect(() => {
    ended.current = false;
  }, [endsAt]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const t = countdownParts(endsAt, now);
  useEffect(() => {
    if (t.done && !ended.current) {
      ended.current = true;
      onEnd();
    }
  }, [t.done, onEnd]);
  const hours = t.days * 24 + t.hours;
  return (
    <time className="sk-clock" dateTime={endsAt} aria-label={`${hours} hours ${t.minutes} minutes left today`}>
      {hours}h {pad(t.minutes)}m{seconds ? <span aria-hidden="true"> {pad(t.seconds)}s</span> : null}
    </time>
  );
}

/** One line on where the streak stands, said plainly. */
function standing(s: platform.StreakResponse): string {
  if (s.playedToday) return `Today counts. Come back tomorrow to make it ${s.current + 1}.`;
  if (s.freezesNeeded > 0) {
    return `You missed ${s.freezesNeeded === 1 ? 'a day' : `${s.freezesNeeded} days`}. Play today and ${s.freezesNeeded === 1 ? 'a freeze covers it' : `${s.freezesNeeded} freezes cover them`}.`;
  }
  if (s.current > 0) return `Play any game before campus midnight to make it ${s.current + 1}.`;
  return s.best > 0 ? `Your streak ended. Play today to start a new one.` : 'Play any game today to start a streak.';
}

/** Where a freeze stands: held, held and about to be spent on a missed day, or an empty place. */
type Ice = 'held' | 'due' | 'empty';
const iceOf = (i: number, held: number, due: number): Ice => (i >= held ? 'empty' : i < due ? 'due' : 'held');

function Freezes({ held, max, due = 0 }: { readonly held: number; readonly max: number; readonly due?: number }): ReactElement {
  return (
    <span className="sk-freezes" aria-label={`${held} of ${max} freezes held`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className="sk-pip" data-ice={iceOf(i, held, due)} aria-hidden="true">
          <Sprite name="snow" size={16} />
        </span>
      ))}
    </span>
  );
}

/**
 * The freezes as part of the count: blocks of ice stacked beside it, together as tall as the flame. The whole stack is one key to the shop's
 * freeze counter. A freeze the next play will spend is marked, since it goes without asking.
 */
function Ice({ s }: { readonly s: platform.StreakResponse }): ReactElement {
  const due = s.playedToday ? 0 : s.freezesNeeded;
  const said = `${s.freezes} of ${s.maxFreezes} freezes held${due > 0 ? `, ${due} used on your next play` : ''}. ${s.freezes < s.maxFreezes ? 'Get a freeze' : 'Open the shop'}`;
  return (
    <Link className="sk-ice" href="/shop#freezes" aria-label={said}>
      {Array.from({ length: s.maxFreezes }, (_, i) => (
        <span key={i} className="sk-block" data-ice={iceOf(i, s.freezes, due)} aria-hidden="true">
          <Sprite name="snow" size={20} />
        </span>
      ))}
    </Link>
  );
}

/**
 * Today's dailies as one bar cut where each one pays: the same score fills them left to right, and the
 * prize stands under its cut.
 */
function Dailies({ s }: { readonly s: platform.StreakResponse }): ReactElement | null {
  const stops = [...s.dailies].sort((a, b) => a.goal - b.goal);
  if (stops.length === 0) return null;
  const score = Math.max(...stops.map((d) => d.progress));
  return (
    <ol className="sk-stops">
      {stops.map((d, i) => {
        const from = stops[i - 1]?.goal ?? 0;
        const span = Math.max(1, d.goal - from);
        const fill = Math.min(1, Math.max(0, (score - from) / span));
        return (
          <li key={d.id} className="sk-stop" data-done={d.done ? 'true' : 'false'}>
            <span className="sk-bar" role="progressbar" aria-valuemin={0} aria-valuemax={d.goal} aria-valuenow={d.progress} aria-label={`${d.label}: ${d.progress} of ${d.goal}`}>
              <span style={{ width: `${100 * fill}%` }} />
            </span>
            <span className="sk-prize">
              <span className="sk-goal" aria-hidden="true">
                {Math.min(d.progress, d.goal).toLocaleString('en-US')}/{d.goal.toLocaleString('en-US')}
              </span>
              {d.done ? <Sprite name="check" size={16} /> : null}
              <Tickets amount={d.tickets} sign />
              {d.done ? <span className="ac-sr"> paid</span> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The flame the count stands beside: full once there is a streak, an outline until then. */
function BigFlame({ on }: { readonly on: boolean }): ReactElement {
  return (
    <svg className="sk-fire" viewBox="0 0 11 13" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <path d={runs(on ? FLAME : FLAME_EDGE, (ch) => ch === '#')} fill="currentColor" />
    </svg>
  );
}

/**
 * The whole card, for the You page: the count with its freezes, and today's dailies with their
 * deadline. It is numbers and things, no sentences: how a streak and a freeze work is taught once, in
 * the tutorial, and stays one tap away on its "?" key (docs/RETENTION.md §3).
 */
export function StreakCard(): ReactElement | null {
  const streak = useApi<platform.StreakResponse>('/api/v1/streak');
  const s = streak.data;
  // Its place is kept while it loads, so the keys under it never move.
  if (s === undefined) return <Bones of={['card 176']} part />;
  if (!s) return null;
  return (
    <section className="ac-card sk-card" data-today={s.playedToday ? 'done' : 'open'} aria-labelledby="sk-title">
      <SurfaceView id="card.streak" />
      <div className="sk-head">
        <span className={s.current > 0 ? 'sk-flame sk-flame--lit' : 'sk-flame'}>
          <BigFlame on={s.current > 0} />
          {s.playedToday ? (
            <span className="sk-today-done" aria-hidden="true">
              <Sprite name="check" size={16} />
            </span>
          ) : null}
        </span>
        {/* The sentence is for a screen reader; the eye gets the number, the check and the ice. */}
        <h2 id="sk-title" className="sk-count" aria-label={`${s.current} day streak. ${standing(s)}`}>
          <span className="sk-n">{s.current.toLocaleString('en-US')}</span>
          <span className="sk-unit">{s.current === 1 ? 'day' : 'days'}</span>
        </h2>
        <span className="sk-best">
          <Sprite name="trophy" size={16} />
          <span className="ac-sr">Best streak </span>
          {s.best.toLocaleString('en-US')}
        </span>
        <Ice s={s} />
        {/* How id="streak" goes here: the "?" key that opens the streak tutorial (howto.tsx). */}
      </div>
      {s.comebackDue ? (
        <Notice tone="good">
          Welcome back. Your first play today pays <Tickets amount={s.comebackTickets} />.
        </Notice>
      ) : null}
      <div className="sk-today">
        <Dailies s={s} />
        <span className="sk-left">
          <Sprite name="clock" size={16} />
          <span className="ac-sr">Today ends in </span>
          <UntilMidnight endsAt={s.endsAt} onEnd={streak.reload} seconds={false} />
        </span>
      </div>
    </section>
  );
}

// The bar's flame: 11x13 cells, so the count fits inside its body.
const FLAME = [
  '.....#.....',
  '.....##....',
  '....###....',
  '....####.#.',
  '...#####.##',
  '..#########',
  '.##########',
  '###########',
  '###########',
  '###########',
  '###########',
  '.#########.',
  '..#######..',
];
const lit = (x: number, y: number): boolean => FLAME[y]?.[x] === '#';
/** The flame's edge: its cells with a side open to the outside. */
const FLAME_EDGE = FLAME.map((row, y) =>
  [...row].map((ch, x) => (ch === '#' && !(lit(x - 1, y) && lit(x + 1, y) && lit(x, y - 1) && lit(x, y + 1)) ? '#' : '.')).join(''),
);

/** Calls reload once the campus day has ended: on a timer, and when a tab hidden past it comes back. */
export function watchDayEnd(endsAt: string, reload: () => void, doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> = document): () => void {
  const end = Date.parse(endsAt);
  const id = setTimeout(reload, Math.max(0, end - Date.now()) + 1000);
  const back = (): void => {
    if (doc.visibilityState === 'visible' && Date.now() >= end) reload();
  };
  doc.addEventListener('visibilitychange', back);
  return () => {
    clearTimeout(id);
    doc.removeEventListener('visibilitychange', back);
  };
}

/** The streak in the top bar: a flame with the day count inside, filled once there is a streak. */
export function StreakFlame(): ReactElement | null {
  const streak = useApi<platform.StreakResponse>('/api/v1/streak');
  const s = streak.data;
  const { reload } = streak;
  // The bar never remounts between rooms, so the flame reloads itself when the campus day ends, and
  // when the tab comes back (a sleeping laptop can miss the timer).
  const endsAt = s?.endsAt;
  useEffect(() => (endsAt ? watchDayEnd(endsAt, reload) : undefined), [endsAt, reload]);
  // Its place in the bar is kept while it loads, so the tickets beside it never slide.
  if (s === undefined) return <span className="sk-top" aria-hidden="true" />;
  if (!s) return null;
  const on = s.current > 0;
  return (
    <Link className={on ? 'sk-top sk-top--lit' : 'sk-top'} href="/you" aria-label={`${s.current} day streak${s.playedToday ? '' : ', play today to keep it'}`}>
      <svg width="28" height="33" viewBox="0 0 11 13" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
        <path d={runs(on ? FLAME : FLAME_EDGE, (ch) => ch === '#')} fill="currentColor" />
      </svg>
      <span className="sk-top-n" aria-hidden="true">
        {s.current}
      </span>
    </Link>
  );
}

/** The shop's freeze counter: price, what is held, and a two-step buy with one key per purchase. */
export function FreezeOffer({ onBought }: { readonly onBought: () => void }): ReactElement | null {
  const streak = useApi<platform.StreakResponse>('/api/v1/streak');
  const key = useRef('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'good' | 'bad'; text: string } | null>(null);
  const s = streak.data;
  if (!s) return null;
  const full = s.freezes >= s.maxFreezes;

  async function buy(): Promise<void> {
    setBusy(true);
    const res = await api<platform.BuyFreezeResponse>('POST', '/api/v1/streak/freezes', { expectedPrice: s?.freezePrice }, { 'Idempotency-Key': key.current });
    setBusy(false);
    setMessage(res.ok && res.data ? { tone: 'good', text: `Bought. You hold ${res.data.freezes} of ${s?.maxFreezes ?? 2}, and have ${res.data.balance.toLocaleString('en-US')} tickets left.` } : { tone: 'bad', text: res.message });
    // No answer, or a server error, may still have charged: keep the same key so Confirm retries
    // (and replays) this purchase rather than starting a second one.
    if (res.ok || (res.status >= 400 && res.status < 500)) setConfirming(false);
    streak.reload();
    onBought();
  }

  return (
    <div id="freezes" className="ac-card sk-offer">
      <span className="sk-offer-art" aria-hidden="true">
        <Sprite name="snow" size={44} />
      </span>
      <div className="sk-offer-text">
        <h3>Streak freeze</h3>
        <p className="ac-dim ac-small">
          Covers one missed day, used automatically on your next play. Hold up to {s.maxFreezes}. A long streak earns them too. Tickets only, never money.
        </p>
        <Freezes held={s.freezes} max={s.maxFreezes} />
      </div>
      <div className="sk-offer-buy">
        {full ? (
          <span className="ac-dim ac-small">You hold {s.maxFreezes}, the most.</span>
        ) : confirming ? (
          <>
            <button type="button" className="ac-btn ac-btn--small" onClick={() => void buy()} disabled={busy}>
              {busy ? 'Buying…' : `Confirm, spend ${s.freezePrice.toLocaleString('en-US')}`}
            </button>
            <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" onClick={() => setConfirming(false)} disabled={busy}>
              Back
            </button>
          </>
        ) : (
          <button
            type="button"
            className="ac-btn ac-btn--small"
            onClick={() => {
              key.current = crypto.randomUUID();
              setMessage(null);
              setConfirming(true);
            }}
          >
            Buy for <Tickets amount={s.freezePrice} />
          </button>
        )}
      </div>
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
    </div>
  );
}
