'use client';

// apps/web — a how-to (docs/FRONTEND.md §9b-2): what a part of Afterclass is, told in a few pictures at
// the moment a player first meets it, in place of a paragraph on the page. It is a small reel of feed
// cards in the tour's hand, so it reads the way the tour did: a swipe or the key turns to the next
// card, and it can be left at any card. A how-to opens by itself once, when its subject first
// matters to the player, and again whenever its "?" key is pressed: nothing it says is out of reach.
//
// Every number on a card is the server's (the how-to's own GET), never one typed here. A how-to that
// cannot load its numbers shows only its key, and the key waits.
import './feed.css';
import './start.css';
import './howto.css';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import type { platform } from '@quad/core';
import { useApi } from './api';
import { useReel } from './feed';
import { Card } from './feed-card';
import { feel } from './feed-juice';
import { BackScene, DailiesScene, FreezeScene, HeldScene, StreakScene } from './howto-art';
import { useStage } from './tour';

/** One card of a how-to: the word on its poster, one line, and at most one line of small print. */
export interface HowCard {
  readonly id: string;
  readonly word: string;
  readonly line: string;
  readonly sub?: string;
  readonly scene: ReactNode;
  readonly light: CSSProperties;
}

interface Topic<T> {
  /** What the "?" key is called, and the how-to itself. */
  readonly title: string;
  /** Raised when the how-to says something new: every player is then shown it once more. */
  readonly version: number;
  /** Where its numbers come from. */
  readonly path: string;
  /** Has its subject started to matter to this player? Until then it waits behind its key. */
  readonly due: (data: T) => boolean;
  readonly cards: (data: T) => readonly HowCard[];
}

const count = (n: number): string => n.toLocaleString('en-US');
const days = (n: number): string => (n === 1 ? 'a day' : `${count(n)} days`);
const every = (n: number): string => (n === 1 ? 'every day' : `every ${count(n)} days`);
const room = (color: string, ink = '#0b0d1c'): CSSProperties => ({ '--room': color, '--room-ink': ink }) as CSSProperties;

/** The streak, its freezes and the dailies (docs/RETENTION.md): the five rules, one card each. */
export function streakCards(s: platform.StreakResponse): readonly HowCard[] {
  return [
    { id: 'streak', word: 'Streak', line: 'One play a day keeps it lit.', sub: 'Any game, before campus midnight.', scene: <StreakScene />, light: room('#ffb38f') },
    {
      id: 'freeze',
      word: 'Freeze',
      line: 'Miss a day and a freeze covers it, by itself.',
      sub: 'Miss more than you hold and it starts over.',
      scene: <FreezeScene />,
      light: room('#51e9f4'),
    },
    {
      id: 'held',
      word: `×${count(s.maxFreezes)}`,
      line: `Hold up to ${count(s.maxFreezes)}. Earn one ${every(s.freezeEvery)} of streak.`,
      sub: `Or ${count(s.freezePrice)} tickets in the shop. Never money.`,
      scene: <HeldScene max={s.maxFreezes} />,
      light: room('#a98bff'),
    },
    {
      id: 'dailies',
      word: 'Dailies',
      line: 'Small goals, new at campus midnight.',
      sub: 'Each pays once, by itself.',
      scene: <DailiesScene count={s.dailies.length} />,
      light: room('#7cf29a'),
    },
    {
      id: 'back',
      word: 'Back',
      line: `Away ${days(s.comebackAfterDays)} or more? First play back pays ${count(s.comebackTickets)}.`,
      sub: `Once per time away, at most ${every(s.comebackCooldownDays)}.`,
      scene: <BackScene tickets={s.comebackTickets} />,
      light: room('#ffd635'),
    },
  ];
}

const TOPICS = {
  // A streak that has not started explains itself ("play today to start one"); the how-to is for the
  // player who now has something to keep, or something a freeze could be spent on.
  streak: { title: 'How streaks work', version: 1, path: '/api/v1/streak', due: (s) => s.current > 0 || s.freezes > 0, cards: streakCards } satisfies Topic<platform.StreakResponse>,
} as const;

export type HowId = keyof typeof TOPICS;

