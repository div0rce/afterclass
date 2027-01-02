// apps/web — a game on a card of the feed (docs/FEED.md §7.17): the drawing each game already has, a hand
// that fits it, and a computer to play it while nobody does. A stage knows nothing of the card it is on.
// It is built once a visit and carried from card to card (round-pool.ts), because building one is slow and a
// browser draws only so many at a time.
import type { rounds, runs } from '@quad/core';

/** A finger or a mouse, in the canvas's own CSS pixels. */
export interface Touch {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

/** What the card hears from a round being played. */
export interface Tells {
  /** A word where it happened. */
  readonly word: (text: string, tone: 'good' | 'bad' | 'plain', x: number, y: number) => void;
  readonly feel: (kind: 'turn' | 'tap' | 'right' | 'wrong' | 'mark') => void;
}

export interface StageLook {
  /** The campus's color, and a bus it knows. */
  readonly campus: string;
  readonly bus: string | null;
  readonly reduced: boolean;
}

/** One game's stage. `S` is its round's state; where a stage is handled as any game's, it is unknown. */
export interface RoundStage<S = unknown> {
  readonly rules: runs.RunRules<S>;
  /** What a passable player would do now: what a card at rest is played by. */
  readonly bot: (state: S) => readonly (readonly number[])[];
  /** Ticks into a round before a card at rest shows it: long enough for something to be going on. */
  readonly lead: number;
  /** Draw it. `live`: somebody is playing, so it may be heard. */
  readonly frame: (state: S, now: number, live: boolean) => void;
  /** The thing to do now, or '' when there is nothing to say. */
  readonly cue: (state: S) => string;
  /** The number so far, and how much of the time is left, 0 to 1. */
  readonly count: (state: S) => number;
  readonly left: (state: S) => number;
  /** Once a frame while somebody plays, before the round is stepped: what is held down goes on counting. */
  readonly held: (state: S, now: number) => void;
  readonly down: (state: S, at: Touch) => void;
  readonly move: (state: S, at: Touch) => void;
  /** `dropped`: the finger was taken away, not lifted. */
  readonly up: (state: S, at: Touch, dropped: boolean) => void;
  /** A key of the keyboard. True: it was the round's. */
  readonly key: (state: S, key: { readonly code: string; readonly down: boolean }) => boolean;
  /** A new hand: nothing is held, and nothing was learned. Said before a round begins and after it ends. */
  readonly fresh: () => void;
  readonly dispose: () => void;
}

/** What a stage is opened with: where it draws, how it looks, what it tells and how it acts. */
export interface StageInput {
  readonly canvas: HTMLCanvasElement;
  readonly look: StageLook;
  /** Whoever has the stage now. Read at the moment something happens, because it is handed on. */
  readonly tells: () => Tells | null;
  /** Do this in the round being played. False: the moment does not allow it. */
  readonly act: (nums: readonly number[]) => boolean;
}

/** CSS pixels at the top of the canvas that the count covers (`.rd-top` in round.css). */
export const TOP = 52;

/** Each game's stage, fetched when a card first needs it. */
const LOAD: Readonly<Record<rounds.RoundGame, (input: StageInput) => Promise<RoundStage>>> = {
  bus: async (input) => (await import('./round-bus')).open(input) as unknown as RoundStage,
  squirrels: async (input) => (await import('./round-squirrels')).open(input) as unknown as RoundStage,
  sandwich: async (input) => (await (await import('./round-sandwich')).open(input)) as unknown as RoundStage,
  exam: async (input) => (await import('./round-exam')).open(input) as unknown as RoundStage,
  deadline: async (input) => (await import('./round-deadline')).open(input) as unknown as RoundStage,
};
export const openStage = (game: rounds.RoundGame, input: StageInput): Promise<RoundStage> => LOAD[game](input);
