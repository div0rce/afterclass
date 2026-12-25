'use client';

// apps/web — the tour: the first thing a new player sees (docs/FRONTEND.md §9b). It is a reel of feed
// cards, a welcome and then one for each part of Afterclass, so looking through it is already how the
// feed is read: a swipe, or the key, turns to the next card. Each card's scene plays as the card
// arrives, like a short film, at the reader's own pace: nothing moves on by itself. A visitor's reel
// ends on a seat to sign in to; a new account's ends where it picks its name. Seen once: the browser
// remembers, and Skip is on every card. `Finale` is the last screen of first run, in the same hand.
import './feed.css';
import './start.css';
import { useEffect, useRef, type CSSProperties, type ReactElement, type ReactNode, type RefObject } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { useReel } from './feed';
import { JoinScene } from './feed-art';
import { Card } from './feed-card';
import { feel } from './feed-juice';
import { CabinetScene, CrewScene, DormScene, FiveScene, HelloScene, ReelScene, SeatedScene, TagScene } from './first-art';
import type { RoomKey } from './rooms';
import { Tickets } from './ui';

/** One stop of the tour: a place, the word on its poster, its scene and the one line that says what it is. */
interface Stop {
  readonly id: string;
  readonly room: RoomKey;
  readonly word: string;
  readonly line: string;
  readonly scene: ReactNode;
  /** The feed and the arcade are paper rooms; a poster takes a color of its own. A long word is set smaller to stay on one line. */
  readonly light?: CSSProperties;
  /** The key that turns to the next stop, where it is not "Next". */
  readonly on?: string;
}

const STOPS: readonly Stop[] = [
  { id: 'hello', room: 'account', word: 'Hey', line: 'This is where your campus plays.', scene: <HelloScene />, on: 'Show me' },
  { id: 'feed', room: 'feed', word: 'Feed', line: 'Your campus today, one card at a time.', scene: <ReelScene />, light: { '--room': '#a98bff' } as CSSProperties },
  { id: 'daily', room: 'daily', word: 'Daily', line: 'Five questions a day. Rarest answer wins.', scene: <FiveScene /> },
  { id: 'arcade', room: 'games', word: 'Arcade', line: 'A new game opens every week.', scene: <CabinetScene />, light: { '--room': '#2743ff', '--room-ink': '#fff', '--fd-word': 'min(36cqw, 52cqh)' } as CSSProperties },
  { id: 'room', room: 'room', word: 'Room', line: 'A dorm room that is yours to fill.', scene: <DormScene /> },
  { id: 'crews', room: 'guilds', word: 'Crews', line: 'Pick your people. Play as one crew.', scene: <CrewScene /> },
  { id: 'drops', room: 'drop', word: 'Drops', line: 'Find a tag on campus. Tap it. Keep the drop.', scene: <TagScene /> },
];

// The browser's own note that the tour was seen: kept through sign-in and sign-out, and never sent
// anywhere. With storage switched off nothing is kept, and whoever asks decides what that means.
const KEY = 'ac.toured';

/** Has this browser been through the tour? `null` when it cannot say. */
export function toured(): boolean | null {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return null;
  }
}

export function markToured(): void {
  try {
    window.localStorage.setItem(KEY, '1');
  } catch {
    /* nothing to keep it in */
  }
}

/** The address a campaign or app link landed with, kept for the pages the tour leads to. */
function withNext(path: string, next: string | null): string {
  return next ? `${path}?next=${encodeURIComponent(next)}` : path;
}

/**
 * Plays a card's scene when the card arrives: the card the reel rests on is marked `data-on`, and
 * start.css brings its parts in on their beats. A card that leaves is reset, so coming back plays it
 * again. Without this (no script, or a browser too old to watch) every scene is simply drawn whole.
 */
export function useStage(reel: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = reel.current;
    if (!el || typeof IntersectionObserver !== 'function') return undefined;
    const watch = new IntersectionObserver((seen) => seen.forEach((entry) => entry.target.toggleAttribute('data-on', entry.intersectionRatio >= 0.6)), { root: el, threshold: [0, 0.6, 1] });
    el.querySelectorAll('.fd-card').forEach((card) => watch.observe(card));
    el.closest('.st-tour')?.setAttribute('data-live', '');
    return () => watch.disconnect();
  }, [reel]);
}

