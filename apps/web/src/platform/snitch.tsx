'use client';

// apps/web — Snitch in a party room (docs/SNITCH.md). A phone that is in a pocket most of the night: one
// folded note that is yours, one that is somebody else's, and both stay shut until a finger is on them.
// Whose is whose is not on this page, because the server never says.
import './snitch.css';
import { useEffect, useState, type ReactElement } from 'react';
import { party } from '@quad/core';
import { feel } from './feed-juice';
import { holdBuzzes, inShell, notifyAsk, notifyState, type Allowed } from './native';
import { useServerNow } from './passback-clock';
import { Peek, People, Scores, wonBy, type Move, type Room } from './pregame-kit';

type View = party.secret.SnitchView;
type You = NonNullable<View['you']>;
const { MISSIONS, NIGHTS } = party.secret;

/** How long is left of a night, said the way a person would. */
export function togo(ms: number): string {
  const m = Math.max(0, Math.ceil(ms / 60_000));
  if (m < 1) return 'Done';
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}
export const nightName = (minutes: number): string => (minutes < 60 ? `${minutes} min` : minutes === 60 ? '1 hour' : `${minutes / 60} hours`);

/** A note folded shut, or open under a finger. */
function Note({ tone, title, text, done }: { readonly tone: 'yours' | 'theirs'; readonly title: string; readonly text: string; readonly done?: boolean }): ReactElement {
  return (
    <div className="sn-note" data-tone={tone} data-done={done ?? false}>
      <Peek
        className="sn-fold"
        shut={
          <>
            <svg viewBox="0 0 320 176" aria-hidden="true" preserveAspectRatio="none" stroke="#0b0d1c" strokeWidth="5" strokeLinejoin="round">
              <path d="M4 4h312v168H4z" fill="var(--note)" />
              <path d="M4 172L132 78M316 172L188 78" fill="none" />
              <path d="M4 4l156 104L316 4z" fill="var(--flap)" />
            </svg>
            <span className="sn-seal" aria-hidden="true">
              <svg viewBox="0 0 64 64" stroke="#0b0d1c" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round">
                {tone === 'yours' ? <path d="M32 9l6 14 15 1-12 10 4 15-13-8-13 8 4-15L11 24l15-1z" fill="#ffd635" /> : <path d="M6 32q26-34 52 0-26 34-52 0zM32 23v0a9 9 0 1 0 .01 0z" fill="#f7f4ea" />}
              </svg>
            </span>
            <b>{title}</b>
          </>
        }
        open={<span className="sn-open">{text}</span>}
      />
      {done ? <span className="sn-stamp">Seen</span> : null}
    </div>
  );
}

/** In the iPhone app a night can buzz a locked phone. The same buzz on everybody's, at the same moment. Returns the key that asks for it, while it has to be asked. */
function useBuzz(view: View): ReactElement | null {
  const [state, setState] = useState<Allowed | null>(null);
  useEffect(() => {
    if (!inShell()) return undefined;
    let over = false;
    void notifyState().then((s) => !over && setState(s));
    return () => {
      over = true;
    };
  }, []);
  const times = view.buzzes.join();
  useEffect(() => {
    if (state === 'on') void holdBuzzes(times ? times.split(',').map(Number) : []);
  }, [state, times]);
  // Out of the night, in the lobby or out of the room, nothing is left to go off.
  useEffect(() => () => void holdBuzzes([]), []);
  if (state !== 'ask') return null;
  return (
    <button type="button" className="gk-key gk-key--quiet" onClick={() => void notifyAsk().then(setState)}>
      Buzz me when it&apos;s locked
    </button>
  );
}

/** As many as fit side by side, big enough to read under a finger. */
export const SIDE_BY_SIDE = 2;
/** The notes on the desk: the first two, then the next two, and round again. A wrong name can pass anybody a third. */
export const onDesk = <T,>(all: readonly T[], turn: number): readonly T[] => {
  const from = (turn % Math.max(1, Math.ceil(all.length / SIDE_BY_SIDE))) * SIDE_BY_SIDE;
  return all.slice(from, from + SIDE_BY_SIDE);
};

