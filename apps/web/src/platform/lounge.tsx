'use client';

// apps/web — the lounge, moving (docs/FRONTEND.md §9b): three friends on a couch with their phones out, a seat
// kept for you, and a screen on the wall flipping through what is in Afterclass. It stays on screen for the
// whole of first run, so nothing flashes between one step and the next. Everything steps on one slow beat, like
// a sprite sheet; with less motion asked for, or the tab hidden, the beat stops on a frame that already says it
// all.
import './lounge.css';
import { useState, useSyncExternalStore, type ReactElement } from 'react';
import { character } from '@quad/core';
import { NobodySitting, Person, picksOf, type Over } from './character';
import { Arrow, Board, Confetti, DailyScreen, DormScreen, FACE_Y, HA_AT, Ha, PICTURES, PIECE_KEYS, SEATS, SignScreen, Snow, Stage, WORLD, YOURS, pixelsOf, type Piece } from './lounge-art';

/** How long a beat lasts, and the one a still picture shows. */
const BEAT_MS = 380;
export const STILL = 9;

/** A starting person in other colors, so nobody who sits down finds themselves already on the couch. */
const dressed = (starter: number, colors: Over): string => character.encode({ ...picksOf(character.STARTERS[starter]!), ...colors });
/** The three who are always here. */
export const FRIENDS = [dressed(8, { hairColor: 17, topColor: 5 }), dressed(2, { hatColor: 9, topColor: 4 }), dressed(9, { topColor: 12 })] as const;

/**
 * What somebody on the couch is doing. They sit, with a phone in their hands or without one, and the rest is
 * in the face: nobody in the lounge puts a hand up, gets up or jumps.
 */
export interface Act {
  readonly pose: 'sit' | 'play';
  readonly over?: Over;
  /** Laughing out loud: it is spelled out beside whoever is at an end of the couch. */
  readonly ha?: boolean;
}
const BLINK: Over = { eyes: 6 };
const LAUGH: Over = { eyes: 5, mouth: 12 };
const GRIN: Over = { eyes: 5, mouth: 4 };

const play: Act = { pose: 'play' };
const blink: Act = { pose: 'play', over: BLINK };
const smirk: Act = { pose: 'play', over: { mouth: 7 } };
const smile: Act = { pose: 'play', over: { mouth: 0 } };
const oops: Act = { pose: 'play', over: { eyes: 9, mouth: 3 } };
const grin: Act = { pose: 'play', over: GRIN };
const hehe: Act = { pose: 'play', over: LAUGH };
const haha: Act = { pose: 'play', over: LAUGH, ha: true };
const look: Act = { pose: 'sit', over: { mouth: 0 } };
const lookBlink: Act = { pose: 'sit', over: { ...BLINK, mouth: 0 } };

/**
 * What the three do, beat by beat, over and over: they play on their phones, one gets the other, everybody
 * cracks up, they look up at the screen for a moment, and the phones come out again.
 */
export const SCRIPT: readonly (readonly [Act, Act, Act])[] = [
  [play, look, play],
  [play, look, blink],
  [play, play, play],
  [blink, play, play],
  [play, play, play],
  [play, blink, smirk],
  [oops, play, smirk],
  [oops, smile, grin],
  [oops, hehe, haha],
  [hehe, hehe, grin],
  [haha, grin, hehe],
  [grin, hehe, grin],
  [hehe, grin, haha],
  [grin, hehe, grin],
  [smile, smile, smile],
  [look, smile, smile],
  [look, look, lookBlink],
  [lookBlink, look, look],
  [play, look, look],
  [play, lookBlink, play],
  [play, play, play],
  [smirk, play, blink],
  [smirk, play, oops],
  [grin, smile, oops],
  [haha, hehe, oops],
  [grin, haha, hehe],
  [hehe, grin, haha],
  [smile, smile, smile],
];

/** Everybody laughing at once: you did something, or you are in. */
export const PARTY: readonly (readonly [Act, Act, Act])[] = [
  [haha, grin, hehe],
  [grin, hehe, haha],
  [hehe, grin, grin],
];
const PARTY_BEATS = 5;

/** You, in the seat: laughing at your own phone once you are in, grinning along with the others before that. */
export function yoursAt(beat: number, happy: boolean, party: boolean): Act {
  if (party) return beat % 4 < 2 ? hehe : grin;
  if (happy) return { pose: 'sit', over: GRIN };
  return beat % 12 === 0 ? { pose: 'sit', over: BLINK } : { pose: 'sit' };
}

// One beat for everything that keeps time with the lounge (the line under it says what is on the screen). It
// counts while the page is looked at and motion is welcome; otherwise it stays on the still frame.
let beatNow = STILL;
let halt: (() => void) | null = null;
const listeners = new Set<() => void>();

function keepTime(): () => void {
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = (): void => {
    beatNow += 1;
    listeners.forEach((changed) => changed());
  };
  const settle = (): void => {
    clearInterval(timer);
    if (calm.matches) {
      beatNow = STILL;
      listeners.forEach((changed) => changed());
    } else if (!document.hidden) timer = setInterval(tick, BEAT_MS);
  };
  settle();
  calm.addEventListener('change', settle);
  document.addEventListener('visibilitychange', settle);
  return () => {
    clearInterval(timer);
    calm.removeEventListener('change', settle);
    document.removeEventListener('visibilitychange', settle);
  };
}

function watch(changed: () => void): () => void {
  listeners.add(changed);
  halt ??= keepTime();
  return () => {
    listeners.delete(changed);
    if (listeners.size > 0) return;
    halt?.();
    halt = null;
    beatNow = STILL;
  };
}

export const useBeat = (): number => useSyncExternalStore(watch, () => beatNow, () => STILL);

