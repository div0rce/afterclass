'use client';
// apps/web — the hallway under your room (docs/ROOM.md §13, ADR-0058): the storey between your room and
// your first friend, cut away, and a thing on its wall for every part of Afterclass that is not the feed
// or a game. A thing with one door opens it; one with more opens a row of them where the dock was. The
// bus stop and the campus board on the street do the same from across it. Which doors stand is the
// server's answer, and a count is a stored one or nothing.
import type { CSSProperties, ReactElement } from 'react';
import Link from 'next/link';
import type { hall } from '@quad/core';
import { Pixels, Sprite } from './pixels';
import { FIXTURES, HALL_H, plantArt, wallArt, type Fixture, type Side } from './hallway-art';
import { PLACES, doorsAt, doorsOpen, type PlaceId, type RoomDoor, type Switches } from './room-doors';
import { Strip } from './room-keys';
import { ROOMS } from './rooms';
import { streetSpots } from './world/life';
import './hallway.css';

/** Counts a thing wears, all of them read from what is stored. */
export interface Waiting {
  readonly mail: number;
  readonly requests: number;
}

const many = (n: number): string => (n > 99 ? '99+' : String(n));
const badgeOf = (place: PlaceId, waiting: Waiting): number => (place === 'mail' ? waiting.mail : place === 'stairs' ? waiting.requests : 0);
/** What a thing says when it is read out: its name, what is behind it, and what waits there. */
export function saysOf(place: PlaceId, doors: readonly RoomDoor[], waiting: Waiting): string {
  const n = badgeOf(place, waiting);
  const waits = n === 0 ? '' : place === 'mail' ? `, ${n} unread` : `, ${n} friend ${n === 1 ? 'request' : 'requests'}`;
  return `${PLACES[place]}: ${doors.map((d) => d.label).join(', ')}${waits}`;
}

const walls = new Map<number, ReturnType<typeof wallArt>>();
const wallOf = (width: number): ReturnType<typeof wallArt> => {
  const kept = walls.get(width) ?? wallArt(width);
  walls.set(width, kept);
  return kept;
};
const PLANT = plantArt();
const box = (x: number, y: number, w: number, h: number): CSSProperties => ({ left: x, top: y, width: w, height: h });

export interface HallwayProps {
  readonly on: Switches;
  readonly waiting: Waiting;
  /** The thing whose row is open. */
  readonly open: PlaceId | null;
  readonly onOpen: (place: PlaceId) => void;
  /** A piece is in the owner's hand: a tap down here is not for a door. */
  readonly busy: boolean;
}

/**
 * The two walls. `long` is how wide the long one is and `short` the other, in cells; each is laid on its
 * face of the building by the transform it is given, its left end at its own left.
 */
export function Hallway({ long, short, at, on, waiting, open, onOpen, busy }: HallwayProps & { readonly long: number; readonly short: number; readonly at: Readonly<Record<Side, string>> }): ReactElement {
  const thing = (f: Fixture, i: number): ReactElement | null => {
    const doors = doorsAt(f.place, on);
    const [only] = doors;
    if (!only) return null;
    const n = badgeOf(f.place, waiting);
    const inside = (
      <>
        <Pixels art={f.art} />
        {n > 0 ? <span className="hw-badge">{many(n)}</span> : null}
      </>
    );
    const shared = { className: 'hw-thing', 'data-place': f.place, style: { ...box(f.x, f.y, f.w, f.h), '--hw-turn': i } as CSSProperties, 'aria-label': saysOf(f.place, doors, waiting) };
    return doors.length === 1 ? (
      <Link key={f.place} {...shared} href={only.href} draggable={false}>
        {inside}
      </Link>
    ) : (
      <button key={f.place} type="button" {...shared} aria-expanded={open === f.place} onClick={() => onOpen(f.place)}>
        {inside}
      </button>
    );
  };
  const wall = (side: Side, width: number): ReactElement => (
    <div className={`hw-wall hw-wall--${side}`} style={{ ...box(0, 0, width, HALL_H), transform: at[side] }}>
      <Pixels art={wallOf(width)} className="hw-plaster" />
      {FIXTURES.map((f, i) => (f.side === side ? thing(f, i) : null))}
      {side === 'short' && width >= 104 ? (
        <span className="hw-plant" style={box(86, 15, PLANT.rows[0]!.length / 2, PLANT.rows.length / 2)} aria-hidden="true">
          <Pixels art={PLANT} />
        </span>
      ) : null}
    </div>
  );
  return (
    <nav className="hw" aria-label="Hallway" {...(busy ? { inert: true } : {})}>
      {wall('long', long)}
      {wall('short', short)}
    </nav>
  );
}

