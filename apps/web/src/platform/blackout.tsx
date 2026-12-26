'use client';

// apps/web — Blackout's room (docs/BLACKOUT.md): the launch week's event. One hall fills the screen,
// dark but for the windows people lit tonight; swipe, or press a campus on the counter, for the next.
// Every number is the server's count, and the window marked as the reader's is the one the server says
// they lit. Picking a side is sent once and the server decides whether it stood.
import './blackout.css';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { blackout as rules } from '@quad/core';
import { api } from './api';
import { usePlayer } from './player';
import { HallPicture, drawnHall } from './blackout-hall';
import { campusOf, timeLeft } from './bracket';
import { Sprite } from './pixels';
import { Gate, Notice, SignInLink, roomStyle } from './ui';

type View = rules.BlackoutView;

/** The sides' colors, in the order a campus lists them. */
export const SIDE_COLORS = ['#ff7a1a', '#51e9f4', '#ff4d8f', '#7cf29a'] as const;
export const sideColor = (index: number): string => SIDE_COLORS[index % SIDE_COLORS.length]!;

/** How often an open page asks for tonight's count. */
const POLL_MS = 60_000;
/** A browser timer holds about 24 days; a longer wait is left to the next visit. */
const TIMER_MAX_MS = 2_000_000_000;

/** When an open page should ask again, in milliseconds from `now`; null for never. Once it is over the server gives a time only
 *  until the result is kept for good, so a page left open still learns of a play written late. */
export function refreshIn(view: Pick<View, 'state' | 'at'> | null, now: number): number | null {
  if (!view?.at) return null;
  const until = Date.parse(view.at) - now;
  if (Number.isNaN(until) || until > TIMER_MAX_MS) return null;
  // A second past midnight, so the server's clock has passed it too.
  const next = until > 0 ? until + 1000 : POLL_MS;
  return view.state === 'on' ? Math.min(next, POLL_MS) : next;
}

/** The hall to show for a side: the one the reader's window is in, else the one still filling. */
export function hallShown(view: View, side: rules.Side): { readonly hall: rules.Hall; readonly yours: number | null } | null {
  const spot = view.mine?.zone === side.zone ? view.mine.spot : null;
  const hall = side.halls[spot?.hall ?? side.halls.length - 1];
  return hall ? { hall, yours: spot ? spot.window : null } : null;
}

