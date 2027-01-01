'use client';

// apps/web — Noise Complaint in a party room (docs/NOISE_COMPLAINT.md): one drum on every phone, turning at the
// same time off the server's clock. Each phone's drum is turned its own way, so no two look alike and the faker's,
// which shows a made-up beat, is not the odd one out.
import './noise.css';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { party } from '@quad/core';
import { feel, play } from './feed-juice';
import { feel as buzz } from './native';
import { useServerClock } from './passback-clock';
import { Countdown, Face, People, Scores, calls, wonBy, type Move, type Room } from './pregame-kit';

type View = party.beat.NoiseView;
type You = NonNullable<View['you']>;
const { STEPS, READY_MS, BEAT_MS, VOTE_MS, STEAL_MS, SHOW_MS } = party.beat;
const LONG: Readonly<Record<View['phase'], number>> = { ready: READY_MS, beat: BEAT_MS, vote: VOTE_MS, steal: STEAL_MS, show: SHOW_MS, over: SHOW_MS };

/** The step the beat is on, counted from the downbeat: the same on every phone. Before it, null. */
export const stepAt = (now: number, downbeat: number, step: number): number | null => (now < downbeat ? null : Math.floor((now - downbeat) / step));

/**
 * What is drawn on a faker's drum: as many pegs as on a real one, one of them on the first step as a real one
 * always has.
 */
export const dummy = (count: number, round: number): number[] => [0, ...Array.from({ length: count - 1 }, (_, i) => ((i * 3 + round * 5) % (STEPS - 1)) + 1)];

/** How far a phone's drum is turned. Side by side no two line up, so a drum that looks different gives nobody away. */
export const turnOf = (seat: number, round: number): number => (seat * 3 + round) % STEPS;

const spot = (i: number, r: number): { x: number; y: number } => ({ x: 100 + r * Math.sin((i * 2 * Math.PI) / STEPS), y: 100 - r * Math.cos((i * 2 * Math.PI) / STEPS) });

/** One beat as a drum seen from above: eight pegs round the rim, the big ones are where you hit it. `turn` is the peg the first step sits on. */
export function Drum({ hits, at, size, turn = 0 }: { readonly hits: readonly number[]; readonly at: number | null; readonly size?: number; readonly turn?: number }): ReactElement {
  return (
    <svg className="nc-drum" viewBox="0 0 200 200" aria-hidden="true" stroke="#0b0d1c" strokeWidth="5" {...(size ? { width: size, height: size } : {})}>
      <circle cx="106" cy="106" r="92" fill="#0b0d1c" stroke="none" />
      <circle cx="100" cy="100" r="92" fill="var(--rim, #d14b8f)" />
      <circle cx="100" cy="100" r="54" fill="#f7f4ea" />
      {Array.from({ length: STEPS }, (_, i) => {
        const { x, y } = spot(i + turn, 73);
        const hit = hits.includes(i);
        const on = at !== null && at % STEPS === i;
        return <circle key={i} cx={x} cy={y} r={hit ? 15 : 6} fill={on ? '#f7f4ea' : hit ? '#ffd635' : '#7c2a58'} strokeWidth={hit ? 5 : 3} />;
      })}
    </svg>
  );
}

/** The step now, redrawn when it changes and not before. */
function useStep(room: Room, downbeat: number, step: number, live: boolean): number | null {
  const clock = useServerClock(room.now);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    if (!live) return undefined;
    let frame = 0;
    const look = (): void => {
      setAt(stepAt(clock(), downbeat, step));
      frame = requestAnimationFrame(look);
    };
    look();
    return () => cancelAnimationFrame(frame);
  }, [clock, downbeat, step, live]);
  return live ? at : null;
}

function Playing({ room, view, you }: { readonly room: Room; readonly view: View; readonly you: You }): ReactElement {
  const at = useStep(room, view.downbeat, view.step, view.phase === 'beat');
  const [down, setDown] = useState(0);
  const ready = view.phase === 'ready';
  const hit = (): void => {
    setDown((n) => n + 1);
    buzz('thud');
  };
  const taps = party.beat.tapsIn(view.round);
  return (
    <div className="gk nc" data-phase={view.phase}>
      <div className="nc-top">
        <Countdown room={room} endsAt={view.endsAt} of={LONG[view.phase]} />
      </div>
      {ready ? (
        <p className="nc-part">{you.fake ? 'You have no beat. Look like you do.' : 'Hit it on the yellow. Keep hitting it.'}</p>
      ) : (
        <p className="nc-part">{at === null ? 'Wait for it' : 'Everybody'}</p>
      )}
      <button type="button" className="nc-pad" data-hit={down % 2} disabled={ready} aria-label={you.fake ? 'Drum. You have no beat.' : `Drum. Hit it on ${(you.beat ?? []).map((b) => b + 1).join(', ')} of ${STEPS}.`} onPointerDown={hit} onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && hit()}>
        <Drum hits={you.beat ?? dummy(taps, view.round)} at={at} turn={turnOf(you.seat, view.round)} />
      </button>
      <p className="gk-small">Round {view.round + 1}</p>
    </div>
  );
}

