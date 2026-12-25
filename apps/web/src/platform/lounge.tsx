'use client';

// apps/web — the lounge, moving (docs/FRONTEND.md §9b): three friends on a couch, a seat kept for you, and
// a screen on the wall playing what the step underneath is about. It stays on screen for the whole of first
// run, so nothing flashes between one step and the next. Everything steps on one slow beat, like a sprite
// sheet; with less motion asked for, or the tab hidden, the beat stops on a frame that already says it all.
import './lounge.css';
import { useEffect, useState, type ReactElement } from 'react';
import { character } from '@quad/core';
import { NobodySitting, Person, picksOf, type Over } from './character';
import { Arrow, Board, Confetti, DailyScreen, DormScreen, FACE_Y, Ha, PICTURES, SEATS, Said, Stage, WORLD, YOURS, pixelsOf, type Piece, type Topping } from './lounge-art';

/** How long a beat lasts, and the one a still picture shows. */
const BEAT_MS = 380;
const STILL = 9;

/** A starting person in other colors, so nobody who sits down finds themselves already on the couch. */
const dressed = (starter: number, colors: Over): string => character.encode({ ...picksOf(character.STARTERS[starter]!), ...colors });
/** The three who are always here. */
export const FRIENDS = [dressed(8, { hairColor: 17, topColor: 5 }), dressed(2, { hatColor: 9, topColor: 4 }), dressed(9, { topColor: 12 })] as const;

type Act = { readonly pose: character.Pose; readonly over?: Over; readonly up?: number; readonly ha?: boolean };
const BLINK: Over = { eyes: 6 };
const LAUGH: Over = { eyes: 5, mouth: 12 };
const YAY: Over = { eyes: 5, mouth: 4 };

const play: Act = { pose: 'play' };
const playBlink: Act = { pose: 'play', over: BLINK };
const oops: Act = { pose: 'play', over: { eyes: 9, mouth: 3 } };
const sad: Act = { pose: 'sit', over: { mouth: 10 } };
const sit: Act = { pose: 'sit' };
const sitBlink: Act = { pose: 'sit', over: BLINK };
const haha: Act = { pose: 'laugh', over: LAUGH, ha: true };
const hehe: Act = { pose: 'sit', over: LAUGH };
const yay: Act = { pose: 'cheer', over: YAY };
const yayUp: Act = { pose: 'cheer', over: YAY, up: 5 };

/**
 * What the three do, beat by beat, over and over: the two on the ends play each other, the one in the
 * middle watches. One wins, the other cannot believe it, everybody laughs, and they go again.
 */
const SCRIPT: readonly (readonly [Act, Act, Act])[] = [
  [play, sit, play],
  [play, sit, play],
  [play, sitBlink, play],
  [playBlink, sit, play],
  [play, sit, playBlink],
  [play, sit, play],
  [play, sit, oops],
  [yay, haha, oops],
  [yayUp, hehe, sad],
  [yay, haha, oops],
  [yayUp, hehe, sad],
  [yay, haha, sad],
  [sit, hehe, haha],
  [hehe, haha, hehe],
  [haha, hehe, haha],
  [hehe, haha, hehe],
  [sit, sit, sit],
  [sitBlink, sit, sit],
  [play, sitBlink, play],
  [play, sit, play],
  [oops, sit, play],
  [oops, haha, yay],
  [sad, hehe, yayUp],
  [oops, haha, yay],
  [sad, hehe, yayUp],
  [haha, hehe, sit],
  [hehe, haha, haha],
  [sit, sit, sit],
];

/** Everybody up: you did something. */
const PARTY: readonly (readonly [Act, Act, Act])[] = [
  [yay, yayUp, yay],
  [yayUp, yay, yayUp],
];
const PARTY_BEATS = 5;

/** Counts beats while the page is looked at and motion is welcome; otherwise stays on the still frame. */
export function useBeat(): number {
  const [beat, setBeat] = useState(STILL);
  useEffect(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: ReturnType<typeof setInterval> | undefined;
    const settle = (): void => {
      clearInterval(timer);
      timer = undefined;
      if (calm.matches) setBeat(STILL);
      else if (!document.hidden) timer = setInterval(() => setBeat((b) => b + 1), BEAT_MS);
    };
    settle();
    calm.addEventListener('change', settle);
    document.addEventListener('visibilitychange', settle);
    return () => {
      clearInterval(timer);
      calm.removeEventListener('change', settle);
      document.removeEventListener('visibilitychange', settle);
    };
  }, []);
  return beat;
}

/** Who is in the seat that was kept for you: no one, somebody without a name yet, or you. */
export type Seat = 'open' | 'nobody' | { readonly look: string };

/** What is on the wall. `mine` is the color you gave the last pixel, `yours` the answer you picked,
 * `pieces` what you put in the room. */
export type Channel =
  | { readonly on: 'boards'; readonly mine?: string | null }
  | { readonly on: 'pixel'; readonly mine: string | null }
  | { readonly on: 'daily'; readonly yours: Topping | null }
  | { readonly on: 'room'; readonly look: string | null; readonly pieces: readonly Piece[] };

