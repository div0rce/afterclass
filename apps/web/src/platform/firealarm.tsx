'use client';

// apps/web — Fire Alarm in a party room (docs/FIRE_ALARM.md). When the alarm is on this phone the phone is
// the alarm; when it is not, the phone is the wall everybody is standing against. Nothing here knows when it
// blows: the server does not say. It shakes and darkens, and never flashes.
import './firealarm.css';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactElement } from 'react';
import { party } from '@quad/core';
import { Name } from './party-name';
import { feel, play } from './feed-juice';
import { feel as buzz } from './native';
import { useServerNow } from './passback-clock';
import { Face, People, Throwable, type Move, type Room } from './pregame-kit';

type View = party.fire.FireView;
type You = NonNullable<View['you']>;
const { COVER_MS, CORNERS_MS, SWITCHES } = party.fire;

/** How far apart the beeps are. Only ever closer together. */
export const beepMs = (heat: number): number => [900, 650, 450, 300, 180][Math.min(4, Math.max(0, heat))] as number;

function Bell({ heat }: { readonly heat: number }): ReactElement {
  return (
    <svg className="fa-bell" viewBox="-16 0 232 200" aria-hidden="true" stroke="#0b0d1c" strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" data-heat={heat}>
      <path d="M26 48Q8 78 14 110M174 48q18 30 12 62M8 34Q-10 76 0 124M192 34q18 42 8 90" fill="none" opacity={heat > 1 ? 1 : 0.35} />
      <circle cx="100" cy="96" r="76" fill="#e0263b" />
      <circle cx="100" cy="96" r="52" fill="#ff5a5f" />
      <path d="M62 76Q74 52 102 50" fill="none" stroke="#ffc2c0" strokeWidth="9" />
      <circle cx="100" cy="96" r="14" fill="#f7f4ea" />
      <path d="M100 148v22" strokeWidth="14" />
      <circle cx="100" cy="178" r="15" fill="#ffd635" />
    </svg>
  );
}

const LINES: Readonly<Record<party.fire.Job, string>> = { switches: 'Flip every switch up.', cover: 'Cover the detector.', corners: 'Hold both corners.' };
const press = (e: KeyboardEvent): boolean => (e.key === 'Enter' || e.key === ' ') && !e.repeat;

/** Hold one thing, or two at once, until the server would call it held. */
function Hold({ job, move }: { readonly job: 'cover' | 'corners'; readonly move: Move }): ReactElement {
  const need = job === 'cover' ? 1 : 2;
  const ms = job === 'cover' ? COVER_MS : CORNERS_MS;
  const [down, setDown] = useState<ReadonlySet<number>>(new Set());
  const all = down.size === need;
  const fine = useRef(false);
  useEffect(() => {
    // A mouse has one finger: there, the first corner stays down by itself once it is pressed.
    fine.current = window.matchMedia('(pointer: fine)').matches;
  }, []);
  useEffect(() => {
    if (!all) return undefined;
    const begun = move({ t: 'hold' });
    let over = false;
    const t = setTimeout(() => {
      over = true;
      void begun.then((no) => no || move({ t: 'held' })).then((no) => feel(no ? 'wrong' : 'right'));
    }, ms + 60);
    return () => {
      clearTimeout(t);
      if (!over) void move({ t: 'let' });
    };
    // `move` is new on every picture; only the fingers decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, ms]);
  const put = (i: number, on: boolean): void => setDown((d) => (on ? new Set(d).add(i) : fine.current && need === 2 && d.size < 2 ? d : new Set([...d].filter((x) => x !== i))));
  return (
    <div className="fa-hold" data-job={job} data-held={all} style={{ '--ms': `${ms}ms` } as CSSProperties}>
      {Array.from({ length: need }, (_, i) => (
        <button
          key={i}
          type="button"
          data-down={down.has(i)}
          aria-label={job === 'cover' ? 'Hold to cover the detector' : i ? 'Hold the bottom corner' : 'Hold the top corner'}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            put(i, true);
          }}
          onPointerUp={() => put(i, false)}
          onPointerCancel={() => put(i, false)}
          onKeyDown={(e) => press(e) && put(i, true)}
          onKeyUp={() => put(i, false)}
          onContextMenu={(e) => e.preventDefault()}
        >
          {job === 'cover' ? (
            <svg viewBox="0 0 160 160" aria-hidden="true" stroke="#0b0d1c" strokeWidth="6">
              <circle cx="80" cy="80" r="72" fill="#f7f4ea" />
              <path d="M44 62h72M38 80h84M44 98h72" strokeWidth="9" strokeLinecap="round" />
              <circle cx="80" cy="126" r="7" fill="#ff5a5f" />
            </svg>
          ) : (
            <span />
          )}
        </button>
      ))}
    </div>
  );
}

