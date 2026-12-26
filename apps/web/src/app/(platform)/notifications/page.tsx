'use client';

// The inbox: what happened while you were away, each line a way back into it. Opening the page
// marks everything read, so the bell clears. The server words each line (@quad/core `inboxLine`), so
// the iPhone app's own inbox reads the same.
import { useEffect, useRef, type ReactElement } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { api, useApi } from '@/platform/api';
import { Sprite, type SpriteName } from '@/platform/pixels';
import { usePlayer } from '@/platform/player';
import { ROOMS, type RoomKey } from '@/platform/rooms';
import { timeAgo } from '@/platform/social';
import { Empty, Gate, Room, roomStyle } from '@/platform/ui';

/** The room an entry belongs to; a name this page does not know is the inbox's own. */
const roomOf = (name: string): RoomKey => (Object.hasOwn(ROOMS, name) ? (name as RoomKey) : 'notifications');

export default function NotificationsPage(): ReactElement {
  const { player, refresh } = usePlayer();
  const inbox = useApi<platform.NotificationsResponse>(player ? '/api/v1/notifications' : null);
  const marked = useRef(false);
  const unread = inbox.data?.unread ?? 0;
  // Seeing the list is reading it. The rows keep their "new" mark until the next visit.
  useEffect(() => {
    if (marked.current || unread === 0) return;
    marked.current = true;
    void api('POST', '/api/v1/notifications/read').then(refresh);
  }, [unread, refresh]);
  const items = inbox.data?.items ?? [];
  // The bell already knows how many are new, so the line under the title is right from the first frame.
  const fresh = inbox.data?.unread ?? player?.unread ?? 0;

  return (
    <Room room="notifications" lede={fresh > 0 ? `${fresh} new since you last looked.` : 'Friends, crews and rewards, as they happen.'}>
      <Gate loading={player === undefined || (player !== null && inbox.data === undefined)} signedOut={player === null} error={inbox.error}>
        {items.length === 0 ? (
          <Empty
            icon="bell"
            title="Nothing yet"
            action={
              <Link className="ac-btn ac-btn--paper" href="/friends">
                Find your friends
              </Link>
            }
          >
            Friend requests, crew invitations and rewards show up here.
          </Empty>
        ) : (
          <ul className="ac-rows">
            {items.map((entry) => {
              const { line } = entry;
              const room = roomOf(line.room);
              return (
                <li key={entry.id}>
                  {/* An invite link sets a cookie on the way through, so it is a full page load. */}
                  <a className={entry.read ? 'ac-row ac-note' : 'ac-row ac-row--you ac-note'} href={line.href} style={roomStyle(room)}>
                    <span className="ac-note-icon">
                      <Sprite name={(line.icon as SpriteName | undefined) ?? ROOMS[room].icon} size={20} />
                    </span>
                    <span className="ac-player-text">
                      <span className="ac-note-text">{line.text}</span>
                      <span className="ac-player-sub">
                        <time dateTime={entry.at}>{timeAgo(entry.at)}</time>
                        {entry.read ? null : <span className="ac-note-new"> · New</span>}
                      </span>
                    </span>
                    {/* Every row leads somewhere: a named step where one waits, a chevron otherwise. */}
                    <span className={line.action ? 'ac-row-end ac-note-go ac-note-go--act' : 'ac-row-end ac-note-go'} aria-hidden={line.action ? undefined : true}>
                      {line.action ?? '›'}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </Gate>
    </Room>
  );
}
