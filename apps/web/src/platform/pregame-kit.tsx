'use client';

// apps/web — what the seven pregame games share on a page (docs/PARTY.md §6b): the clock, a player's face
// and name, a wall of faces to throw at or tap, and the list a game ends on. Nothing here knows any rules.
import './pregame-kit.css';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactElement, type ReactNode } from 'react';
import type { party } from '@quad/core';
import { Name } from './party-name';
import { Avatar } from './pixels';
import { useServerNow } from './passback-clock';

export type Room = party.RoomView;
export type Move = (move: unknown) => Promise<string>;

/**
 * A key that answers the moment a finger lands, and still answers a keyboard, a switch or a screen reader, which
 * only ever click. The click that ends a finger's own press is not a second one.
 */
export function useAtOnce(act: () => void): { readonly onPointerDown: () => void; readonly onClick: (e: { readonly detail: number }) => void } {
  const landed = useRef(false);
  return {
    onPointerDown: () => {
      landed.current = true;
      act();
    },
    onClick: (e) => {
      const again = landed.current && e.detail > 0;
      landed.current = false;
      if (!again) act();
    },
  };
}

/**
 * Tells a screen reader's click, which comes with no finger and no key, from the one a browser adds after either.
 * `mark` notes a finger or a key; `alone` is true for a click that nothing came before.
 */
function useMarked(): { readonly mark: () => void; readonly alone: () => boolean } {
  const at = useRef(-Infinity);
  return { mark: () => void (at.current = performance.now()), alone: () => performance.now() - at.current > 500 };
}

/** How long a secret stays open when a screen reader opened it: nobody is holding it, so it shuts itself. */
const OPEN_MS = 8_000;

/** Whole seconds left, never below nothing. */
export const seconds = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));

/** The seconds left of this part of a round, and a bar that runs out with them. */
export function Countdown({ room, endsAt, of }: { readonly room: Room; readonly endsAt: number; readonly of: number }): ReactElement {
  const now = useServerNow(room.now, 200);
  const share = Math.min(1, Math.max(0, (endsAt - now) / of));
  return (
    <span className="gk-count" role="timer" data-look="live" data-late={endsAt - now < 5_000} style={{ '--share': share } as CSSProperties}>
      <i />
      <b>{seconds(endsAt - now)}</b>
    </span>
  );
}

/** A player as the room drew them. Somebody who has left since has no card any more: their name stands alone. */
export function Face({ room, handle, size = 48 }: { readonly room: Pick<Room, 'members'>; readonly handle: string; readonly size?: number }): ReactElement {
  const card = room.members.find((m) => m.handle === handle)?.card;
  return card ? <Avatar card={card} size={size} /> : <span className="gk-noface" style={{ '--size': `${size}px` } as CSSProperties} />;
}

export const calls = (handle: string, you: string): string => (handle === you ? 'you' : `@${handle}`);

export interface Person {
  readonly handle: string;
  /** Who a move calls them, when the list leaves somebody out. */
  readonly seat?: number;
  /** Said under the name, or drawn over the face. */
  readonly note?: ReactNode;
  readonly off?: boolean;
  readonly state?: string | undefined;
}