export interface TourProps {
  /**
   * A visitor's reel ends on the sign-in seat, and once they have seen the tour it opens on it. A new
   * account's reel ends with `last`, which leads to `onDone`.
   */
  readonly visitor: boolean;
  /** Where sign-in should end up, when the link that led here said. */
  readonly next?: string | null;
  /** The key on the last stop, for a new account. */
  readonly last?: string;
  /** The tour is over, finished or skipped. A visitor has no next step here: their reel holds it. */
  readonly onDone?: () => void;
  /** This browser has seen the tour before. */
  readonly seen?: boolean;
}

export function Tour({ visitor, next = null, last = 'Continue', onDone, seen = false }: TourProps): ReactElement {
  const { ref, turn, at } = useReel();
  useStage(ref);
  // Reaching the end is seeing the tour, however it was reached.
  useEffect(() => {
    if (at.last) markToured();
  }, [at.last]);

  function skip(): void {
    markToured();
    if (onDone) {
      onDone();
      return;
    }
    const el = ref.current;
    if (!el) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // To the seat, which is over the tour for a visitor who has seen it and under it for one who has not.
    el.scrollTo({ top: seen ? 0 : el.scrollHeight, behavior: calm ? 'auto' : 'smooth' });
  }

  const stops = STOPS.map((stop, index) => {
    const final = index === STOPS.length - 1;
    // A returning visitor reads the tour under their seat: it has no end to press on from.
    const ends = final && visitor && seen;
    return (
      <Card key={stop.id} room={stop.room} kind="tour" word={stop.word} scene={stop.scene} {...(stop.light ? { style: stop.light } : {})}>
        <ol className="st-pips st-tour-pips" aria-hidden="true">
          {STOPS.map((s, i) => (
            <li key={s.id} className={i < index ? 'is-done' : i === index ? 'is-here' : undefined} />
          ))}
        </ol>
        <h2 className="fd-line">
          <span className="ac-sr">{stop.word}: </span>
          {stop.line}
        </h2>
        {ends ? null : (
          <div className="st-tour-keys">
            {final && !visitor ? (
              <button
                type="button"
                className="fd-key"
                onClick={() => {
                  feel('tap');
                  markToured();
                  onDone?.();
                }}
              >
                {last}
              </button>
            ) : (
              <button
                type="button"
                className="fd-key"
                onClick={() => {
                  feel('tap');
                  turn(1);
                }}
              >
                {stop.on ?? 'Next'}
              </button>
            )}
            {final ? null : (
              <button type="button" className="st-tour-skip" onClick={skip}>
                Skip
              </button>
            )}
          </div>
        )}
      </Card>
    );
  });

  const seat = visitor ? (
    <Card key="join" room="account" kind="join" word="Join" scene={<JoinScene />}>
      <h2 className="fd-line">Your seat is open.</h2>
      <div className="st-tour-keys">
        <Link className="fd-key" href={withNext('/signin', next)}>
          Sign in
        </Link>
        <Link className="st-tour-skip" href="/arcade">
          Look around
        </Link>
      </div>
    </Card>
  ) : null;

  return (
    <div className="fd-room st-tour">
      <div ref={ref} className="fd" role="region" aria-label="How Afterclass works" tabIndex={0}>
        <h1 className="ac-sr">How Afterclass works</h1>
        {visitor && seen ? [seat, ...stops] : [...stops, seat]}
      </div>
      {/* On a wide screen there is no swipe: two keys beside the reel turn it. */}
      <div className="fd-turn">
        <button type="button" onClick={() => turn(-1)} disabled={at.first} aria-label="Previous card">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M5 15l7-7 7 7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" onClick={() => turn(1)} disabled={at.last} aria-label="Next card">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
    </div>
  );
}

/**
 * The end of first run: the player in the seat that was open, and what finishing paid. `granted` is
 * the server's own count of what it just paid (nothing the second time), so no ticket is shown that
 * was not given. One key: on to where first run was headed.
 */
export function Finale({ card, granted, onGo }: { readonly card: platform.PlayerCard; readonly granted: number; readonly onGo: () => void }): ReactElement {
  const { ref } = useReel();
  useStage(ref);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
    feel('mark');
  }, []);
  return (
    <div className="fd-room st-tour">
      <div ref={ref} className="fd" role="region" aria-label="You are in" tabIndex={-1}>
        <Card room="account" kind="seated" word="In" scene={<SeatedScene who={card} paid={granted > 0} />}>
          <h1 ref={heading} className="fd-line st-tour-end" tabIndex={-1}>{`You're in, @${card.handle}.`}</h1>
          {granted > 0 ? (
            <p className="fd-sub st-tour-paid">
              <Tickets amount={granted} sign /> for setting up
            </p>
          ) : null}
          <button type="button" className="fd-key" onClick={onGo}>
            Start playing
          </button>
        </Card>
      </div>
    </div>
  );
}