function Night({ room, view, you, move }: { readonly room: Room; readonly view: View; readonly you: You; readonly move: Move }): ReactElement {
  const now = useServerNow(room.now, 1_000);
  const [telling, setTelling] = useState<number | null>(null);
  const [told, setTold] = useState('');
  const [turn, setTurn] = useState(0);
  // Held here, over both screens of a night: a phone locked while its owner picks a name still buzzes.
  const buzz = useBuzz(view);
  const desk = onDesk(you.watching, turn);
  const under = you.watching.length - desk.length;
  const watch = you.watching.find((w) => w.id === telling);
  if (watch) {
    return (
      <div className="gk sn sn--who">
        <h2>Who was it?</h2>
        <People
          room={room}
          people={view.people.map((handle, seat) => ({ handle, off: seat === you.seat }))}
          onPick={(who) => {
            setTelling(null);
            void move({ t: 'saw', id: watch.id, who }).then((no) => {
              feel(no ? 'wrong' : 'tap');
              setTold(no);
            });
          }}
          label={(h) => `It was @${h}`}
        />
        <button type="button" className="gk-key gk-key--quiet" onClick={() => setTelling(null)}>
          Not yet
        </button>
      </div>
    );
  }
  return (
    <div className="gk sn">
      <p className="sn-left" data-look="live">
        {togo(view.endsAt - now)}
      </p>
      {under > 0 ? (
        <button type="button" className="gk-key gk-key--quiet sn-more" aria-label={`${under} more to catch`} onClick={() => setTurn(turn + 1)}>
          {under} more
        </button>
      ) : null}
      {you.mission === null ? null : <Note tone="yours" title="Do this" text={MISSIONS[you.mission] ?? ''} done={you.seen} />}
      <div className="sn-watch">
        {you.watching.length ? (
          desk.map((w) => (
            <div key={w.id} className="sn-one">
              <Note tone="theirs" title="Catch this" text={MISSIONS[w.what] ?? ''} />
              <button
                type="button"
                className="gk-key"
                onClick={() => {
                  setTold('');
                  setTelling(w.id);
                }}
              >
                Saw it
              </button>
            </div>
          ))
        ) : (
          <p className="gk-small">Nothing to catch until the next one.</p>
        )}
      </div>
      <p className="gk-small" role="status">
        {told || (you.seen ? 'Somebody saw you. Nobody knows who.' : 'Hold a note to read it.')}
      </p>
      {buzz}
    </div>
  );
}

function Pick({ view, you, move }: { readonly view: View; readonly you: You | null; readonly move: Move }): ReactElement {
  return (
    <div className="gk sn sn--who">
      <Note tone="yours" title="Keep a secret" text="Not yet" />
      {you?.picking ? (
        <>
          <h2>How long is the night?</h2>
          <div className="sn-nights">
            {NIGHTS.map((m) => (
              <button
                key={m}
                type="button"
                className="gk-key"
                onClick={() => {
                  feel('mark');
                  void move({ t: 'night', minutes: m });
                }}
              >
                {nightName(m)}
              </button>
            ))}
          </div>
        </>
      ) : (
        <h2>@{view.picks} says how long</h2>
      )}
    </div>
  );
}

export function SnitchScreen({ room, move }: { readonly room: Room; readonly move: Move }): ReactElement {
  const view = room.game?.view as View;
  return (
    <>
      <h1 className="gk-sr">Snitch</h1>
      {view.phase === 'set' ? (
        <Pick view={view} you={view.you} move={move} />
      ) : view.you ? (
        <Night room={room} view={view} you={view.you} move={move} />
      ) : (
        <div className="gk sn sn--who">
          <h2>They&apos;re all up to something</h2>
          <People room={room} people={view.people.map((handle) => ({ handle }))} />
          <p className="gk-small">You&apos;re in the next one.</p>
        </div>
      )}
    </>
  );
}

export function SnitchEnding({ room, last }: { readonly room: Pick<Room, 'members'>; readonly last: NonNullable<Room['last']> }): ReactElement {
  const end = last.ending as party.secret.SnitchEnding | undefined;
  if (!end) return <></>;
  const rows = end.scores.map((s) => ({ handle: s.handle, score: s.did + s.saw, note: `${s.did} done, ${s.saw} caught` }));
  return <Scores room={room} title={wonBy(rows)} rows={rows} />;
}