function Vote({ room, view, you, move }: { readonly room: Room; readonly view: View; readonly you: You | null; readonly move: Move }): ReactElement {
  return (
    <div className="gk nc nc--card">
      <div className="nc-top">
        <Countdown room={room} endsAt={view.endsAt} of={VOTE_MS} />
      </div>
      <h2>Who had no beat?</h2>
      <People
        room={room}
        marked={you?.vote ?? null}
        people={view.people.map((handle, seat) => ({ handle, off: seat === you?.seat || (you?.vote !== null && you?.vote !== seat) }))}
        {...(you && you.vote === null
          ? {
              onPick: (who: number) => {
                feel('tap');
                void move({ t: 'vote', who });
              },
              label: (h: string) => `@${h} was faking`,
            }
          : {})}
      />
      <p className="gk-small">
        {view.voted} of {view.people.length} in
      </p>
    </div>
  );
}

/** Caught, with one way out. A tap plays a beat; the key under it says it was that one. */
function Steal({ room, view, move }: { readonly room: Room; readonly view: View; readonly move: Move }): ReactElement {
  const [on, setOn] = useState<number | null>(null);
  const [at, setAt] = useState(0);
  const beat = on === null ? null : view.choices?.[on];
  useEffect(() => {
    if (!beat) return undefined;
    let i = 0;
    const t = setInterval(() => {
      const step = i % STEPS;
      setAt(step);
      if (beat.includes(step)) play('turn');
      i += 1;
    }, view.step);
    return () => clearInterval(t);
  }, [beat, view.step]);
  return (
    <div className="gk nc nc--card">
      <div className="nc-top">
        <Countdown room={room} endsAt={view.endsAt} of={STEAL_MS} />
      </div>
      <h2>Caught. Which one was it?</h2>
      <div className="nc-four">
        {(view.choices ?? []).map((hits, i) => (
          <button key={hits.join()} type="button" aria-pressed={on === i} aria-label={`Play beat ${i + 1}`} onClick={() => setOn(i)}>
            <Drum hits={hits} at={on === i ? at : null} />
          </button>
        ))}
      </div>
      <button
        type="button"
        className="gk-key"
        disabled={on === null}
        onClick={() => {
          feel('mark');
          void move({ t: 'pick', i: on });
        }}
      >
        It was that one
      </button>
    </div>
  );
}

/** What the vote came to, in a line. */
export function verdict(view: Pick<View, 'phase' | 'faker' | 'reveal'>, you: string): string {
  const who = calls(view.faker ?? '', you);
  if (view.phase === 'steal') return `Got ${who}. Can they name the beat?`;
  if (view.reveal?.stole === null) return view.faker === you ? 'You got away with it' : `It was ${who} all along`;
  return view.reveal?.stole ? `${who} knew the beat anyway` : `Got ${who}`;
}

function Shown({ room, view }: { readonly room: Room; readonly view: View }): ReactElement {
  return (
    <div className="gk nc nc--card">
      <span className="nc-faker">
        <Face room={room} handle={view.faker ?? ''} size={112} />
        {view.reveal ? <Drum hits={view.reveal.beat} at={null} size={96} /> : null}
      </span>
      <h2 role="status">{verdict(view, room.you.handle)}</h2>
      {view.reveal ? <People room={room} size={40} people={view.reveal.votes.filter((v) => v.votes > 0).map((v) => ({ handle: v.handle, note: <b className="nc-votes">{v.votes}</b> }))} /> : <Countdown room={room} endsAt={view.endsAt} of={STEAL_MS} />}
    </div>
  );
}

export function NoiseScreen({ room, move }: { readonly room: Room; readonly move: Move }): ReactElement {
  const view = room.game?.view as View;
  const { you } = view;
  const was = useRef(view.phase);
  useEffect(() => {
    if (was.current !== view.phase && view.phase === 'show') feel(view.reveal?.stole === false ? 'right' : 'wrong');
    was.current = view.phase;
  }, [view]);
  let screen: ReactElement;
  if (view.phase === 'vote') screen = <Vote room={room} view={view} you={you} move={move} />;
  else if (view.phase === 'steal' && view.choices) screen = <Steal room={room} view={view} move={move} />;
  else if (view.phase === 'steal' || view.phase === 'show' || view.phase === 'over') screen = <Shown room={room} view={view} />;
  else if (you) screen = <Playing key={view.round} room={room} view={view} you={you} />;
  else
    screen = (
      <div className="gk nc nc--card">
        <h2>One of them is faking it</h2>
        <People room={room} people={view.people.map((handle) => ({ handle }))} />
        <p className="gk-small">You&apos;re in the next one.</p>
      </div>
    );
  return (
    <>
      <h1 className="gk-sr">Noise Complaint</h1>
      {screen}
    </>
  );
}

export function NoiseEnding({ room, last }: { readonly room: Pick<Room, 'members'>; readonly last: NonNullable<Room['last']> }): ReactElement {
  const end = last.ending as party.beat.NoiseEnding | undefined;
  return end ? <Scores room={room} title={wonBy(end.scores)} rows={end.scores} /> : <></>;
}
