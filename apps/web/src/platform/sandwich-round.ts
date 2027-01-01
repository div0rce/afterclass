// apps/web — what the Fat Sandwich page and the iPhone app's own screen both say, sound and work out about a run
// (docs/SANDWICH.md §8). No React and no page in it: the app runs it as it is (sandwich-native.ts).
import type { runs } from '@quad/core';
import * as sw from '@quad/sandwich';
import type { Note } from './feed-juice';

/** The moment of the lobby's run shown to a player who asked for less motion. */
export const HELD_TICKS = 21 * sw.TPS;
/** How long the finished counter is left to be looked at, top buns and all. */
export const LOOK_MS = 1_500;
export const WORD: Readonly<Record<sw.Prize, string>> = { press: 'Press', giant: 'Giant', rush: 'Rush' };
export const LAST = sw.COOKS.length - 1;
export const { cookName } = sw;

/** What a sandwich says when something happens to it. */
export function saidOf({ t, n }: sw.Fx): string {
  switch (t) {
    case 'clean': return n > 1 ? `${n} in a row` : 'Dead center';
    case 'soaked': return 'Soaked up';
    case 'earned': return 'Prize!';
    case 'squash': return 'Squashed';
    case 'giant': return 'Giant!';
    case 'rush': return 'Rush! Clean counts 2';
    case 'miss': return 'Missed';
    case 'slip': return 'Slipped!';
    case 'splat': return 'Greased!';
    case 'blocked': return 'Blocked';
    case 'fell': return 'Timber!';
    default: return '';
  }
}

const note = (from: number, at: number, lasts: number, wave: OscillatorType, gain: number, to?: number): Note => ({ from, at, for: lasts, wave, gain, ...(to === undefined ? {} : { to }) });
/** A run climbs a scale: each clean drop in a row is a step higher. */
const SCALE = [440, 494, 554, 659, 740, 880, 988, 1109, 1319, 1480, 1760];
export function soundsOf({ t, n }: sw.Fx): readonly Note[] {
  switch (t) {
    case 'clean': {
      const f = SCALE[Math.min(SCALE.length, n) - 1] ?? 440;
      return [note(f, 0, 0.1, 'triangle', 0.1), note(f * 1.5, 0.06, 0.16, 'triangle', 0.08), note(110, 0, 0.08, 'sine', 0.12, 60)];
    }
    case 'land': return [note(150, 0, 0.09, 'triangle', 0.12, 60)];
    case 'squash': return [note(90, 0, 0.25, 'sine', 0.2, 40), note(1200, 0.1, 0.3, 'sawtooth', 0.012, 500)];
    case 'earned': case 'giant': case 'rush': return [523, 659, 784, 1047].map((f, i) => note(f, i * 0.07, 0.14, 'triangle', 0.08));
    case 'miss': return [note(240, 0, 0.22, 'triangle', 0.08, 80)];
    case 'slip': case 'splat': return [note(700, 0, 0.2, 'sawtooth', 0.035, 120)];
    case 'fell': return [0, 1, 2, 3].map((i) => note(190 - i * 30, i * 0.07, 0.12, 'triangle', 0.1, 50));
    case 'blocked': return [note(700, 0, 0.12, 'square', 0.03, 500)];
    case 'throw': return [note(300, 0, 0.2, 'triangle', 0.06, 900)];
    default: return [];
  }
}

/** Whether what happened is bad news for the sandwich it happened to. */
export const badNews = ({ t }: sw.Fx): boolean => t === 'miss' || t === 'slip' || t === 'fell' || t === 'splat';
/** What a player's own hand feels of it. */
export const feltOf = ({ t }: sw.Fx): 'tap' | 'right' | 'wrong' | null =>
  t === 'clean' ? 'tap' : t === 'earned' || t === 'squash' ? 'right' : t === 'splat' || t === 'slip' || t === 'fell' ? 'wrong' : null;
/** The bell. */
export const BELL: readonly Note[] = [note(440, 0, 0.2, 'triangle', 0.12), note(330, 0.22, 0.35, 'triangle', 0.12)];
/** The other sandwich is heard from further off. */
export const faint = (notes: readonly Note[]): readonly Note[] => notes.map((one) => ({ ...one, gain: one.gain * 0.27 }));

/** How a finished run stands against the best before it, in words: what the next one has to do. */
export function nearOf(score: number, before: number | null): string {
  if (before === null) return 'Your first one';
  if (score > before) return `New best, by ${score - before}`;
  return score === before ? 'Your best, again' : `${before - score} short of your best`;
}

/** The special of a day, in words: what the lobby says under the game's name. */
export const todays = (day: string): { readonly name: string; readonly line: string } | null => {
  const special = sw.specialOf(day);
  return special && sw.SPECIALS[special];
};

/** What the lobby says of the month's ladder. */
export const monthOf = (beaten: number): { readonly title: string; readonly line: string } =>
  beaten > LAST ? { title: `Beat ${cookName(beaten)}`, line: `All ${sw.COOKS.length} cooks beaten. The Owner wants a rematch.` } : { title: `Beat ${cookName(beaten)}`, line: `${beaten} of ${sw.COOKS.length} cooks beaten this month` };

/** What the end of a run says, apart from the two counts. */
export interface Verdict {
  readonly how: 'won' | 'even' | 'lost';
  readonly title: string;
  readonly near: string;
  readonly next: string;
  readonly key: string;
}
export function verdictOf(run: { readonly counts: readonly [number, number]; readonly rung: number; readonly practice: boolean; readonly done: runs.RunDone | null; readonly sending: boolean; readonly problem: string }): Verdict {
  const [mine, theirs] = run.counts;
  const how = mine > theirs ? 'won' : mine === theirs ? 'even' : 'lost';
  return {
    how,
    title: how === 'won' ? 'You win' : how === 'even' ? 'Dead even' : 'Lost lunch',
    near: run.practice ? 'Practice. It counts nowhere.' : run.done ? nearOf(run.done.score, run.done.before) : run.sending ? 'Counting the layers…' : run.problem,
    next: how === 'won' ? (run.rung < LAST ? `${cookName(run.rung + 1)} is next` : 'The Owner wants a rematch') : `${theirs - mine + 1} more beats ${cookName(run.rung)}`,
    key: how !== 'won' ? 'Again' : run.rung < LAST ? 'Next cook' : 'Rematch',
  };
}

/** Two computers stacking against each other, for the counter behind the lobby. It starts over when it ends. */
export function attract(): (now: number) => sw.State {
  let seed = 7;
  let state = sw.start(seed, 3, true);
  let last: number | null = null;
  let owed = 0;
  let rest = 0;
  return (now) => {
    // A tab left in the background comes back to where it was, not to a minute of catching up.
    owed += last === null ? 0 : Math.min(100, Math.max(0, now - last));
    last = now;
    for (; owed >= 1000 / sw.TPS; owed -= 1000 / sw.TPS) {
      if (!sw.over(state)) sw.step(state);
      else if ((rest += 1) > 3 * sw.TPS) {
        seed += 1;
        rest = 0;
        state = sw.start(seed, 3, true);
      }
    }
    return state;
  };
}
