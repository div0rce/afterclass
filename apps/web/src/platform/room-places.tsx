'use client';
// apps/web — the things in your room that open the rest of Afterclass (docs/ROOM.md §13, ADR-0058): the
// laptop, the corkboard, the window and you. Nothing is added to the room for it. A press opens a row of
// doors where the dock was. The bus stop and the campus board on the street do the same from across it.
// Which doors stand is the server's answer, and a count is a stored one or nothing.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import Link from 'next/link';
import type { hall } from '@quad/core';
import { Sprite, type SpriteName } from './pixels';
import { PLACES, doorsAt, doorsOpen, type PlaceId, type RoomDoor, type Switches } from './room-doors';
import { Strip } from './room-keys';
import { ROOMS } from './rooms';
import { streetSpots } from './world/life';
import './room-places.css';

/** Counts a thing wears, all of them read from what is stored. */
export interface Waiting {
  readonly mail: number;
  readonly requests: number;
}

const many = (n: number): string => (n > 99 ? '99+' : String(n));
const badgeOf = (place: PlaceId, waiting: Waiting): number => (place === 'laptop' ? waiting.mail : place === 'window' ? waiting.requests : 0);

/** What a thing says when it is read out: its name, what is behind it, and what waits there. */
export function saysOf(place: PlaceId, doors: readonly RoomDoor[], waiting: Waiting): string {
  const n = badgeOf(place, waiting);
  const waits = n === 0 ? '' : place === 'laptop' ? `, ${n} unread` : `, ${n} friend ${n === 1 ? 'request' : 'requests'}`;
  return `${PLACES[place]}: ${doors.map((d) => d.label).join(', ')}${waits}`;
}

const box = (x: number, y: number, w: number, h: number): CSSProperties => ({ left: x, top: y, width: w, height: h });

export interface PlacesProps {
  readonly on: Switches;
  readonly waiting: Waiting;
  /** The thing whose row is open. */
  readonly open: PlaceId | null;
  readonly onOpen: (place: PlaceId) => void;
  /** A piece is in the owner's hand: a tap is about the piece, and the things in the room are only things. */
  readonly busy: boolean;
}

/** What a thing in the room is as a button: what it says, whether its row is open, and its turn to catch the light. */
export function placeKey(place: PlaceId, { on, waiting, open, onOpen }: PlacesProps): { readonly 'aria-label': string; readonly 'aria-expanded': boolean; readonly 'data-place': PlaceId; readonly onClick: () => void } {
  return { 'aria-label': saysOf(place, doorsAt(place, on), waiting), 'aria-expanded': open === place, 'data-place': place, onClick: () => onOpen(place) };
}

/** What waits behind a thing, at its corner. Drawn over the hour's light, so a count is the same color all day. */
export function PlaceCount({ place, waiting, at }: { readonly place: PlaceId; readonly waiting: Waiting; readonly at: { readonly x: number; readonly y: number } }): ReactElement | null {
  const n = badgeOf(place, waiting);
  return n > 0 ? (
    <span className="rp-count" style={{ left: at.x, top: at.y }} aria-hidden="true">
      {many(n)}
    </span>
  ) : null;
}

/** The corkboard's places, three to a row. */
export const SLOTS = 6;

/** A flyer for each thing on campus, in the corkboard's places that no pin has, from the last one back. */
export function Flyers({ on, pinned }: { readonly on: Switches; readonly pinned: readonly number[] }): ReactElement {
  const free = Array.from({ length: SLOTS }, (_, i) => i).filter((i) => !pinned.includes(i));
  return (
    <>
      {doorsAt('board', on)
        .slice(0, free.length)
        .map((door, i) => {
          const at = free[i]!;
          const { icon, color, ink } = ROOMS[door.room];
          return (
            <span key={door.id} className="rp-flyer" data-tilt={at % 3} style={{ ...box(3 + (at % 3) * 9, 4 + Math.floor(at / 3) * 13, 8, 10), background: color, color: ink }} aria-hidden="true">
              <Sprite name={icon} size={6} />
            </span>
          );
        })}
    </>
  );
}

