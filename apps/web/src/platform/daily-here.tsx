'use client';

// apps/web — today's game played where its key is pressed (docs/DAILY.md, The page). The key is a
// link to /daily, so it still opens in a new tab and works before the page's scripts do. A plain tap
// opens the game over the screen the player is on and starts it: no page change, no second Start.
// Closing it, by the cross, Escape or the back gesture, leaves the player exactly where they were.
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import Link from 'next/link';
import type { daily } from '@quad/core';
import { DailyRoom, firstTime } from './daily';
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
  const dialog = useRef<HTMLDialogElement>(null);
  const last = useRef<daily.DailyState | null>(null);

  const onState = useCallback((state: daily.DailyState): void => {
    const finished = state.status === 'done' && last.current?.status === 'playing';
    last.current = state;
    // Tickets, the streak and anything it unlocked show at once, not on the next visit.
    if (finished) void refresh();
  }, [refresh]);

  const tap = (event: MouseEvent<HTMLAnchorElement>): void => {
    // Nobody to play as (signed out, with no campus named): the page itself says what to do.
    if (!isPlainTap(event) || (!player && !campus)) return;
    event.preventDefault();
    last.current = null;
    // The back gesture closes the game and not the page under it.
    window.history.pushState(null, '', window.location.href);
    // All of this inside the tap: a phone only brings its keyboard up for a focus made by a touch.
    flushSync(() => setOpen(true));
    dialog.current?.showModal();
    // A first game opens on its cards, with nothing to type into yet.
    if (!firstTime(player)) dialog.current?.querySelector<HTMLInputElement>('.daily-hold')?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!open) return undefined;
    const back = (): void => {
      setOpen(false);
      onClosed?.(last.current);
      window.dispatchEvent(new Event(DAILY_CLOSED));
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [open, onClosed]);

  const close = (): void => window.history.back();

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
            close();
          }}
        >
          <button type="button" className="daily-close" aria-label="Close" onClick={close}>
            <Sprite name="cross" size={20} />
          </button>
          <DailyRoom here={{ campus: player ? null : campus, onState }} />
        </dialog>,
        document.querySelector('.ac-root') ?? document.body,
      ) : null}
    </>
  );
}
