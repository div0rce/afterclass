'use client';

// apps/web — Read the Room in a party room (docs/READ_THE_ROOM.md). The phone is the line: one end of it at
// the top in one color, the other at the bottom in another, and where you drag is where the two meet.
import './readroom.css';
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { party } from '@quad/core';
import { Name } from './party-name';
import { feel } from './feed-juice';
import { calls, Countdown, Face, Scores, wonBy, type Move, type Room } from './pregame-kit';

type View = party.read.ReadroomView;
const { GUESS_MS, LINE, PLACE_MS, SHOW_MS } = party.read;

/** Where on the line a finger is, 0 at the top of the field. */
export const lineAt = (y: number, box: { readonly top: number; readonly height: number }): number => Math.round(Math.min(1, Math.max(0, (y - box.top) / box.height)) * LINE);

/**
 * Where each face lands across the field, as a share of it: people who guessed about the same stand beside
 * each other instead of on top of one another.
 */
export function sideBySide(at: readonly number[], room = 11, lanes = 4): number[] {
  const order = at.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
  const last: number[] = [];
  const lane = new Map<number, number>();
  for (const { x, i } of order) {
    let k = Array.from({ length: lanes }, (_, l) => l).find((l) => last[l] === undefined || x - last[l] >= room);
    // Every lane is taken this close together: the one that has been free longest.
    k ??= last.indexOf(Math.min(...last));
    last[k] = x;
    lane.set(i, k);
  }
  return at.map((_, i) => (lane.get(i) as number) / (lanes - 1));
}

/** The one line over the keys. */
export function lineFor(view: View): string {
  if (view.phase === 'place') return view.yours ? 'Drag to where you are.' : `@${view.on} is picking a spot.`;
  if (view.phase === 'guess') return view.yours ? `${view.locked.length} guessed. Keep a straight face.` : view.mine === null ? `Where is @${view.on}?` : 'Locked in.';
  return '';
}

function Field({ view, room, value, onDrag }: { readonly view: View; readonly room: Room; readonly value: number | null; readonly onDrag?: ((x: number) => void) | undefined }): ReactElement {
  const field = useRef<HTMLDivElement>(null);
  const down = useRef(false);
  const show = view.phase === 'show' && view.spot !== null;
  const split = show ? (view.spot as number) : (value ?? LINE / 2);
  const drag = (y: number): void => {
    const box = field.current?.getBoundingClientRect();
    if (box) onDrag?.(lineAt(y, box));
  };
  const across = sideBySide(view.drops.map((d) => d.x));
  return (
    <div
      className="rr-field"
      ref={field}
      data-live={onDrag !== undefined}
      data-blank={value === null && !show}
      style={{ '--split': `${split}%` } as CSSProperties}
      {...(onDrag
        ? {
            role: 'slider',
            tabIndex: 0,
            'aria-orientation': 'vertical' as const,
            'aria-label': `From ${view.line[0]} to ${view.line[1]}`,
            'aria-valuemin': 0,
            'aria-valuemax': LINE,
            'aria-valuenow': split,
            onPointerDown: (e: React.PointerEvent) => {
              down.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag(e.clientY);
            },
            onPointerMove: (e: React.PointerEvent) => down.current && drag(e.clientY),
            onPointerUp: () => void (down.current = false),
            onPointerCancel: () => void (down.current = false),
            onKeyDown: (e: React.KeyboardEvent) => {
              const by = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -2 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 2 : 0;
              if (!by) return;
              e.preventDefault();
              onDrag(Math.min(LINE, Math.max(0, split + by)));
            },
          }
        : {})}
    >
      <p className="rr-end" data-end="top">
        {view.line[0]}
      </p>
      <p className="rr-end" data-end="bottom">
        {view.line[1]}
      </p>
      {view.drops.map((d, i) => (
        <span key={d.handle} className="rr-drop" data-points={d.points} style={{ '--y': `${d.x}%`, '--x': across[i], '--i': i } as CSSProperties}>
          <Face room={room} handle={d.handle} size={36} />
          {d.points ? <b>+{d.points}</b> : null}
          <span className="gk-sr">
            @{d.handle}, {d.points} points
          </span>
        </span>
      ))}
      {onDrag && value === null ? <p className="rr-hint">{lineFor(view)}</p> : null}
      {value !== null || show ? (
        <span className="rr-me" data-show={show}>
          <Face room={room} handle={view.on} size={56} />
        </span>
      ) : null}
    </div>
  );
}