function Switches({ off, move }: { readonly off: readonly number[]; readonly move: Move }): ReactElement {
  const [up, setUp] = useState<ReadonlySet<number>>(new Set());
  /** Up at once under the finger, and down again if the server never had it, so it can be flipped again. */
  const flip = (i: number): void => {
    setUp((u) => new Set(u).add(i));
    feel('tap');
    void move({ t: 'flip', i }).then((no) => {
      if (!no) return;
      setUp((u) => new Set([...u].filter((x) => x !== i)));
      feel('wrong');
    });
  };
  return (
    <div className="fa-switches">
      {Array.from({ length: SWITCHES }, (_, i) => {
        const on = !off.includes(i) || up.has(i);
        return (
          <button
            key={i}
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={`Switch ${i + 1}`}
            onPointerDown={() => {
              if (!on) flip(i);
            }}
            onKeyDown={(e) => {
              if (press(e) && !on) flip(i);
            }}
          >
            <i />
          </button>
        );
      })}
    </div>
  );
}

const Lives = ({ left, most }: { readonly left: number; readonly most: number }): ReactElement => (
  <span className="fa-lives" role="img" aria-label={left ? `${left} of ${most} lives` : 'Out'}>
    {Array.from({ length: most }, (_, i) => (
      <i key={i} data-on={i < left} />
    ))}
  </span>
);

function Yours({ room, view, you, move }: { readonly room: Room; readonly view: View; readonly you: You; readonly move: Move }): ReactElement {
  const [faces] = useState(() => new Map<number, HTMLElement>());
  const [held, setHeld] = useState(false);
  const [thrown, setThrown] = useState(false);
  const alarm = you.alarm as NonNullable<You['alarm']>;
  const send = (to: number): void => {
    if (!you.to.includes(to) || thrown) return;
    setThrown(true);
    feel('mark');
    void move({ t: 'throw', to }).then((no) => {
      if (!no) return;
      setThrown(false);
      feel('wrong');
    });
  };
  return (
    <div className="gk fa" data-mine="true" data-n={view.n} data-heat={view.heat}>
      <p className="fa-line" role="status">
        {alarm.done ? 'Throw it!' : LINES[alarm.job]}
      </p>
      {alarm.done ? (
        <div className="fa-throw">
          <People room={room} refs={faces} size={44} people={you.to.map((seat) => ({ handle: view.people[seat]?.handle ?? '', seat }))} onPick={send} label={(h) => `Throw it at @${h}`} />
          {thrown ? null : (
            <Throwable className="fa-alarm" name="The alarm" held={held} faces={() => faces} onHold={() => setHeld(!held)} onThrow={send}>
              <Bell heat={view.heat} />
            </Throwable>
          )}
        </div>
      ) : (
        <div className="fa-job">
          <Bell heat={view.heat} />
          {alarm.job === 'switches' ? <Switches off={alarm.off} move={move} /> : <Hold job={alarm.job} move={move} />}
        </div>
      )}
    </div>
  );
}

