'use client';

// apps/web — a how-to (docs/FRONTEND.md §9b-2): what a part of Afterclass is, told in a few pictures at
// the moment a player first meets it, in place of a paragraph on the page. It is a short row of feed cards
// read left to right, the way first run goes: a swipe or the key turns to the next card, and it can be left
// at any card. A how-to opens by itself once, when its subject first matters to the player, and again
// whenever its "?" key is pressed: nothing it says is out of reach.
//
// Every number on a card is the server's (the how-to's own GET), never one typed here. A how-to that
// cannot load its numbers shows only its key, and the key waits.
import './feed.css';
import './howto.css';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactElement, type RefObject } from 'react';
import { useApi } from './api';
import { Card } from './feed-card';
import { feel } from './feed-juice';
import { TOPICS, type HowCard, type HowData, type HowId, type Topic } from './howto-topics';
import { Sprite } from './pixels';

export type { HowId } from './howto-topics';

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

/**
 * The row of cards, one to a screen: a swipe settles on a card by itself, and `turn` moves by one. The card
 * it rests on is marked `data-on`, and howto.css brings the parts of its scene in on their beats; a card
 * that leaves is reset, so coming back plays it again. Without this (no script, or a browser too old to
 * watch) every scene is simply drawn whole.
 */
function useRow(): { readonly ref: RefObject<HTMLDivElement | null>; readonly turn: (by: 1 | -1) => void } {
  const ref = useRef<HTMLDivElement>(null);
  const turn = useCallback((by: 1 | -1): void => {
    const el = ref.current;
    if (!el) return;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: by * el.clientWidth, behavior: calm ? 'auto' : 'smooth' });
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver !== 'function') return undefined;
    const watch = new IntersectionObserver(
      (seen) =>
        seen.forEach(({ target, intersectionRatio }) => {
          const on = intersectionRatio >= 0.6;
          target.toggleAttribute('data-on', on);
          // Only the card in view can be pressed or read out: the others are off to the side.
          target.toggleAttribute('inert', !on);
        }),
      { root: el, threshold: [0, 0.6, 1] },
    );
    el.querySelectorAll('.fd-card').forEach((card) => watch.observe(card));
    el.setAttribute('data-live', '');
    return () => watch.disconnect();
  }, []);
  return { ref, turn };
}

/**
 * The sheet itself: the how-to's cards in a row, over the whole screen. Closing it by any way (its last
 * key, the cross, Escape) calls `onClose`; the last key alone calls `onLast` first, inside the press.
 */
export function HowSheet({ title, cards, last = 'Got it', onLast, onClose }: { readonly title: string; readonly cards: readonly HowCard[]; readonly last?: string | undefined; readonly onLast?: (() => void) | undefined; readonly onClose: () => void }): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const { ref, turn } = useRow();
  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);
  const close = (): void => dialog.current?.close();
  return (
    <dialog
      ref={dialog}
      className="ht"
      aria-label={title}
      // React hands both of these on to any dialog this one stands over (the shop's tray), which would close with it.
      onCancel={(event) => event.stopPropagation()}
      onClose={(event) => {
        event.stopPropagation();
        onClose();
      }}
      onKeyDown={(event) => {
        const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (by === 0) return;
        event.preventDefault();
        turn(by);
      }}
    >
      <div className="fd-room ht-room">
        <div ref={ref} className="ht-row" role="region" aria-label={title} tabIndex={0}>
          {cards.map((card, index) => {
            const final = index === cards.length - 1;
            return (
              <Card key={card.id} room="you" kind="how" word={card.word} scene={card.scene} style={card.light}>
                <ol className="ht-pips" aria-hidden="true">
                  {cards.map((c, i) => (
                    <li key={c.id} className={i < index ? 'is-done' : i === index ? 'is-here' : undefined} />
                  ))}
                </ol>
                <h2 className="fd-line">{card.line}</h2>
                {card.sub ? <p className="fd-sub ht-sub">{card.sub}</p> : null}
                <div className="ht-keys">
                  {index > 0 ? (
                    <button type="button" className="ht-back" aria-label="Back" onClick={() => turn(-1)}>
                      <Sprite name="undo" size={22} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="fd-key"
                    onClick={() => {
                      feel('tap');
                      if (!final) {
                        turn(1);
                        return;
                      }
                      close();
                      onLast?.();
                    }}
                  >
                    {final ? last : 'Next'}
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
      </div>
    </dialog>
  );
}

export interface HowProps<K extends HowId> {
  readonly id: K;
  /** The topic's numbers, when the page that holds the key has already loaded them. */
  readonly data?: HowData[K] | null;
  /** False where the player is in the middle of something else: the key is there and nothing opens by itself. */
  readonly unasked?: boolean;
  /** The last card's key, where it leads into a game: "Play" instead of "Got it". */
  readonly last?: string;
  /** What that key does besides closing. It runs inside the press, so a phone will bring its keyboard up for it. */
  readonly onLast?: () => void;
  /** In the top right corner of the stage it is put in, instead of beside the words it explains. */
  readonly corner?: boolean;
}

/**
 * The "?" key of a how-to, and the how-to behind it. Put it beside the thing it explains. It opens
 * unasked the first time its subject matters to the player, and on every press of the key.
 */
export function How<K extends HowId>({ id, data: given, unasked = true, last, onLast, corner = false }: HowProps<K>): ReactElement {
  const topic: Topic<HowData[K]> = TOPICS[id];
  const loaded = useApi<HowData[K]>(given === undefined ? topic.path : null);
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
  /** The last key led on into the game: the game has the focus, and it stays there. */
  const on = useRef(false);
  const ready = data !== null && data !== undefined;
  const open = ready && (asked || (unasked && !left && opensUnasked(topic, data, seen)));
  const closed = useCallback((): void => {
    markHowSeen(id);
    setAsked(false);
    setLeft(true);
    if (!on.current) opener.current?.focus();
    on.current = false;
  }, [id]);
  const into = useCallback((): void => {
    on.current = true;
    onLast?.();
  }, [onLast]);
  return (
    <>
      <button ref={opener} type="button" className={corner ? 'ht-key ht-key--corner' : 'ht-key'} aria-label={topic.title} aria-haspopup="dialog" disabled={!ready} onClick={() => setAsked(true)}>
        <span aria-hidden="true">?</span>
      </button>
      {open ? <HowSheet title={topic.title} cards={topic.cards(data)} last={last} onLast={onLast ? into : undefined} onClose={closed} /> : null}
    </>
  );
}
