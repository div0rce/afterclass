'use client';

// apps/web — On Trial in a party room (docs/ON_TRIAL.md). Every phone shows the same courtroom: who is in
// the dock, what for, and whose turn it is to talk. The talking is out loud; the phone keeps time and counts.
import './ontrial.css';
import { useEffect, useRef, type ReactElement } from 'react';
import { party } from '@quad/core';
import { Name } from './party-name';
import { feel } from './feed-juice';
import { Countdown, Face, Scores, calls, wonBy, type Move, type Room } from './pregame-kit';

type View = party.trial.TrialView;
const { CHARGES, CHARGE_MS, SPEAK_MS, VOTE_MS, VERDICT_MS } = party.trial;
const LONG: Readonly<Record<View['phase'], number>> = { charge: CHARGE_MS, roast: SPEAK_MS, defend: SPEAK_MS, vote: VOTE_MS, verdict: VERDICT_MS, over: VERDICT_MS };

/** What this phone's owner does now, or what they are waiting for. */
export function lineFor(view: View, you: string): string {
  const part = view.you?.part;
  if (view.phase === 'charge') return part === 'roast' ? 'You go after them first.' : part === 'defend' ? 'You have to get them off.' : part === 'accused' ? 'You say nothing. Look innocent.' : 'You are the jury.';
  if (view.phase === 'roast') return view.roast === you ? 'Stand up. Make it hurt.' : `@${view.roast} says they did it.`;
  if (view.phase === 'defend') return view.defend === you ? 'Stand up. Save them.' : `@${view.defend} says they didn’t.`;
  if (view.phase === 'vote') return part === 'jury' ? (view.you?.vote === null ? 'Well?' : `${view.voted} of ${view.jury} in.`) : `${view.voted} of ${view.jury} in.`;
  return '';
}

function Gavel(): ReactElement {
  return (
    <svg className="ot-gavel" viewBox="0 0 160 120" aria-hidden="true" stroke="#0b0d1c" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round">
      <path d="M84 50l58 44-9 13-58-44z" fill="#c98f52" />
      <path d="M50 74L96 14l26 20-46 60z" fill="#8f5a30" />
      <path d="M90 6l40 30-9 12-40-30zM52 58l40 30-9 12-40-30z" fill="#e2a868" />
      <path d="M6 108h62v10H6z" fill="#e2a868" />
    </svg>
  );
}

/** The dock: a wooden box with the accused in it, and a lawyer at each side. */
function Court({ room, view }: { readonly room: Room; readonly view: View }): ReactElement {
  const you = room.you.handle;
  return (
    <div className="ot-court">
      <span className="ot-side" data-on={view.phase === 'roast'} data-won={view.verdict?.guilty === true}>
        <Face room={room} handle={view.roast} size={56} />
        <span className="gk-name"><Name of={calls(view.roast, you)} /></span>
      </span>
      <span className="ot-dock">
        <Face room={room} handle={view.accused} size={112} />
        <svg viewBox="0 0 200 84" aria-hidden="true" stroke="#0b0d1c" strokeWidth="6" strokeLinejoin="round">
          <path d="M6 6h188v16H6z" fill="#e2a868" />
          <path d="M16 22h168v60H16z" fill="#b87a45" />
          <path d="M34 34h36v36H34zM82 34h36v36H82zM130 34h36v36h-36z" fill="#8f5a30" strokeWidth="5" />
        </svg>
      </span>
      <span className="ot-side" data-on={view.phase === 'defend'} data-won={view.verdict?.guilty === false}>
        <Face room={room} handle={view.defend} size={56} />
        <span className="gk-name"><Name of={calls(view.defend, you)} /></span>
      </span>
      {view.verdict ? (
        <b className="ot-stamp" data-guilty={view.verdict.guilty} data-layout="free">
          {view.verdict.guilty ? 'Guilty' : 'Innocent'}
        </b>
      ) : null}
    </div>
  );
}

export function OntrialScreen({ room, move }: { readonly room: Room; readonly move: Move }): ReactElement {
  const view = room.game?.view as View;
  const you = room.you.handle;
  const was = useRef(view.phase);
  useEffect(() => {
    if (was.current !== view.phase) feel(view.phase === 'verdict' ? (view.verdict?.guilty ? 'wrong' : 'right') : 'mark');
    was.current = view.phase;
  }, [view]);
  const send = (what: unknown): void => {
    feel('tap');
    void move(what);
  };
  const talking = (view.phase === 'roast' && view.roast === you) || (view.phase === 'defend' && view.defend === you);
  const line = lineFor(view, you);
  return (
    <div className="gk ot" data-phase={view.phase}>
      <h1 className="gk-sr">On Trial</h1>
      <div className="ot-top">
        <span className="gk-small">
          Case {view.n} of {view.cases}
        </span>
        <Countdown room={room} endsAt={view.endsAt} of={LONG[view.phase]} />
      </div>
      <Court room={room} view={view} />
      <p className="ot-charge">
        <span>{view.accused === you ? 'You are' : `@${view.accused} is`} accused of</span> {CHARGES[view.charge]}
      </p>
      <div className="ot-foot">
        {view.verdict ? (
          <p className="ot-count" aria-label={`${view.verdict.yes} guilty, ${view.verdict.no} innocent`}>
            <b data-guilty="true">{view.verdict.yes}</b>
            <Gavel />
            <b>{view.verdict.no}</b>
          </p>
        ) : (
          <p className="gk-small" role="status">
            {line}
          </p>
        )}
        {view.phase === 'vote' && view.you?.part === 'jury' ? (
          <div className="ot-votes">
            {[true, false].map((guilty) => (
              <button key={String(guilty)} type="button" className="gk-key" data-guilty={guilty} data-mine={view.you?.vote === guilty} disabled={view.you?.vote !== null} onClick={() => send({ t: 'vote', guilty })}>
                {guilty ? 'Guilty' : 'Innocent'}
              </button>
            ))}
          </div>
        ) : null}
        {talking ? (
          <button type="button" className="gk-key" onClick={() => send({ t: 'rest' })}>
            I rest my case
          </button>
        ) : null}
        {view.you?.canSwap ? (
          <button type="button" className="gk-key gk-key--quiet" onClick={() => send({ t: 'swap' })}>
            Charge me with something else
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function OntrialEnding({ room, last }: { readonly room: Pick<Room, 'members'>; readonly last: NonNullable<Room['last']> }): ReactElement {
  const end = last.ending as party.trial.TrialEnding | undefined;
  if (!end) return <></>;
  return <Scores room={room} title={wonBy(end.scores)} rows={end.scores.map((s) => ({ handle: s.handle, score: s.score, ...(s.walked === null ? {} : { note: s.walked ? 'walked' : 'guilty' }) }))} />;
}