/** The doors on the street: the bus stop to the arcade, the campus board to what is on. The world draws them; these are only where to press. */
export function Street({ lot, depth, under, on, scale }: { readonly lot: hall.Lot; readonly depth: number; readonly under: number; readonly on: Switches; /** How large the world is drawn: from across the street a door is still a full thumb. */ readonly scale: number }): ReactElement | null {
  const spots = streetSpots(lot, depth, under);
  if (!spots) return null;
  const side = Math.max(40, 48 / Math.max(0.1, scale));
  return (
    <nav className="hw" aria-label="Street">
      {(['stop', 'post'] as const).map((place) => {
        const doors = doorsAt(place, on);
        const [door] = doors;
        const at = spots[place];
        return door ? <Link key={place} className="hw-street" href={door.href} draggable={false} data-place={place} aria-label={`${PLACES[place]}: ${door.label}`} style={box(at.x - side / 2, at.y - side * 0.8, side, side)} /> : null;
      })}
    </nav>
  );
}

function Key({ door, n = 0 }: { readonly door: RoomDoor; readonly n?: number }): ReactElement {
  const { icon, color, ink } = ROOMS[door.room];
  return (
    <Link className="hw-key" href={door.href} {...(n > 0 ? { 'aria-label': `${door.label}, ${n} waiting` } : {})}>
      <span className="hw-key-face" style={{ background: color, color: ink }}>
        <Sprite name={icon} size={24} />
        {n > 0 ? <span className="rm-count">{many(n)}</span> : null}
      </span>
      {door.label}
    </Link>
  );
}

const countOf = (door: RoomDoor, waiting: Waiting): number => (door.id === 'friends' ? waiting.requests : door.id === 'notifications' ? waiting.mail : 0);

/** What is behind a thing with more than one door. */
export function PlaceStrip({ place, on, waiting, onClose }: { readonly place: PlaceId; readonly on: Switches; readonly waiting: Waiting; readonly onClose: () => void }): ReactElement {
  return (
    <Strip name={PLACES[place]} onClose={onClose}>
      {doorsAt(place, on).map((door) => (
        <li key={door.id}>
          <Key door={door} n={countOf(door, waiting)} />
        </li>
      ))}
    </Strip>
  );
}

const NOBODY: Waiting = { mail: 0, requests: 0 };

/** Every door there is, by name: for anyone who would sooner read than look, and for a page with no room on it. Two that lead to one page are one. */
export function DoorList({ on, waiting = NOBODY }: { readonly on: Switches; readonly waiting?: Waiting }): ReactElement {
  const doors = doorsOpen(on).filter((d, i, all) => all.findIndex((o) => o.href === d.href) === i);
  return (
    <ul className="hw-list">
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
    <section className="hw-sheet" aria-label="What's here">
      <header className="hw-head">
        <h2>What&apos;s here</h2>
        <button type="button" className="rm-round rm-round--small" onClick={onClose} aria-label="Close">
          <Sprite name="cross" size={16} />
        </button>
      </header>
      <DoorList on={on} waiting={waiting} />
    </section>
  );
}