/** The doors on the street: the bus stop to the arcade, the campus board to what is on. The world draws them; these are only where to press. */
export function Street({ lot, depth, under, on, scale }: { readonly lot: hall.Lot; readonly depth: number; readonly under: number; readonly on: Switches; /** How large the world is drawn: from across the street a door is still a full thumb. */ readonly scale: number }): ReactElement | null {
  const spots = streetSpots(lot, depth, under);
  if (!spots) return null;
  const side = Math.max(40, 48 / Math.max(0.1, scale));
  return (
    <nav className="rp" aria-label="Street">
      {(['stop', 'post'] as const).map((place) => {
        const doors = doorsAt(place, on);
        const [door] = doors;
        const at = spots[place];
        return door ? <Link key={place} className="rp-street" href={door.href} draggable={false} data-place={place} aria-label={`${PLACES[place]}: ${door.label}`} style={box(at.x - side / 2, at.y - side * 0.8, side, side)} /> : null;
      })}
    </nav>
  );
}

function Key({ door, n = 0 }: { readonly door: RoomDoor; readonly n?: number }): ReactElement {
  const { icon, color, ink } = ROOMS[door.room];
  return (
    <Link className="rp-key" href={door.href} {...(n > 0 ? { 'aria-label': `${door.label}, ${n} waiting` } : {})}>
      <span className="rp-key-face" style={{ background: color, color: ink }}>
        <Sprite name={icon} size={24} />
        {n > 0 ? <span className="rm-count">{many(n)}</span> : null}
      </span>
      {door.label}
    </Link>
  );
}

const countOf = (door: RoomDoor, waiting: Waiting): number => (door.id === 'friends' ? waiting.requests : door.id === 'notifications' ? waiting.mail : 0);

/** What is behind a thing in the room. `children` is what else it holds: its pins, or the key that moves it. */
export function PlaceStrip({ place, on, waiting, onClose, children }: { readonly place: PlaceId; readonly on: Switches; readonly waiting: Waiting; readonly onClose: () => void; readonly children?: ReactNode }): ReactElement {
  return (
    <Strip name={PLACES[place]} onClose={onClose} wraps>
      {doorsAt(place, on).map((door) => (
        <li key={door.id}>
          <Key door={door} n={countOf(door, waiting)} />
        </li>
      ))}
      {children}
    </Strip>
  );
}

/** A key in the row that is not a door: it does something to the room. */
export function PlaceAct({ icon, label, onPress }: { readonly icon: SpriteName; readonly label: string; readonly onPress: () => void }): ReactElement {
  return (
    <li>
      <button type="button" className="rp-key" onClick={onPress}>
        <span className="rp-key-face rp-key-face--act">
          <Sprite name={icon} size={24} />
        </span>
        {label}
      </button>
    </li>
  );
}

const NOBODY: Waiting = { mail: 0, requests: 0 };

/** Every door there is, by name: for anyone who would sooner read than look, and for a page with no room on it. Two that lead to one page are one. */
export function DoorList({ on, waiting = NOBODY }: { readonly on: Switches; readonly waiting?: Waiting }): ReactElement {
  const doors = doorsOpen(on).filter((d, i, all) => all.findIndex((o) => o.href === d.href) === i);
  return (
    <ul className="rp-list">
      {doors.map((door) => (
        <li key={door.id}>
          <Key door={door} n={countOf(door, waiting)} />
        </li>
      ))}
    </ul>
  );
}

/** What's here: the list as a sheet over the room. */
export function HereSheet({ on, waiting, onClose }: { readonly on: Switches; readonly waiting: Waiting; readonly onClose: () => void }): ReactElement {
  return (
    <section className="rp-sheet" aria-label="What's here">
      <header className="rp-head">
        <h2>What&apos;s here</h2>
        <button type="button" className="rm-round rm-round--small" onClick={onClose} aria-label="Close">
          <Sprite name="cross" size={16} />
        </button>
      </header>
      <DoorList on={on} waiting={waiting} />
    </section>
  );
}
