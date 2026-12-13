'use client';

// apps/web — the streak, its freezes and today's dailies (docs/RETENTION.md). Every number here is
// the server's (GET /api/v1/streak): the count, the freezes held, each daily's progress and the
// instant the campus day ends. The rules are printed beside them, so nothing happens to a streak
// that this card did not say would happen (ADR-0015).
import './streak.css';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { api, useApi } from './api';
import { countdownParts } from './countdown';
import { Sprite, runs } from './pixels';
import { Notice, Tickets } from './ui';
import { SurfaceView } from './surface-view';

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
    <time className="st-clock" dateTime={endsAt} aria-label={`${hours} hours ${t.minutes} minutes left today`}>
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

function Freezes({ held, max }: { readonly held: number; readonly max: number }): ReactElement {
  return (
    <span className="st-freezes" aria-label={`${held} of ${max} freezes held`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={i < held ? 'st-pip st-pip--on' : 'st-pip'} aria-hidden="true">
          <Sprite name="snow" size={16} />
        </span>
      ))}
    </span>
  );
}

function Dailies({ s }: { readonly s: platform.StreakResponse }): ReactElement {
  return (
    <ul className="st-dailies">
      {s.dailies.map((d) => (
        <li key={d.id} className={d.done ? 'st-daily st-daily--done' : 'st-daily'}>
          <span className="st-daily-check" aria-hidden="true">
            {d.done ? <Sprite name="check" size={16} /> : null}
          </span>
          <span className="st-daily-text">
            <span>{d.label}</span>
            <span className="st-bar" role="progressbar" aria-valuemin={0} aria-valuemax={d.goal} aria-valuenow={d.progress} aria-label={`${d.progress} of ${d.goal}`}>
              <span style={{ width: `${(100 * d.progress) / d.goal}%` }} />
            </span>
            <span className="ac-dim ac-small">
              {d.done ? 'Paid' : `${d.progress} of ${d.goal}`}
            </span>
          </span>
          <Tickets amount={d.tickets} sign />
        </li>
      ))}
    </ul>
  );
}

/** The whole card, for the You page: count, freezes, today's dailies with their deadline, and the rules. */
export function StreakCard(): ReactElement | null {
  const streak = useApi<platform.StreakResponse>('/api/v1/streak');
  const s = streak.data;
  if (!s) return null;
  return (
    <section className="ac-card st-card" aria-labelledby="st-title">
      <SurfaceView id="card.streak" />
      <div className="st-head">
        <span className={s.current > 0 ? 'st-flame st-flame--lit' : 'st-flame'} aria-hidden="true">
          <Sprite name="flame" size={40} />
        </span>
        <div>
          <h2 id="st-title" className="st-count">
            {s.current} {s.current === 1 ? 'day' : 'days'}
          </h2>
          <p className="ac-dim ac-small">Streak · best {s.best}</p>
        </div>
        <div className="st-held">
          <Freezes held={s.freezes} max={s.maxFreezes} />
          <Link className="ac-dim ac-small" href="/shop#freezes">
            {s.freezes < s.maxFreezes ? 'Get a freeze' : 'Freezes full'}
          </Link>
        </div>
      </div>
      <p className="st-standing">{standing(s)}</p>
      {/* The freeze rule stands beside the freezes, never folded away: they are spent without asking. */}
      <p className="ac-dim ac-small">{s.freezeRule}</p>
      {s.comebackDue ? (
        <Notice tone="good">
          Welcome back. Your first play today pays <Tickets amount={s.comebackTickets} />.
        </Notice>
      ) : null}
      <div className="st-today">
        <h3>Today&apos;s dailies</h3>
        <span className="ac-dim ac-small">
          Ends in <UntilMidnight endsAt={s.endsAt} onEnd={streak.reload} />
        </span>
      </div>
      <Dailies s={s} />
      <details className="st-rules">
        <summary>All the rules</summary>
        <ul>
          {s.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </details>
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
  if (!s) return null;
  const on = s.current > 0;
  return (
    <Link className={on ? 'st-top st-top--lit' : 'st-top'} href="/you" aria-label={`${s.current} day streak${s.playedToday ? '' : ', play today to keep it'}`}>
      <svg width="28" height="33" viewBox="0 0 11 13" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
        <path d={runs(on ? FLAME : FLAME_EDGE, (ch) => ch === '#')} fill="currentColor" />
      </svg>
      <span className="st-top-n" aria-hidden="true">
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
    <div id="freezes" className="ac-card st-offer">
      <span className="st-offer-art" aria-hidden="true">
        <Sprite name="snow" size={44} />
      </span>
      <div className="st-offer-text">
        <h3>Streak freeze</h3>
        <p className="ac-dim ac-small">
          Covers one missed day, used automatically on your next play. Hold up to {s.maxFreezes}. A long streak earns them too. Tickets only, never money.
        </p>
        <Freezes held={s.freezes} max={s.maxFreezes} />
      </div>
      <div className="st-offer-buy">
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
