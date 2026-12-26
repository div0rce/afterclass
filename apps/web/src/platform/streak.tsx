'use client';

// apps/web — the streak, its freezes and today's dailies (docs/RETENTION.md). Every number here is
// the server's (GET /api/v1/streak): the count, the freezes held, each daily's progress and the
// instant the campus day ends. The card shows them as things, without sentences; the rules are the
// tutorial's, opened from the card (ADR-0015: nothing happens to a streak that was not said first).
import './streak.css';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { useApi } from './api';
import { countdownParts } from './countdown';
import { How } from './howto';
import { Sprite, runs } from './pixels';
import { dueOf, iceLine, iceOf, stopsOf } from './streak-card';
import { FIRE_COLORS, FIRE_H, FIRE_STAGES, FIRE_W, fireStage } from './streak-fire';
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

/**
 * The freezes as part of the count: blocks of ice stacked beside it, together as tall as the flame. The whole stack is one key to the
 * freeze in the shop. A freeze the next play will spend is marked, since it goes without asking.
 */
function Ice({ s }: { readonly s: platform.StreakResponse }): ReactElement {
  const due = dueOf(s);
  return (
    <Link className="sk-ice" href="/shop#freezes" aria-label={iceLine(s)}>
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
  const stops = stopsOf(s.dailies);
  if (stops.length === 0) return null;
  return (
    <ol className="sk-stops">
      {stops.map(({ daily: d, fill }) => (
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
      ))}
    </ol>
  );
}

/** Each stage as one path per color, worked out once: the bar draws it on every page. */
const FIRES = FIRE_STAGES.map(({ rows }) =>
  Object.entries(FIRE_COLORS)
    .map(([ch, color]) => ({ color, d: runs(rows, (c) => c === ch) }))
    .filter(({ d }) => d !== ''),
);

/** The streak's fire: cold logs at 0, and a bigger, hotter flame at each stage the count reaches. */
function Fire({ days, className }: { readonly days: number; readonly className: string }): ReactElement {
  const stage = fireStage(days);
  return (
    <svg className={className} data-stage={stage} viewBox={`0 0 ${FIRE_W} ${FIRE_H}`} shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      {(FIRES[stage] ?? []).map(({ color, d }) => (
        <path key={color} d={d} fill={color} />
      ))}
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
        <span className="sk-flame">
          <Fire days={s.current} className="sk-fire" />
          {s.playedToday ? (
            <span className="sk-today-done" aria-hidden="true">
              <Sprite name="check" size={16} />
            </span>
          ) : null}
        </span>
        {/* The sentence is for a screen reader; the eye gets the number, the check and the ice. */}
        <h2 id="sk-title" className="sk-count" aria-label={`${s.current} day streak. ${s.standing}`}>
          <span className="sk-n">{s.current.toLocaleString('en-US')}</span>
          <span className="sk-unit">{s.current === 1 ? 'day' : 'days'}</span>
        </h2>
        <span className="sk-best">
          <Sprite name="trophy" size={16} />
          <span className="ac-sr">Best streak </span>
          {s.best.toLocaleString('en-US')}
        </span>
        <Ice s={s} />
        {/* How a streak, a freeze and the dailies work: opens once by itself, then from this key. */}
        <How id="streak" data={s} />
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

/** The streak in the top bar: the fire at its stage, with the day count. */
export function StreakFlame(): ReactElement | null {
  const streak = useApi<platform.StreakResponse>('/api/v1/streak');
  const s = streak.data;
  const { reload } = streak;
  // The bar never remounts between rooms, so the flame reloads itself when the campus day ends, and
  // when the tab comes back (a sleeping laptop can miss the timer).
  const endsAt = s?.endsAt;
  useEffect(() => (endsAt ? watchDayEnd(endsAt, reload) : undefined), [endsAt, reload]);
  // Its place in the bar is kept while it loads, so the tickets beside it never slide.
  if (s === undefined)
    return (
      <span className="sk-top" aria-hidden="true">
        <span className="sk-top-fire" />
        <span className="sk-top-n sk-top-n--wait">0</span>
      </span>
    );
  if (!s) return null;
  return (
    <Link className="sk-top" href="/you" aria-label={`${s.current} day streak${s.playedToday ? '' : ', play today to keep it'}`}>
      <Fire days={s.current} className="sk-top-fire" />
      <span className="sk-top-n" aria-hidden="true">
        {s.current.toLocaleString('en-US')}
      </span>
    </Link>
  );
}