function Wall({ room, view, you, move }: { readonly room: Room; readonly view: View; readonly you: You | null; readonly move: Move }): ReactElement {
  const me = you ? view.people[you.seat] : undefined;
  const boom = view.phase === 'boom' || view.phase === 'over';
  const star = boom ? view.last : view.on;
  const line = boom ? (view.last === room.you.handle ? 'It went off on you.' : `It went off on @${view.last ?? ''}.`) : view.phase === 'ready' ? 'Do the job. Throw it at somebody.' : you?.shot ? 'You’re out. Smoke somebody.' : me?.lives === 0 ? 'You’re out.' : `@${view.on ?? ''} has it.`;
  return (
    <div className="gk fa" data-boom={boom} data-heat={view.heat}>
      <div className="fa-star">
        {view.phase === 'ready' ? (
          <Bell heat={0} />
        ) : (
          <span className="fa-who">
            {star ? <Face room={room} handle={star} size={112} /> : null}
            {boom ? (
              <svg className="fa-bang" viewBox="0 0 240 240" aria-hidden="true" stroke="#0b0d1c" strokeWidth="6" strokeLinejoin="round">
                <path d="M120 4l22 48 46-30-10 54 58-4-42 42 44 34-56 4 16 54-48-28-18 54-26-50-44 36 8-56-58 8 36-44L4 92l58-8-18-54 50 28z" fill="#ffd635" />
              </svg>
            ) : (
              <Bell heat={view.heat} />
            )}
          </span>
        )}
      </div>
      <h2 role="status">{line}</h2>
      <People
        room={room}
        size={40}
        people={view.people.map((p, seat) => ({ handle: p.handle, off: p.lives === 0 || (you?.shot === true && !you.to.includes(seat)), note: <Lives left={p.lives} most={view.most} /> }))}
        {...(you?.shot
          ? {
              onPick: (to: number) => {
                feel('tap');
                void move({ t: 'smoke', to });
              },
              label: (h: string) => `Smoke @${h}`,
            }
          : {})}
      />
      {you ? null : <p className="gk-small">You&apos;re in the next one.</p>}
    </div>
  );
}

/** Three slow clouds over everything. They drift; they don't flicker. */
function Smoke(): ReactElement {
  return (
    <svg className="fa-smoke" viewBox="0 0 300 500" preserveAspectRatio="xMidYMid slice" aria-hidden="true" stroke="#0b0d1c" strokeWidth="5" data-layout="free">
      <path d="M-20 420q-10-70 60-70 10-60 80-44 40-50 100-4 80-10 90 70 50 10 30 60v90H-20z" fill="#8d90a8" />
      <path d="M-30 260q0-70 70-64 20-56 90-34 50-40 100 10 70 0 90 60 30 50-20 76-60 30-110 0-50 40-110 4-80 20-110-52z" fill="#b6b9cc" />
      <path d="M-30 90Q-20 30 40 34 70-20 130 10q60-36 110 14 70 10 80 66-10 60-80 50-50 34-100 2-60 30-106-8-60 0-104-44z" fill="#d6d8e4" />
    </svg>
  );
}

export function FirealarmScreen({ room, move }: { readonly room: Room; readonly move: Move }): ReactElement {
  const view = room.game?.view as View;
  const { you } = view;
  const mine = view.phase === 'live' && you?.alarm != null;
  const now = useServerNow(room.now, 250);
  const gap = beepMs(view.heat);
  // Whoever has it is the one it beeps on, so the room can hear where it went.
  useEffect(() => {
    if (!mine) return undefined;
    const beep = (): void => {
      play('tap');
      buzz('warn');
    };
    beep();
    const t = setInterval(beep, gap);
    return () => clearInterval(t);
  }, [mine, gap]);
  const was = useRef(view.phase);
  useEffect(() => {
    if (was.current !== view.phase && view.phase === 'boom') feel('wrong');
    was.current = view.phase;
  }, [view.phase]);
  return (
    <>
      <h1 className="gk-sr">Fire Alarm</h1>
      {mine && you ? <Yours key={`${view.round}:${view.n}`} room={room} view={view} you={you} move={move} /> : <Wall room={room} view={view} you={you} move={move} />}
      {you && you.smokeUntil > now && view.phase === 'live' ? <Smoke /> : null}
    </>
  );
}

export function FirealarmEnding({ room, last }: { readonly room: Pick<Room, 'members'>; readonly last: NonNullable<Room['last']> }): ReactElement {
  const end = last.ending as party.fire.FireEnding | undefined;
  if (!end?.order.length) return <></>;
  return (
    <section className="gk-end fa-end">
      <div className="gk-winners" aria-hidden="true">
        <Face room={room} handle={end.order[0] as string} size={80} />
      </div>
      <h2>@{end.order[0]} got out</h2>
      <ol>
        {end.order.slice(1).map((h, i) => (
          <li key={h}>
            <span className="gk-name"><Name of={`@${h}`} /></span>
            <b>{i + 2}</b>
          </li>
        ))}
      </ol>
    </section>
  );
}