/** Everybody as a wall of faces. With `onPick`, the ones that are not off are keys. */
export function People({ room, people, onPick, label, size = 48, refs, marked }: { readonly room: Room; readonly people: readonly Person[]; readonly onPick?: ((seat: number) => void) | undefined; readonly label?: (handle: string) => string; readonly size?: number; readonly refs?: Map<number, HTMLElement>; readonly marked?: number | null }): ReactElement {
  const you = room.you.handle;
  const cols = people.length > 8 ? 4 : people.length > 6 || people.length === 4 ? 4 : 3;
  return (
    <ul className="gk-people" style={{ '--cols': Math.min(cols, people.length) } as CSSProperties}>
      {people.map((p, i) => {
        const seat = p.seat ?? i;
        const body = (
          <>
            <Face room={room} handle={p.handle} size={size} />
            <span className="gk-name"><Name of={calls(p.handle, you)} /></span>
            {p.note}
          </>
        );
        return (
          <li
            key={p.handle}
            data-off={p.off}
            data-state={p.state}
            data-marked={marked === seat}
            ref={(el) => {
              if (el) refs?.set(seat, el);
              else refs?.delete(seat);
            }}
          >
            {onPick && !p.off ? (
              <button type="button" onClick={() => onPick(seat)} aria-label={label?.(p.handle)} aria-pressed={marked === undefined ? undefined : marked === seat}>
                {body}
              </button>
            ) : (
              <span>{body}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

interface Spot {
  readonly x: number;
  readonly y: number;
}
/** How far off the line of a throw somebody can be and still catch it, in radians. */
export const AIM = 0.6;
/** Who a flick is for: whoever it was let go over, or else whoever it points at most nearly. Null for a nudge. */
export function aimAt(from: Spot, to: Spot, faces: ReadonlyArray<{ readonly seat: number; readonly x: number; readonly y: number; readonly r: number }>): number | null {
  const over = faces.find((f) => Math.hypot(f.x - to.x, f.y - to.y) <= f.r);
  if (over) return over.seat;
  if (Math.hypot(to.x - from.x, to.y - from.y) < 24) return null;
  const way = Math.atan2(to.y - from.y, to.x - from.x);
  let best: { seat: number; off: number } | null = null;
  for (const f of faces) {
    const a = Math.abs(Math.atan2(f.y - from.y, f.x - from.x) - way);
    const off = Math.min(a, 2 * Math.PI - a);
    if (off <= AIM && (!best || off < best.off)) best = { seat: f.seat, off };
  }
  return best?.seat ?? null;
}

/** Something to throw at a face: flick it, or tap it and then tap who. `held` is the thing a tap picked up. */
export function Throwable({ name, held, faces, onThrow, onHold, children, className, ...rest }: { readonly name: string; readonly held: boolean; readonly faces: () => ReadonlyMap<number, HTMLElement>; readonly onThrow: (seat: number) => void; readonly onHold: () => void; readonly children: ReactNode; readonly className: string } & Readonly<Record<`data-${string}`, string | number | boolean | undefined>>): ReactElement {
  const from = useRef<Spot | null>(null);
  const [by, setBy] = useState<Spot | null>(null);
  const hand = useMarked();
  const up = (e: PointerEvent): void => {
    const start = from.current;
    hand.mark();
    from.current = null;
    setBy(null);
    if (!start) return;
    const at = { x: e.clientX, y: e.clientY };
    const spots = [...faces()].map(([seat, el]) => {
      const r = el.getBoundingClientRect();
      return { seat, x: r.left + r.width / 2, y: r.top + r.height / 2, r: Math.max(r.width, r.height) / 2 };
    });
    const seat = aimAt(start, at, spots);
    if (seat !== null) onThrow(seat);
    else if (Math.hypot(at.x - start.x, at.y - start.y) < 12) onHold();
  };
  const stop = (): void => {
    from.current = null;
    setBy(null);
  };
  return (
    <button
      {...rest}
      type="button"
      className={className}
      aria-label={name}
      aria-pressed={held}
      data-drag={by !== null}
      style={by ? ({ translate: `${by.x}px ${by.y}px` } as CSSProperties) : undefined}
      onPointerDown={(e) => {
        from.current = { x: e.clientX, y: e.clientY };
        e.currentTarget.setPointerCapture(e.pointerId);
        setBy({ x: 0, y: 0 });
      }}
      onPointerMove={(e) => from.current && setBy({ x: e.clientX - from.current.x, y: e.clientY - from.current.y })}
      onPointerUp={up}
      onPointerCancel={stop}
      onClick={(e) => (e.detail === 0 || hand.alone()) && onHold()}
    >
      {children}
    </button>
  );
}

/** A secret on a phone that lies in the open: it shows only under a finger or a held key. A screen reader, which can't hold, opens and shuts it. */
export function Peek({ className, shut, open }: { readonly className: string; readonly shut: ReactNode; readonly open: ReactNode }): ReactElement {
  const [up, setUp] = useState(false);
  const [left, setLeft] = useState(false);
  const hand = useMarked();
  const off = (): void => {
    setUp(false);
    setLeft(false);
  };
  useEffect(() => {
    if (!left) return undefined;
    const t = setTimeout(off, OPEN_MS);
    return () => clearTimeout(t);
  }, [left]);
  useEffect(() => {
    // A phone put down mid-hold shows nothing when it is picked up again.
    document.addEventListener('visibilitychange', off);
    return () => document.removeEventListener('visibilitychange', off);
  }, []);
  const down = (): void => {
    hand.mark();
    setUp(true);
  };
  const lift = (): void => {
    hand.mark();
    off();
  };
  return (
    <button
      type="button"
      className={className}
      data-open={up}
      aria-live="polite"
      onPointerDown={down}
      onPointerUp={lift}
      onPointerCancel={off}
      onPointerLeave={off}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && down()}
      onKeyUp={lift}
      onBlur={off}
      onClick={() => {
        if (!hand.alone()) return;
        setUp(!up);
        setLeft(!up);
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {up ? open : shut}
    </button>
  );
}

/** How a game with points ended: the winner's face, then everybody in order. */
export function Scores({ room, title, rows }: { readonly room: Pick<Room, 'members'>; readonly title: string; readonly rows: ReadonlyArray<{ readonly handle: string; readonly score: number; readonly note?: string }> }): ReactElement {
  const top = rows[0]?.score ?? 0;
  const first = top > 0 ? rows.filter((r) => r.score === top) : [];
  return (
    <section className="gk-end">
      <div className="gk-winners" aria-hidden="true">
        {first.slice(0, 4).map((r) => (
          <Face key={r.handle} room={room} handle={r.handle} size={first.length > 2 ? 56 : 80} />
        ))}
      </div>
      <h2>{title}</h2>
      <ol>
        {rows.map((r) => (
          <li key={r.handle} data-first={first.includes(r)}>
            <span className="gk-name"><Name of={`@${r.handle}`} /></span>
            {r.note ? <span className="gk-end-note">{r.note}</span> : null}
            <b>{r.score}</b>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Who won, as a title: one name, or how many shared it. */
export const wonBy = (rows: ReadonlyArray<{ readonly handle: string; readonly score: number }>): string => {
  const top = rows[0]?.score ?? 0;
  if (top === 0) return 'Nobody won that';
  const first = rows.filter((r) => r.score === top);
  return first.length === 1 ? `@${first[0]?.handle} wins` : `${first.length} way tie`;
};