/** Nothing tells a page that its own storage changed; it is read again each time the page draws. */
const never = (): (() => void) => () => undefined;

const key = (id: HowId): string => `ac.how.${id}.${TOPICS[id].version}`;

/** Has this browser shown this how-to? `null` when it cannot say, and then nothing opens by itself. */
export function howSeen(id: HowId): boolean | null {
  try {
    return window.localStorage.getItem(key(id)) === '1';
  } catch {
    return null;
  }
}

export function markHowSeen(id: HowId): void {
  try {
    window.localStorage.setItem(key(id), '1');
  } catch {
    /* nothing to keep it in: the key still opens it */
  }
}

/** Should it open unasked? Only once its subject matters, and only where "seen" can be remembered. */
export function opensUnasked<T>(topic: Pick<Topic<T>, 'due'>, data: T | null | undefined, seen: boolean | null): boolean {
  return data !== null && data !== undefined && seen === false && topic.due(data);
}

/** The sheet itself: the how-to's cards on a reel, over the whole screen. Closing it by any way (its last key, the cross, Escape) calls `onClose`. */
export function HowSheet({ title, cards, onClose }: { readonly title: string; readonly cards: readonly HowCard[]; readonly onClose: () => void }): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const { ref, turn, at } = useReel();
  useStage(ref);
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);
  const close = (): void => dialog.current?.close();
  return (
    <dialog ref={dialog} className="ht" aria-label={title} onClose={onClose}>
      <div className="fd-room st-tour ht-room">
        <div ref={ref} className="fd" role="region" aria-label={title} tabIndex={0}>
          {cards.map((card, index) => {
            const final = index === cards.length - 1;
            return (
              <Card key={card.id} room="you" kind="how" word={card.word} scene={card.scene} style={card.light}>
                <ol className="st-pips st-tour-pips" aria-hidden="true">
                  {cards.map((c, i) => (
                    <li key={c.id} className={i < index ? 'is-done' : i === index ? 'is-here' : undefined} />
                  ))}
                </ol>
                <h2 className="fd-line">{card.line}</h2>
                {card.sub ? <p className="fd-sub ht-sub">{card.sub}</p> : null}
                <div className="st-tour-keys">
                  <button
                    type="button"
                    className="fd-key"
                    onClick={() => {
                      feel('tap');
                      if (final) close();
                      else turn(1);
                    }}
                  >
                    {final ? 'Got it' : 'Next'}
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
        <button type="button" className="ht-close" aria-label="Close" onClick={close}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
          </svg>
        </button>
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
    </dialog>
  );
}

export interface HowProps {
  readonly id: HowId;
  /** The topic's numbers, when the page that holds the key has already loaded them. */
  readonly data?: platform.StreakResponse | null;
}

/**
 * The "?" key of a how-to, and the how-to behind it. Put it beside the thing it explains. It opens
 * unasked the first time its subject matters to the player, and on every press of the key.
 */
export function How({ id, data: given }: HowProps): ReactElement {
  const topic = TOPICS[id];
  const loaded = useApi<platform.StreakResponse>(given === undefined ? topic.path : null);
  const data = given === undefined ? loaded.data : given;
  // What the browser remembers is read as the page draws, never while the server renders it (where
  // every how-to counts as seen, so nothing opens before the reader's own browser has had its say).
  const seen = useSyncExternalStore(
    never,
    () => howSeen(id),
    () => true,
  );
  const [asked, setAsked] = useState(false);
  const [left, setLeft] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const ready = data !== null && data !== undefined;
  const open = ready && (asked || (!left && opensUnasked(topic, data, seen)));
  const closed = useCallback((): void => {
    markHowSeen(id);
    setAsked(false);
    setLeft(true);
    opener.current?.focus();
  }, [id]);
  return (
    <>
      <button ref={opener} type="button" className="ht-key" aria-label={topic.title} aria-haspopup="dialog" disabled={!ready} onClick={() => setAsked(true)}>
        <span aria-hidden="true">?</span>
      </button>
      {open ? <HowSheet title={topic.title} cards={topic.cards(data)} onClose={closed} /> : null}
    </>
  );
}