/** The word on the frame of the screen. Quad is named; in the daily and the room everybody's heads and answers are in front of it. */
const LABEL: Readonly<Record<Channel['on'], string>> = { boards: 'Quad', pixel: 'Quad', daily: '', room: '' };

/** What everybody else on the couch answers in the practice daily. */
export const THEIRS: Topping = 'pepperoni';

/** How many beats a finished board stays up before the next one starts, and how many pixels land a beat. */
const HOLD = 7;
const PACE = 5;

/** The boards one after another: which one is up at a beat, and how much of it is drawn. */
export function boardAt(beat: number): { readonly picture: number; readonly placed: number } {
  const lengths = PICTURES.map((_, i) => Math.ceil(pixelsOf(i) / PACE) + HOLD);
  let left = beat % lengths.reduce((a, b) => a + b, 0);
  let picture = 0;
  while (left >= lengths[picture]!) left -= lengths[picture++]!;
  return { picture, placed: Math.min(pixelsOf(picture), left * PACE) };
}

function Screen({ channel, beat }: { readonly channel: Channel; readonly beat: number }): ReactElement {
  if (channel.on === 'pixel') return <Board picture={0} placed={pixelsOf(0)} hole mine={channel.mine} beat={beat} />;
  if (channel.on === 'daily') return <DailyScreen score={channel.yours === null ? null : channel.yours === THEIRS ? 10 : 100} />;
  if (channel.on === 'room') return <DormScreen look={channel.look} pieces={channel.pieces} />;
  // The still picture of a board is a finished one.
  const { picture, placed } = beat === STILL ? { picture: 1, placed: pixelsOf(1) } : boardAt(beat - STILL);
  return <Board picture={picture} placed={placed} mine={channel.mine ?? null} />;
}

export interface LoungeProps {
  readonly channel: Channel;
  readonly seat: Seat;
  /** Go up to the seat: what is being typed decides who is in it. */
  readonly near?: boolean;
  /** Each new number gets everybody on their feet for a moment. */
  readonly cheer?: number;
  /** They stay on their feet, and paper falls. */
  readonly party?: boolean;
}

export function Lounge({ channel, seat, near = false, cheer = 0, party = false }: LoungeProps): ReactElement {
  const beat = useBeat();
  // The beat the last cheer began on, noted as it is drawn so nobody is a beat late.
  const [since, setSince] = useState({ cheer, beat: -PARTY_BEATS });
  if (since.cheer !== cheer) setSince({ cheer, beat });
  const up = party || (cheer > 0 && beat - since.beat < PARTY_BEATS);
  // Nobody plays while they wait for your answer: they sit and look at you.
  const asking = channel.on === 'daily' && !up;
  const acts = up ? PARTY[beat % PARTY.length]! : asking ? ([beat % 9 === 0 ? sitBlink : sit, beat % 11 === 4 ? sitBlink : sit, beat % 7 === 2 ? sitBlink : sit] as const) : SCRIPT[beat % SCRIPT.length]!;
  const places = [SEATS[0], SEATS[1], SEATS[3]] as const;
  const look = typeof seat === 'object' ? seat.look : null;
  // Whoever has just sat down, or just changed, lands with a small hop.
  const mine = seat === 'open' ? '' : (look ?? 'nobody');

  return (
    <div className="lg" aria-hidden="true" {...(near ? { 'data-near': '' } : {})}>
      <svg className="lg-world" viewBox={`${WORLD.left} ${WORLD.top} ${WORLD.width} ${WORLD.height}`} shapeRendering="crispEdges" focusable="false">
        <g className="lg-camera">
          <Stage label={LABEL[channel.on]} odd={beat % 2 === 1} screen={<Screen channel={channel} beat={beat} />}>
            {acts.map((act, i) => (
              <Person key={i} look={FRIENDS[i]!} x={places[i]!} y={FACE_Y - (act.up ?? 0)} r={12} pose={act.pose} over={act.over} />
            ))}
            {seat === 'open' ? (
              <Arrow up={beat % 2 === 0} />
            ) : (
              <g key={mine} className="lg-land" data-who={mine}>
                {look ? <Person look={look} x={YOURS} y={FACE_Y - (up && beat % 2 ? 5 : 0)} r={12} pose={up ? 'cheer' : 'sit'} over={up ? YAY : beat % 12 === 0 ? BLINK : undefined} /> : <NobodySitting x={YOURS} y={FACE_Y} />}
              </g>
            )}
            {channel.on === 'daily' ? places.map((x) => <Said key={x} x={x} y={FACE_Y - 14} kind={THEIRS} />) : null}
            {channel.on === 'daily' && channel.yours ? <Said x={YOURS} y={FACE_Y - 14} kind={channel.yours} /> : null}
            {near ? null : acts.map((act, i) => (act.ha ? <Ha key={i} x={i === 2 ? 32 : -32} y={FACE_Y - 18 - (beat % 2) * 2} tilt={i === 2 ? 12 : -12} /> : null))}
            {party ? <Confetti beat={beat} /> : null}
          </Stage>
        </g>
      </svg>
    </div>
  );
}