const n = (value: number): string => value.toLocaleString('en-US');
const dayName = (at: string): string => new Date(at).toLocaleDateString('en-US', { weekday: 'long' });
const list = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)!}`);

/** A slash is a place a name may break (Cook/Douglass), so a long one never runs out of its key. */
const breakable = (name: string): string => name.replaceAll('/', '/\u200b');

/** What the one key does, if there is one. */
export type Key = 'signin' | 'pick' | 'play' | 'share' | null;

/** The one line under the hall, and the one key. */
export function standing(view: View, signedIn: boolean): { readonly line: string; readonly key: Key } {
  const name = (zone: string): string => view.sides.find((s) => s.zone === zone)?.name ?? '';
  if (view.state === 'over') return view.winners.length > 0 ? { line: `${list(view.winners.map(name))} won.`, key: 'share' } : { line: 'Nobody came on the last night.', key: null };
  if (!signedIn || !view.mine) return { line: view.state === 'soon' ? `Lights out ${view.at ? dayName(view.at) : 'soon'}.` : 'Light a window.', key: 'signin' };
  if (!view.mine.picked) return { line: 'Pick a campus. No switching.', key: 'pick' };
  if (view.state === 'soon') return { line: `You light ${name(view.mine.zone)} on ${view.at ? dayName(view.at) : 'the first night'}.`, key: 'share' };
  if (!view.mine.lit) return { line: 'Play anything to light a window.', key: 'play' };
  return { line: view.mine.spot ? 'That one’s you.' : 'Full house. You count too.', key: 'share' };
}

export const shareUrl = (origin: string, campus: string): string => `${origin}/blackout?campus=${encodeURIComponent(campus)}&utm_source=blackout&utm_medium=share`;

/** The words that go out with a shared link: the campus the reader is for, or the winners. */
export function shareText(view: View): string {
  if (view.state === 'over') return `${standing(view, false).line.replace(' won.', ' won Blackout.')}`;
  const mine = view.sides.find((s) => s.zone === view.mine?.zone);
  return mine ? `Light up ${mine.name}.` : 'Light a window.';
}

/** What the server last said, and to whom. */
export interface Answer {
  readonly reader: string;
  readonly view: View | null;
  readonly error: string;
}

/**
 * The answer on screen after a new one. A background reload that fails keeps what this reader already sees.
 * So does one that has not heard of their pick: a pick is for good, so that answer was asked for before it.
 */
export function settleAnswer(had: Answer | null, next: Answer): Answer {
  if (!had?.view || had.reader !== next.reader) return next;
  const before = had.view.mine?.picked === true && next.view?.mine?.picked === false && next.view.state === had.view.state;
  return next.error || before ? had : next;
}

/** The answer this reader may see: one player's window is never left up for the next while theirs is on its way. */
export const answerFor = (got: Answer | null, reader: string): Answer | null => (got?.reader === reader ? got : null);

export function BlackoutRoom(): ReactElement {
  const { player } = usePlayer();
  const linked = campusOf(useSearchParams().toString());
  // A visitor looks at the campus the link names; an account sees its own.
  const campus = player ? null : linked;
  const [got, setGot] = useState<Answer | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [asOf, setAsOf] = useState(0);
  const [turn, setTurn] = useState(0);
  /** The side on screen. Null until the reader moves: then it is theirs, the winner's, or the first. */
  const [at, setAt] = useState<number | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const reader = `${player ? `${player.card.handle}|${player.joinedAt}` : ''}|${campus ?? ''}`;
  const answer = answerFor(got, reader);
  const view = answer?.view ?? null;

  useEffect(() => {
    if (player === undefined || (!player && !campus)) return undefined;
    let active = true;
    void api<View>('GET', `/api/v1/blackout${campus ? `?campus=${encodeURIComponent(campus)}` : ''}`).then((res) => {
      if (!active) return;
      setAsOf(Date.now());
      const next: Answer = { reader, view: res.ok ? res.data : null, error: res.ok || res.status === 404 ? '' : res.message };
      setGot((had) => settleAnswer(had, next));
    });
    return () => {
      active = false;
    };
  }, [player, campus, turn, reader]);

  useEffect(() => {
    const wait = refreshIn(view, Date.now());
    if (wait === null) return undefined;
    const timer = setTimeout(() => setTurn((t) => t + 1), wait);
    return () => clearTimeout(timer);
  }, [view, asOf]);

  const first = view ? Math.max(0, view.sides.findIndex((s) => s.zone === (view.state === 'over' ? view.winners[0] : view.mine?.zone))) : 0;
  const index = at ?? first;
  const go = useCallback((to: number, smooth: boolean): void => {
    const el = strip.current;
    el?.scrollTo({ left: to * el.clientWidth, behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
  }, []);
  // The strip opens on the reader's side, and keeps its place when the screen turns.
  const place = useRef(index);
  useEffect(() => {
    place.current = index;
  }, [index]);
  // The page may learn who won while it is open: go to that hall, unless the reader chose where to look.
  useEffect(() => {
    if (at === null) go(first, false);
  }, [at, first, go]);
  const there = view !== null;
  useEffect(() => {
    const el = strip.current;
    if (!there || !el) return undefined;
    const watch = new ResizeObserver(() => go(place.current, false));
    watch.observe(el);
    return () => watch.disconnect();
  }, [there, go]);

  const side = view?.sides[index];
  const now = view ? standing(view, Boolean(player)) : null;
  const left = view?.state === 'on' && view.at ? timeLeft(view.at, asOf) : '';
  const most = view ? Math.max(1, ...view.sides.map((s) => s.players)) : 1;

  const pick = async (zone: string): Promise<void> => {
    setBusy(true);
    setNote('');
    const res = await api<View>('POST', '/api/v1/blackout/side', { zone });
    setBusy(false);
    if (res.ok && res.data) {
      setGot({ reader, view: res.data, error: '' });
      setAsOf(Date.now());
      return;
    }
    setNote(res.message);
    // Picked in another tab, or the last night just ended: show what the server has.
    setTurn((t) => t + 1);
  };

  const share = async (): Promise<void> => {
    if (!view) return;
    const text = shareText(view);
    const url = shareUrl(window.location.origin, player?.university.slug ?? campus ?? '');
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ text, url });
        return;
      } catch (err) {
        // The player closed the sheet: not an error, and not a share.
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${url}`);
      setNote('Copied. Paste it anywhere.');
    } catch {
      setNote("Couldn't copy that.");
    }
  };

  const signedOutNoCampus = player === null && !campus;
  return (
    <div className="ac-room bo" style={roomStyle('blackout')}>
      <title>Blackout · Afterclass</title>
      <Gate loading={player === undefined || (!signedOutNoCampus && !answer)} error={answer?.error ?? ''} signedOut={signedOutNoCampus}>
        <section className="bo-stage" data-state={view?.state ?? 'none'}>
          <header className="bo-top">
            <h1 className="bo-name">Blackout</h1>
            {view && view.state !== 'soon' ? (
              <p className="bo-meta">
                {view.state === 'over' ? 'Final night' : `Night ${view.night} of ${view.nights}`}
                {left ? <span data-look="live"> · {left} left</span> : null}
              </p>
            ) : null}
          </header>
          {view ? (
            <div
              ref={strip}
              className="bo-strip"
              data-layout="free"
              tabIndex={0}
              role="group"
              aria-label="Halls"
              onScroll={(e) => {
                const el = e.currentTarget;
                const to = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
                // The first scroll event is the strip being put in place.
                if (to !== index && Math.abs(el.scrollLeft - to * el.clientWidth) < 2) setAt(to);
              }}
            >
              {view.sides.map((s, i) => {
                const it = hallShown(view, s);
                return it ? (
                  <div key={s.zone} className="bo-slide" style={{ '--side': sideColor(i) } as CSSProperties} aria-hidden={i === index ? undefined : true}>
                    <HallPicture art={it.hall.art} day={view.day} lit={it.hall.lit} yours={it.yours} />
                  </div>
                ) : null;
              })}
            </div>
          ) : (
            <div className="bo-strip" aria-hidden="true">
              <div className="bo-slide">
                <HallPicture art="cac" day="" lit={0} />
              </div>
            </div>
          )}
          <div className="bo-front">
            {view && side ? (
              <>
                <ul className="bo-sides">
                  {view.sides.map((s, i) => (
                    <li key={s.zone}>
                      <button
                        type="button"
                        className="bo-side"
                        aria-pressed={i === index}
                        aria-label={`${s.name}, ${n(s.players)} ${s.players === 1 ? 'player' : 'players'}`}
                        data-won={view.winners.includes(s.zone) ? '' : undefined}
                        style={{ '--side': sideColor(i), '--full': s.players / most } as CSSProperties}
                        onClick={() => {
                          setAt(i);
                          go(i, true);
                        }}
                      >
                        <span className="bo-count">{n(s.players)}</span>
                        <span className="bo-side-name">{breakable(s.name)}</span>
                        {view.winners.includes(s.zone) ? <Sprite name="crown" size={20} className="bo-crown" /> : null}
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="bo-say">
                  <p className="bo-line">{now?.line}</p>
                  <p className="bo-small">{hallLine(view, side)}</p>
                </div>
                {now?.key === 'signin' ? <SignInLink className="bo-key" /> : null}
                {now?.key === 'pick' ? (
                  <button type="button" className="bo-key" disabled={busy} onClick={() => void pick(side.zone)}>
                    Light {side.name}
                  </button>
                ) : null}
                {now?.key === 'play' ? (
                  <Link className="bo-key" href="/feed">
                    Play
                  </Link>
                ) : null}
                {now?.key === 'share' ? (
                  <button type="button" className="bo-key" onClick={() => void share()}>
                    Share
                  </button>
                ) : null}
              </>
            ) : (
              <p className="bo-line">Not on here yet.</p>
            )}
            {note ? <Notice tone="info">{note}</Notice> : null}
          </div>
        </section>
      </Gate>
    </div>
  );
}

/** "McCormick Suites, 12 of 105 windows": the hall on screen, by the counts it was drawn from. */
export function hallLine(view: View, side: rules.Side): string {
  const it = hallShown(view, side);
  const name = it ? drawnHall(it.hall.art)?.name : undefined;
  return it && name ? `${name}: ${n(it.hall.lit)} of ${n(it.hall.windows)} windows` : '';
}
