// apps/web — Last Bus on a card of the feed (docs/FEED.md §7.17): one stop, one bus. Swipe to shove, tap to
// squeeze in, and the same hands as the game itself (bus-hands.ts).
import { bus, rounds, runs } from '@quad/core';
import { CUES, cueOf, FULL_PX, said, shoveOf, TAP_PX } from './bus-hands';
import { createStop } from './bus-scene';
import { TOP, type RoundStage, type StageInput } from './round-stage';

/** A shove asked for a moment too soon is kept this long and goes as soon as it can. */
const KEEP_MS = 260;
const KEYS: Readonly<Record<string, readonly [number, number]>> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], KeyW: [0, -1], KeyS: [0, 1], KeyA: [-1, 0], KeyD: [1, 0] };

export function open({ canvas, look, tells, act }: StageInput): RoundStage<bus.State> {
  let drawn: bus.State | null = null;
  let heard = false;
  let shoved = false;
  let pull: { id: number; x: number; y: number; spent: boolean } | null = null;
  let aim: { x: number; y: number } | null = null;
  let wanted: { nums: readonly number[]; until: number } | null = null;
  const scene = createStop(canvas, {
    ...look, route: look.bus,
    onEvent: (e) => {
      const to = heard ? tells() : null;
      if (!to || !drawn) return;
      const word = said(e, drawn);
      if (word) to.word(word.text, word.tone, e.x, e.y);
      const { fx } = e;
      if (fx.t === 'shove') to.feel('turn');
      else if (fx.t === 'fall') to.feel(fx.points < 0 ? 'wrong' : fx.link > 2 ? 'right' : 'tap');
      else if (fx.t === 'back' || fx.t === 'slip' || fx.t === 'hit') to.feel('wrong');
      else if (fx.t === 'squeeze' || fx.t === 'bump' || fx.t === 'step' || fx.t === 'honk') to.feel('tap');
      else if (fx.t === 'full' || fx.t === 'swing') to.feel('right');
      else if (fx.t === 'blast' || fx.t === 'on') to.feel('mark');
    },
  });
  const want = (nums: readonly number[]): void => {
    wanted = { nums, until: performance.now() + (nums.length ? KEEP_MS : 60) };
  };
  const screaming = (s: bus.State): boolean => s.rage?.move === 'scream' && !s.rage.done;
  return {
    rules: rounds.BUS, lead: 2 * runs.TPS,
    bot: (s) => {
      const did = bus.bot(s);
      return did ? [did] : [];
    },
    frame: (state, now, live) => {
      if (state !== drawn) scene.reset();
      drawn = state;
      heard = live;
      scene.frame({ now, state, top: TOP, bottom: 0, aim: live ? aim : null, still: look.reduced && !live });
    },
    cue: (s) => CUES[cueOf(s, shoved) ?? ''] ?? '',
    count: (s) => s.banked + (s.phase === 'board' || s.phase === 'rage' ? Math.max(0, s.points) : 0),
    left: (s) => (s.phase === 'board' || s.phase === 'rage' ? Math.max(0, 1 - s.t / bus.shutsAt(bus.stopOf(s))) : 0),
    held: (_s, now) => {
      if (!wanted) return;
      if (now > wanted.until) wanted = null;
      else if (act(wanted.nums)) {
        shoved ||= wanted.nums.length > 0;
        wanted = null;
      }
    },
    down: (s, at) => {
      if (pull) return;
      if (screaming(s)) act([1]);
      pull = { ...at, spent: false };
    },
    move: (s, at) => {
      if (!pull || pull.id !== at.id || screaming(s)) return;
      const [dx, dy] = [at.x - pull.x, at.y - pull.y];
      const len = Math.hypot(dx, dy);
      if (len >= FULL_PX) {
        want(shoveOf(dx, dy));
        // The thumb can stay down: the next shove is measured from here.
        pull = { ...at, spent: true };
        aim = null;
      } else aim = len > TAP_PX ? { x: dx / FULL_PX, y: dy / FULL_PX } : null;
    },
    up: (s, at, dropped) => {
      const from = pull;
      if (!from || from.id !== at.id) return;
      pull = null;
      aim = null;
      if (screaming(s)) act([2]);
      else if (!dropped) {
        const len = Math.hypot(at.x - from.x, at.y - from.y);
        if (len <= TAP_PX) {
          if (!from.spent) want([]);
        } else if (!from.spent || len > FULL_PX / 2) want(shoveOf(at.x - from.x, at.y - from.y));
      }
    },
    key: (s, { code, down }) => {
      const to = KEYS[code];
      if (!to && code !== 'Space') return false;
      if (screaming(s)) act([down ? 1 : 2]);
      else if (down) want(to ? [to[0] * 99, to[1] * 99] : []);
      return true;
    },
    fresh: () => {
      shoved = false;
      pull = null;
      aim = null;
      wanted = null;
    },
    dispose: () => scene.dispose(),
  };
}
