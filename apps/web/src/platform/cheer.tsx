'use client';

// apps/web — the flash when an achievement unlocks. It fills the screen for a moment, the way a
// charm does when it saves you: the medal bursts up from the middle with its name, long enough to
// read, and is gone. It never takes a tap and never needs one. The phone buzzes once with it.
//
// Nothing new is asked of the server: an unlock is already a notification (`achievement`), so when
// the unread count rises the newest few are read and each one not yet cheered is shown once.
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import './cheer.css';
import { api } from './api';
import { Sprite } from './pixels';
import { usePlayer } from './player';

export interface Cheer {
  readonly id: string;
  readonly name: string;
  readonly tickets: number;
}

/** How long one flash is on screen: read, then gone. */
export const CHEER_MS = 1700;
/** With no mark kept on this device, only an unlock this fresh is cheered: old news is not replayed. */
const FRESH_MS = 2 * 60 * 1000;
/** One mark for each account that plays on this device: one player's unlock never hides another's. */
const markKey = (handle: string): string => `ac_cheered:${handle}`;

/**
 * The unlocks to cheer, oldest first: unread, newer than the last one cheered on this device, three
 * at most so a pile of them never holds the screen. `mark` is the time of the last one cheered.
 */
export function toCheer(items: readonly platform.NotificationEntry[], mark: number | null, now: number): readonly Cheer[] {
  const since = mark ?? now - FRESH_MS;
  return items
    .filter((n) => n.type === 'achievement' && !n.read && Date.parse(n.at) > since)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-3)
    .map((n) => ({ id: n.id, name: typeof n.data['name'] === 'string' ? n.data['name'] : '', tickets: Number(n.data['tickets']) > 0 ? Number(n.data['tickets']) : 0 }));
}

/**
 * The time of the newest unlock in the list, for the mark. It is the server's time, so a phone whose
 * clock runs fast never marks a moment that has not come and misses the next unlock.
 */
export function newestUnlock(items: readonly platform.NotificationEntry[]): number | null {
  const times = items.filter((n) => n.type === 'achievement').map((n) => Date.parse(n.at)).filter(Number.isFinite);
  return times.length > 0 ? Math.max(...times) : null;
}

function readMark(handle: string): number | null {
  try {
    const kept = Number(window.localStorage.getItem(markKey(handle)));
    return Number.isFinite(kept) && kept > 0 ? kept : null;
  } catch {
    return null;
  }
}

function writeMark(handle: string, at: number): void {
  try {
    window.localStorage.setItem(markKey(handle), String(at));
  } catch {
    // A browser that keeps nothing cheers again on its next visit at worst.
  }
}

/** One buzz with the flash, where the phone lets a page do it. The iPhone app answers through its own bridge. */
function buzz(): void {
  try {
    navigator.vibrate?.([24, 40, 70]);
  } catch {
    // No motor, or not allowed before a touch: the flash stands alone.
  }
}

/** Mounted afresh for each player, so a flash, a queue or an answer on its way never outlives the account it was for. */
export function Cheers(): ReactElement | null {
  const { player } = usePlayer();
  return player ? <CheersFor key={player.card.handle} handle={player.card.handle} unread={player.unread} /> : null;
}

/**
 * The flash for one player, wherever the account is already in hand: the shell, and a game on its own
 * host. `onShown` hears each unlock as it goes up. A game's host keeps its own mark, so it uses this to
 * put the notice down as read, and the same unlock is not flashed again back on Afterclass.
 */
export function CheersFor({ handle, unread, onShown }: { readonly handle: string; readonly unread: number; readonly onShown?: (id: string) => void }): ReactElement | null {
  const seen = useRef<number | null>(null);
  const [queue, setQueue] = useState<readonly Cheer[]>([]);

  // The unread count rose (or this is the first look): read the newest and line up what is new.
  useEffect(() => {
    const before = seen.current;
    seen.current = unread;
    if (unread === 0 || (before !== null && unread <= before)) return undefined;
    let active = true;
    let read = false;
    void api<platform.NotificationsResponse>('GET', '/api/v1/notifications?limit=10').then((res) => {
      if (!active || !res.ok || !res.data) return;
      read = true;
      const mark = readMark(handle);
      const fresh = toCheer(res.data.items, mark, Date.now());
      const newest = newestUnlock(res.data.items);
      if (newest !== null && newest > (mark ?? 0)) writeMark(handle, newest);
      if (fresh.length > 0) setQueue((q) => [...q, ...fresh.filter((f) => !q.some((x) => x.id === f.id))]);
    });
    return () => {
      active = false;
      // A read that was let go of told nobody anything: the next look counts from where this one did.
      if (!read) seen.current = before;
    };
  }, [unread, handle]);

  const now = queue[0];
  const nowId = now?.id;
  const flash = useRef<HTMLDivElement>(null);
  // Over everything, an open dialog too: the top layer is the only place above one.
  useLayoutEffect(() => {
    if (nowId === undefined) return;
    try {
      flash.current?.showPopover?.();
    } catch {
      // A browser without popovers draws it as the fixed layer it already is.
    }
  }, [nowId]);
  useEffect(() => {
    if (nowId === undefined) return undefined;
    buzz();
    onShown?.(nowId);
    const done = window.setTimeout(() => setQueue((q) => q.slice(1)), CHEER_MS);
    return () => window.clearTimeout(done);
  }, [nowId, onShown]);

  if (!now) return null;
  return (
    <div ref={flash} popover="manual" className="yay" key={now.id} data-layout="free" role="status" aria-live="polite" data-cheer={now.id}>
      <span className="yay-rays" aria-hidden="true" />
      <span className="yay-medal" aria-hidden="true">
        <Sprite name="star" size="100%" />
      </span>
      <p className="yay-word">Achievement unlocked</p>
      {now.name ? <p className="yay-name">{now.name}</p> : null}
      {now.tickets > 0 ? (
        <p className="yay-pay">
          <Sprite name="ticket" size={16} />
          <span>+{now.tickets.toLocaleString('en-US')}</span>
          <span className="yay-sr"> tickets</span>
        </p>
      ) : null}
    </div>
  );
}
