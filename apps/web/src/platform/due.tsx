'use client';

// apps/web — Due at 11:59 in a party room (docs/DUE.md). This phone is one laptop of a group project: what
// landed on it, the part that is yours, and a battery. Whose part a piece belongs to is not written anywhere.
import './due.css';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { party } from '@quad/core';
import { feel } from './feed-juice';
import { useServerNow } from './passback-clock';
import { People, Throwable, type Move, type Room } from './pregame-kit';

type View = party.project.DueView;
type You = NonNullable<View['you']>;
const { PARTS, PIECES, BATTERY_MS } = party.project;

/** The time on the wall: 11:59 less what is left. */
export function wall(left: number): string {
  const s = 59 * 60 - Math.max(0, Math.ceil(left / 1000));
  return `11:${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** What is left in a battery that is going: 9% when it starts, and never 0 while it is on. */
export const percent = (left: number): number => Math.max(1, Math.ceil((left / BATTERY_MS) * 9));

/** The one line over the desk. */
export function lineFor(view: View, you: You): string {
  if (view.phase === 'ready') return `You have the ${PARTS[you.part]?.toLowerCase()}.`;
  if (you.dies !== null) return 'Yell for the charger.';
  if (view.misses && view.phase === 'work' && view.group.reduce((a, g) => a + g.have, 0) === view.group.length * PIECES - 1) return 'Not together. A piece fell out.';
  if (you.pieces.some((p) => p.flew?.back === 'full')) return 'Their screen is full.';
  if (you.charger) return 'You have the charger.';
  return (view.group[you.seat]?.have ?? 0) < PIECES ? `Yell for the ${PARTS[you.part]?.toLowerCase()}.` : 'Yours is done. Clear your screen.';
}

const ICONS: readonly ReactElement[] = [
  <path key="intro" d="M14 54V10h30l-7 11 7 11H20" />,
  <path key="data" d="M9 13h46v38H9zM9 26h46M9 38h46M25 13v38M40 13v38" />,
  <path key="slides" d="M7 11h50v31H7zM32 42v8M20 56l12-8 12 8M26 20l14 7-14 7z" />,
  <path key="sources" d="M32 17Q22 9 8 12v38q14-3 24 5 10-8 24-5V12q-14-3-24 5zM32 17v38" />,
  <path key="ending" d="M12 56V8h40v28H12M12 18h40M12 27h40M22 8v28M32 8v28M42 8v28" />,
  <path key="charts" d="M9 55h46M14 55V34h9v21M28 55V12h9v43M42 55V24h9v31" />,
  <path key="survey" d="M13 12h38v44H13zM24 7h16v10H24zM20 28l4 4 6-7M36 30h9M20 43l4 4 6-7M36 45h9" />,
  <path key="title" d="M12 20V9h40v11M32 9v46M22 55h20" />,
];
function PartIcon({ part }: { readonly part: number }): ReactElement {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
      {ICONS[part]}
    </svg>
  );
}

function Charger(): ReactElement {
  return (
    <svg viewBox="0 0 120 72" aria-hidden="true" stroke="#0b0d1c" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round">
      <path d="M52 36Q72 4 88 30T114 40" fill="none" stroke="#0b0d1c" strokeWidth="12" />
      <path d="M52 36Q72 4 88 30T114 40" fill="none" stroke="#f7f4ea" strokeWidth="5" />
      <rect x="14" y="14" width="42" height="44" rx="8" fill="#f7f4ea" />
      <path d="M14 27H3M14 45H3" strokeWidth="7" />
      <path d="M38 20L27 38h9l-4 14 13-19h-9z" fill="#3ddc84" strokeWidth="3" />
    </svg>
  );
}

function Battery({ share, dead }: { readonly share: number; readonly dead?: boolean }): ReactElement {
  return (
    <svg viewBox="0 0 120 64" aria-hidden="true" stroke="currentColor" strokeWidth="6" strokeLinejoin="round">
      <rect x="4" y="6" width="100" height="52" rx="12" fill="none" />
      <path d="M113 24v16" strokeWidth="9" strokeLinecap="round" />
      <rect x="14" y="16" width={Math.max(6, 80 * share)} height="32" rx="4" fill={dead ? 'none' : '#ff6b6b'} stroke="none" />
    </svg>
  );
}

function Desk({ room, view, you, move }: { readonly room: Room; readonly view: View; readonly you: You; readonly move: Move }): ReactElement {
  const now = useServerNow(room.now, 200);
  const [faces] = useState(() => new Map<number, HTMLElement>());
  const [held, setHeld] = useState<number | 'charger' | null>(null);
  const [gone, setGone] = useState<ReadonlySet<number | 'charger'>>(new Set());
  const mine = view.group[you.seat]?.have ?? 0;
  const was = useRef({ have: mine, charger: you.charger });
  useEffect(() => {
    if (mine > was.current.have) feel('right');
    else if (you.charger && !was.current.charger) feel('mark');
    was.current = { have: mine, charger: you.charger };
  }, [mine, you.charger]);

  const send = (what: number | 'charger', to: number): void => {
    setHeld(null);
    if (gone.has(what)) return;
    setGone((g) => new Set(g).add(what));
    feel('tap');
    void move(what === 'charger' ? { t: 'charger', to } : { t: 'throw', id: what, to }).then((no) => {
      if (no) feel('wrong');
      setGone((g) => new Set([...g].filter((x) => x !== what)));
    });
  };
  const live = view.phase === 'work';
  const holding = held === null || (held !== 'charger' && !you.pieces.some((p) => p.id === held)) || (held === 'charger' && !you.charger) ? null : held;
  const others = view.group.map((p, seat) => ({ ...p, seat })).filter((p) => p.seat !== you.seat);
  const dying = you.dies === null ? null : Math.max(0, you.dies - now);
  return (
    <div className="gk du" data-dying={dying !== null} data-dead={you.deadUntil !== null} data-part={you.part}>
      <div className="du-top">
        <span className="du-clock" role="timer" data-look="live">
          {wall(live ? view.endsAt - now : view.time)}
        </span>
        {dying !== null ? (
          <span className="du-low" data-look="live">
            <Battery share={dying / BATTERY_MS} />
            <b>{percent(dying)}%</b>
          </span>
        ) : null}
      </div>
      <People
        room={room}
        refs={faces}
        size={40}
        people={others.map((p) => ({ handle: p.handle, seat: p.seat, state: p.dark ? 'dark' : undefined, note: <Pips have={p.have} /> }))}
        {...(holding !== null ? { onPick: (seat: number) => send(holding, seat), label: (h: string) => `Throw it to @${h}` } : {})}
      />
      <p className="gk-small" role="status">
        {holding !== null ? 'Now tap who.' : lineFor(view, you)}
      </p>
      <div className="du-desk">
        {you.pieces
          .filter((p) => !gone.has(p.id))
          .map((p) => (
            <Throwable key={`${p.id}:${p.flew?.at ?? 0}`} className="du-piece" data-part={p.part} data-new={p.flew !== undefined} name={`A piece of the ${PARTS[p.part]?.toLowerCase()}`} held={holding === p.id} faces={() => faces} onHold={() => setHeld(holding === p.id ? null : p.id)} onThrow={(to) => live && send(p.id, to)}>
              <PartIcon part={p.part} />
              <b>{PARTS[p.part]}</b>
            </Throwable>
          ))}
        {you.charger && !gone.has('charger') ? (
          <Throwable className="du-charger" name="The charger" held={holding === 'charger'} faces={() => faces} onHold={() => setHeld(holding === 'charger' ? null : 'charger')} onThrow={(to) => live && send('charger', to)}>
            <Charger />
          </Throwable>
        ) : null}
      </div>
      <div className="du-mine" data-part={you.part} data-done={mine === PIECES}>
        <PartIcon part={you.part} />
        <b>{PARTS[you.part]}</b>
        <Pips have={mine} />
      </div>
      {you.deadUntil !== null ? (
        <div className="du-dead" role="alert">
          <Battery share={0} dead />
          <p className="gk-small">Dead. Back in {Math.max(0, Math.ceil((you.deadUntil - now) / 1000))}.</p>
        </div>
      ) : null}
    </div>
  );
}

function Pips({ have }: { readonly have: number }): ReactElement {
  return (
    <span className="du-pips" role="img" aria-label={`${have} of ${PIECES} pieces`}>
      {Array.from({ length: PIECES }, (_, i) => (
        <i key={i} data-on={i < have} />
      ))}
    </span>
  );
}

function Submit({ room, view, you, move }: { readonly room: Room; readonly view: View; readonly you: You; readonly move: Move }): ReactElement {
  const now = useServerNow(room.now, 200);
  const sent = view.group[you.seat]?.pressed ?? false;
  return (
    <div className="gk du du--submit">
      <span className="du-clock" role="timer" data-look="live">
        {wall(view.endsAt - now)}
      </span>
      <p className="gk-small">Count down out loud. All at once.</p>
      <button
        type="button"
        className="du-submit"
        disabled={sent}
        onPointerDown={() => {
          if (sent) return;
          feel('mark');
          void move({ t: 'submit' });
        }}
        onKeyDown={(e) => e.key === 'Enter' && !e.repeat && void move({ t: 'submit' })}
      >
        Submit
      </button>
      <span className="du-pressed" role="img" aria-label={`${view.group.filter((g) => g.pressed).length} of ${view.group.length} pressed`}>
        {view.group.map((g) => (
          <i key={g.handle} data-on={g.pressed} />
        ))}
      </span>
    </div>
  );
}

const SAID: Readonly<Record<string, string>> = { A: 'With time to proofread.', 'B+': 'Somebody was awake.', B: 'It is a grade.', C: 'The font did a lot of work.', D: 'Submitted is submitted.', F: 'The portal closed.' };

function Graded({ view }: { readonly view: View }): ReactElement {
  const grade = view.grades.at(-1) ?? 'F';
  return (
    <div className="gk du du--grade">
      <div className="du-paper" data-fail={grade === 'F'}>
        <span aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
        <b>{grade}</b>
      </div>
      <p className="gk-small">{SAID[grade]}</p>
      <Grades grades={view.grades} />
    </div>
  );
}

function Grades({ grades }: { readonly grades: readonly string[] }): ReactElement {
  return (
    <ol className="du-grades" aria-label="Grades so far">
      {Array.from({ length: party.project.TIME_MS.length }, (_, i) => (
        <li key={i} data-fail={grades[i] === 'F'}>
          {grades[i] ?? ''}
        </li>
      ))}
    </ol>
  );
}

export function DueScreen({ room, move }: { readonly room: Room; readonly move: Move }): ReactElement {
  const view = room.game?.view as View;
  const { you } = view;
  return (
    <>
      <h1 className="gk-sr">Due at 11:59</h1>
      {view.phase === 'grade' || view.phase === 'over' ? (
        <Graded view={view} />
      ) : !you ? (
        <Watching room={room} view={view} />
      ) : view.phase === 'submit' ? (
        <Submit room={room} view={view} you={you} move={move} />
      ) : (
        <Desk room={room} view={view} you={you} move={move} />
      )}
    </>
  );
}

function Watching({ room, view }: { readonly room: Room; readonly view: View }): ReactElement {
  const now = useServerNow(room.now, 200);
  return (
    <div className="gk du du--watch">
      <span className="du-clock" role="timer" data-look="live">
        {wall(view.phase === 'ready' ? view.time : view.endsAt - now)}
      </span>
      <People room={room} people={view.group.map((p) => ({ handle: p.handle, state: p.dark ? 'dark' : undefined, note: <Pips have={p.have} /> }))} />
      <p className="gk-small">You&apos;re in the next one.</p>
    </div>
  );
}

export function DueEnding({ last }: { readonly last: NonNullable<Room['last']> }): ReactElement {
  const end = last.ending as party.project.DueEnding | undefined;
  if (!end) return <></>;
  return (
    <section className="gk-end du-end">
      <b className="du-gpa">{end.gpa.toFixed(2)}</b>
      <h2>Group GPA</h2>
      <Grades grades={end.grades} />
    </section>
  );
}