export function ReadroomScreen({ room, move }: { readonly room: Room; readonly move: Move }): ReactElement {
  const view = room.game?.view as View;
  const key = `${view.turn}:${view.line[0]}:${view.phase === 'place' ? 'place' : 'guess'}`;
  // What this phone has dragged to, for this question only.
  const [drag, setDrag] = useState<{ readonly key: string; readonly x: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const x = drag?.key === key ? drag.x : null;
  const acting = room.you.playing && ((view.phase === 'place' && view.yours) || (view.phase === 'guess' && !view.yours && view.mine === null));
  const was = useRef(view.phase);
  useEffect(() => {
    if (was.current !== view.phase && view.phase === 'show') feel(view.drops.find((d) => d.handle === room.you.handle)?.points ? 'right' : 'mark');
    was.current = view.phase;
  }, [view, room.you.handle]);
  const send = (what: unknown): void => {
    setBusy(true);
    feel('tap');
    void move(what).finally(() => setBusy(false));
  };
  const line = lineFor(view);
  const of = view.phase === 'place' ? PLACE_MS : view.phase === 'guess' ? GUESS_MS : SHOW_MS;
  return (
    <div className="gk rr" data-phase={view.phase}>
      <h1 className="gk-sr">Read the Room</h1>
      <div className="rr-top">
        <span className="rr-on">
          <Face room={room} handle={view.on} size={40} />
          <span className="gk-name"><Name of={calls(view.on, room.you.handle)} /></span>
        </span>
        <Countdown room={room} endsAt={view.endsAt} of={of} />
      </div>
      <Field view={view} room={room} value={x ?? view.mine} {...(acting ? { onDrag: (to: number) => setDrag({ key, x: to }) } : {})} />
      <div className="rr-foot">
        {acting ? (
          <>
            {view.yours && view.skips > 0 ? (
              <button type="button" className="gk-key gk-key--quiet" disabled={busy} onClick={() => send({ t: 'skip' })}>
                Not this one
              </button>
            ) : null}
            <button type="button" className="gk-key" disabled={busy || x === null} onClick={() => send({ t: view.yours ? 'place' : 'guess', x })}>
              {view.yours ? 'That’s me' : 'Lock it in'}
            </button>
          </>
        ) : null}
        {!acting && line ? (
          <p className="gk-small" role="status">
            {line}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Two people side by side, and what the night showed about them. */
function Two({ room, pair, line }: { readonly room: Pick<Room, 'members'>; readonly pair: party.read.Pair; readonly line: string }): ReactElement {
  return (
    <div className="rr-pair">
      <span aria-hidden="true">
        <Face room={room} handle={pair.a} size={44} />
        <Face room={room} handle={pair.b} size={44} />
      </span>
      <p>
        <b>{line}</b>
        <span className="gk-name"><Name of={`@${pair.a}`} /></span>
        <span className="gk-name"><Name of={`@${pair.b}`} /></span>
      </p>
    </div>
  );
}

export function ReadroomEnding({ room, last }: { readonly room: Pick<Room, 'members'>; readonly last: NonNullable<Room['last']> }): ReactElement {
  const end = last.ending as party.read.ReadroomEnding | undefined;
  if (!end) return <></>;
  return (
    <div className="rr-over">
      <Scores room={room} title={wonBy(end.scores)} rows={end.scores} />
      {end.best ? <Two room={room} pair={end.best} line="Read each other best" /> : null}
      {end.worst ? <Two room={room} pair={end.worst} line="Have clearly never met" /> : null}
    </div>
  );
}
