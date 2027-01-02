'use client';

// apps/web — today's game played where its key is pressed (docs/DAILY.md, The page). The key is a
// link to /daily, so it still opens in a new tab and works before the page's scripts do. A plain tap
// opens the game over the screen the player is on and starts it: no page change, no second Start.
// Closing it, by the cross, Escape or the back gesture, leaves the player exactly where they were. In the
// middle of a game all three ask first (in-play.tsx): the prompt on the clock is lost by leaving.
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import Link from 'next/link';
import type { daily } from '@quad/core';
import { DailyRoom, firstTime, quitCost } from './daily';
import { QuitKey, quitTo } from './in-play';
import { guard } from './in-play-guard';
import { Sprite } from './pixels';
import { usePlayer } from './player';

/** Said on the window when a game played over a screen closes, for anything on that screen that shows how today stands. */
export const DAILY_CLOSED = 'afterclass:daily-closed';

/** A tap meant for this page: not one that asks for a new tab or window. */
export function isPlainTap(event: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'defaultPrevented'>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.defaultPrevented;
}

export function PlayHere({ campus = null, onClosed, children, ...link }: {
  /** The campus a visitor plays at. An account plays at its own. */
  readonly campus?: string | null;
  /** Told how the game stands when it is closed; null when it never opened a game. */
  readonly onClosed?: (state: daily.DailyState | null) => void;
  readonly className?: string;
  readonly 'aria-label'?: string;
  readonly children: ReactNode;
}): ReactElement {
  const { player, refresh } = usePlayer();
  const [open, setOpen] = useState(false);
  // What leaving costs while the game is in play: the cross then asks before it closes.
  const [cost, setCost] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const last = useRef<daily.DailyState | null>(null);

  const onState = useCallback((state: daily.DailyState): void => {
    const finished = state.status === 'done' && last.current?.status === 'playing';
    last.current = state;
    setCost(quitCost(state));
    // Tickets, the streak and anything it unlocked show at once, not on the next visit.
    if (finished) void refresh();
  }, [refresh]);

  const tap = (event: MouseEvent<HTMLAnchorElement>): void => {
    // Nobody to play as (signed out, with no campus named): the page itself says what to do.
    if (!isPlainTap(event) || (!player && !campus)) return;
    event.preventDefault();
    last.current = null;
    setCost(null);
    // The back gesture closes the game and not the page under it. That entry is the only one the game
    // needs: the guard pushes none of its own while this is open, and Back is heard below.
    guard.under(true);
    window.history.pushState(null, '', window.location.href);
    // All of this inside the tap: a phone only brings its keyboard up for a focus made by a touch.
    flushSync(() => setOpen(true));
    dialog.current?.showModal();
    // A first game opens on its cards, with nothing to type into yet.
    if (!firstTime(player)) dialog.current?.querySelector<HTMLInputElement>('.daily-hold')?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!open) return undefined;
    guard.under(true);
    let returning = false;
    const back = (): void => {
      // Our own step forward, below, has landed: the game stands on its entry again, and asks.
      if (returning) {
        returning = false;
        if (guard.on) guard.ask();
        return;
      }
      // In the middle of a game Back asks first, and the game stays where it is: one step forward, onto the
      // entry it was opened with. None is added, or the browser would stop letting the page keep Back.
      if (guard.on) {
        returning = true;
        window.history.forward();
        return;
      }
      setOpen(false);
      onClosed?.(last.current);
      window.dispatchEvent(new Event(DAILY_CLOSED));
    };
    window.addEventListener('popstate', back);
    return () => {
      window.removeEventListener('popstate', back);
      guard.under(false);
    };
  }, [open, onClosed]);

  /** Leave: one step back, heard above. A game in play is let go first, so that step is not asked about. */
  const close = (): void => quitTo(() => window.history.back());

  return (
    <>
      <Link {...link} href={campus ? `/daily?campus=${campus}` : '/daily'} {...(player || campus ? { 'data-stay': '' } : {})} onClick={tap}>
        {children}
      </Link>
      {/* Hung on the shell and not inside the screen: the reel under it never hears its keys, wheel or swipes. */}
      {open ? createPortal(
        <dialog
          ref={dialog}
          className="daily-here"
          aria-label="Today's five"
          onCancel={(event) => {
            event.preventDefault();
            if (guard.on) guard.ask();
            else close();
          }}
        >
          {cost === null ? (
            <button type="button" className="daily-close" aria-label="Close" onClick={close}>
              <Sprite name="cross" size={20} />
            </button>
          ) : (
            <QuitKey className="daily-close" cost={cost} onQuit={close}>
              <Sprite name="cross" size={20} />
            </QuitKey>
          )}
          <DailyRoom here={{ campus: player ? null : campus, onState }} />
        </dialog>,
        document.querySelector('.ac-root') ?? document.body,
      ) : null}
    </>
  );
}