/** Who is in the seat that was kept for you: no one, somebody without a name yet, or you. */
export type Seat = 'open' | 'nobody' | { readonly look: string };

/** What there is to flip through: Afterclass itself, Quad, the daily where it is on, and a room. */
export type Show = 'sign' | 'quad' | 'daily' | 'room';
export const showsFor = (daily: boolean): readonly Show[] => (daily ? ['sign', 'quad', 'daily', 'room'] : ['sign', 'quad', 'room']);
/** How long a show is on, the beat of snow it comes in with counted. */
export const SHOW_BEATS = 10;

/** Which show is on at a beat, how far into it we are, and how many times the screen has been all the way round. */
export function showAt(beat: number, shows: readonly Show[]): { readonly show: Show; readonly into: number; readonly round: number } {
  const since = Math.max(0, beat - STILL);
  const n = Math.floor(since / SHOW_BEATS);
  return { show: shows[n % shows.length]!, into: since % SHOW_BEATS, round: Math.floor(n / shows.length) };
}

/** What is on the wall: the shows by turns, Afterclass alone, or your room with what you put in it. */
export type Channel = { readonly on: 'shows'; readonly shows: readonly Show[] } | { readonly on: 'sign' } | { readonly on: 'room'; readonly look: string | null; readonly pieces: readonly Piece[] };

/** The word on the frame of the screen. */
export const LABEL: Readonly<Record<Show, string>> = { sign: 'Afterclass', quad: 'Quad', daily: 'Daily', room: 'Your room' };

/** How many pixels land on a board in a beat: the whole picture is up before the channel turns. */
const PACE = 14;
/** How much is there this far into a show: pixels on Quad's board, pieces in the room. */
export const placedBy = (picture: number, into: number): number => Math.min(pixelsOf(picture), 12 + into * PACE);
export const piecesBy = (into: number): readonly Piece[] => PIECE_KEYS.slice(0, Math.floor(into / 2));
/** The beat the daily's answer comes back on. */
export const SCORED = 6;

function Showing({ show, into, round, beat, you }: { readonly show: Show; readonly into: number; readonly round: number; readonly beat: number; readonly you: string | null }): ReactElement {
  // Every turn of the dial but the first goes through a beat of snow.
  if (into === 0 && beat !== STILL) return <Snow beat={beat} />;
  if (show === 'quad') {
    const picture = round % PICTURES.length;
    return <Board picture={picture} placed={placedBy(picture, into)} />;
  }
  if (show === 'daily') return <DailyScreen score={into < SCORED ? null : 100} />;
  // Your room, filling up: nobody is in it until somebody is in your seat.
  if (show === 'room') return <DormScreen look={you} pieces={piecesBy(into)} />;
  return <SignScreen beat={beat} />;
}

export interface LoungeProps {
  readonly channel: Channel;
  readonly seat: Seat;
  /** Go up to the seat: what is being typed decides who is in it. */
  readonly near?: boolean;
  /** Each new number gets a laugh out of everybody. */
  readonly cheer?: number;
  /** You are in: your phone is out too, nobody stops laughing, and paper falls. */
  readonly party?: boolean;
}

export function Lounge({ channel, seat, near = false, cheer = 0, party = false }: LoungeProps): ReactElement {
  const beat = useBeat();
  // The beat the last laugh began on, noted as it is drawn so nobody is a beat late.
  const [since, setSince] = useState({ cheer, beat: -PARTY_BEATS });
  if (since.cheer !== cheer) setSince({ cheer, beat });
  const happy = party || (cheer > 0 && beat - since.beat < PARTY_BEATS);
  const acts = happy ? PARTY[beat % PARTY.length]! : SCRIPT[beat % SCRIPT.length]!;
  const places = [SEATS[0], SEATS[1], SEATS[3]] as const;
  const you = typeof seat === 'object' ? seat.look : null;
  const yours = yoursAt(beat, happy, party);
  // Whoever has just sat down, or just changed, sinks into the cushion.
  const mine = seat === 'open' ? '' : (you ?? 'nobody');
  const now = channel.on === 'shows' ? showAt(beat, channel.shows) : null;

  return (
    <div className="lg" aria-hidden="true" {...(near ? { 'data-near': '' } : {})}>
      <svg className="lg-world" viewBox={`${WORLD.left} ${WORLD.top} ${WORLD.width} ${WORLD.height}`} shapeRendering="crispEdges" focusable="false">
        <g className="lg-camera">
          <Stage
            label={now ? LABEL[now.show] : channel.on === 'room' ? '' : LABEL.sign}
            odd={beat % 2 === 1}
            screen={now ? <Showing {...now} beat={beat} you={you} /> : channel.on === 'room' ? <DormScreen look={channel.look} pieces={channel.pieces} /> : <SignScreen beat={beat} />}
          >
            {acts.map((act, i) => (
              <Person key={i} look={FRIENDS[i]!} x={places[i]!} y={FACE_Y} r={12} pose={act.pose} over={act.over} />
            ))}
            {seat === 'open' ? (
              <Arrow up={beat % 2 === 0} />
            ) : (
              <g key={mine} className="lg-land" data-who={mine}>
                {you ? <Person look={you} x={YOURS} y={FACE_Y} r={12} pose={yours.pose} over={yours.over} /> : <NobodySitting x={YOURS} y={FACE_Y} />}
              </g>
            )}
            {near ? null : acts.map((act, i) => (act.ha ? <Ha key={i} x={i === 2 ? HA_AT : -HA_AT} y={FACE_Y - 22 - (beat % 2) * 2} tilt={i === 2 ? 12 : -12} /> : null))}
            {party ? <Confetti beat={beat} /> : null}
          </Stage>
        </g>
      </svg>
    </div>
  );
}
