// apps/web — Last Bus under a thumb, and in words (docs/LAST_BUS.md): how a drag becomes a shove, what the run
// wants now, and what just happened said where it happened. The game's own page and its round in the feed
// (round-bus.ts) both play by it. No React and no page in it.
import { bus } from '@quad/core';
import type { SceneEvent } from './bus-scene';

/** The bus whose letters are on the sign: one that runs there at night, or the first there is. */
export const busFor = (buses: readonly string[] | undefined): string | null => buses?.find((b) => b === 'LX') ?? buses?.[0] ?? null;

/** A drag this long shoves as hard as a shove goes, and goes at once: nobody has to let go first. */
export const FULL_PX = 84;
/** A press that moved less than this was a tap. */
export const TAP_PX = 12;

/** A drag in screen pixels as the rules take it: which way, and how hard up to 99. */
export function shoveOf(dx: number, dy: number): readonly [number, number] {
  const len = Math.hypot(dx, dy) || 1;
  const k = Math.max(bus.SWIPE_MIN + 2, Math.min(1, len / FULL_PX) * 99) / len;
  return [Math.round(dx * k), Math.round(dy * k)];
}

/** What happened, in the fewest words, where it happened. One shove of one student says nothing: it can be seen. */
export function said({ fx }: SceneEvent, s: bus.State): { readonly text: string; readonly tone: 'good' | 'bad' | 'plain' } | null {
  if (fx.t === 'fall') {
    if (s.rage || (fx.link < 2 && Math.abs(fx.points) < bus.PTS.athlete) || fx.points === 0) return null;
    return fx.points < 0 ? { text: String(fx.points), tone: 'bad' } : { text: fx.link > 2 ? `×${fx.link}` : `+${fx.points}`, tone: fx.link > 2 || fx.points >= bus.PTS.prof ? 'good' : 'plain' };
  }
  if (fx.t === 'gasp') return { text: 'That was your professor', tone: 'good' };
  if (fx.t === 'back') return { text: 'Nope', tone: 'bad' };
  if (fx.t === 'slip') return { text: bus.stopOf(s).quirks.includes('rain') ? 'Splash' : 'Coffee', tone: 'bad' };
  if (fx.t === 'hit') return { text: 'Scooter', tone: 'bad' };
  return null;
}

/** What to do, by the name the stage carries in `data-cue`. One at a time. */
export const CUES: Readonly<Record<string, string>> = {
  shove: 'Swipe to shove', tap: 'Tap to squeeze in', full: 'Swipe to let it out', hold: 'Hold', wait: 'Keep holding', go: 'Let go', swing: 'Swipe left and right', charge: 'Tap tap tap',
};
/** What the run wants now, or null. */
export function cueOf(s: bus.State, shoved: boolean): string | null {
  const r = s.rage;
  if (r) {
    if (r.done) return null;
    return r.move !== 'scream' ? r.move : r.n < 0 ? 'hold' : r.n < bus.BREATH ? 'wait' : 'go';
  }
  if (s.phase !== 'board') return null;
  if (bus.atDoor(s) && bus.tapsLeft(s) > 0) return 'tap';
  return bus.canLetOut(s) ? 'full' : s.bus === 1 && !shoved ? 'shove' : null;
}
