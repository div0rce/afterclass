// apps/web — Drunk Deadline on a card of the feed (docs/FEED.md §7.17): the last half minute. Find the page, drop
// the file in, submit, with the same two hands as the game itself (deadline-hands.ts).
import { deadline as dl, rounds, runs } from '@quad/core';
import { cueOf, KEYS, LET_GO, reach, type Aim, type Held } from './deadline-hands';
import { createDesk } from './deadline-scene';
import type { RoundStage, StageInput, Touch } from './round-stage';

const rest = (): [Aim, Aim] => [{ x: 200, y: 1000, on: false }, { x: 600, y: 1000, on: false }];

export function open({ canvas, look, tells, act }: StageInput): RoundStage<dl.State> {
  let heard = false;
  const pointers = new Map<number, Held>();
  const keys = new Set<string>();
  let aim = rest();
  let last = 0;
  const scene = createDesk(canvas, {
    reduced: look.reduced,
    onEvent: (e) => {
      const to = heard ? tells() : null;
      if (!to) return;
      if (e.t === 'grab' || e.t === 'catch' || e.t === 'lift' || e.t === 'key') to.feel('tap');
      else if (e.t === 'slap') to.feel('turn');
      else if (e.t === 'step' || e.t === 'wake') to.feel('right');
      else if (e.t === 'face' || e.t === 'wrong' || e.t === 'missed') to.feel('wrong');
      else if (e.t === 'sent') to.feel('mark');
    },
  });
  const spot = (at: Touch): readonly [number, number] => {
    const [x, y] = scene.toDesk(at.x, at.y);
    return [Math.round(Math.max(0, Math.min(dl.WIDE, x))), Math.round(Math.max(0, Math.min(dl.DEEP, y)))];
  };
  return {
    rules: rounds.DEADLINE, lead: 2 * runs.TPS,
    bot: (s) => dl.bot(s),
    frame: (state, now, live) => {
      heard = live;
      scene.frame({ now, state, mode: 'play' });
    },
    cue: cueOf,
    count: (s) => dl.score(s),
    left: (s) => (s.phase === 'play' ? Math.max(0, Math.min(1, (s.limit - s.t) / rounds.DESK_TICKS)) : 0),
    held: (_s, now) => {
      reach({ act }, pointers.values(), keys, aim, Math.min(0.1, (now - last) / 1000));
      last = now;
    },
    down: (s, at) => {
      const [x, y] = spot(at);
      const [dx, dy] = [x - dl.headX(s), y - dl.headY(s)];
      const r = s.asleep ? dl.HEAD_R + 40 : 130;
      if ((s.asleep || s.drop > 28) && dx * dx + dy * dy < r * r) {
        act([2]);
        return;
      }
      const mine: 0 | 1 = x < dl.WIDE / 2 ? 0 : 1;
      const busy = [...pointers.values()].map((p) => p.hand);
      const hand = busy.includes(mine) ? ((1 - mine) as 0 | 1) : mine;
      if (busy.includes(hand)) return;
      pointers.set(at.id, { hand, x, y });
      act([0, hand, x, y]);
    },
    move: (_s, at) => {
      const p = pointers.get(at.id);
      if (p) [p.x, p.y] = spot(at);
    },
    up: (_s, at) => {
      const p = pointers.get(at.id);
      if (!p) return;
      pointers.delete(at.id);
      act([1, p.hand]);
    },
    key: (_s, { code, down }) => {
      if (code === 'Space') {
        if (down) act([2]);
        return true;
      }
      const off = LET_GO[code];
      if (off !== undefined) {
        if (down) {
          aim[off].on = false;
          act([1, off]);
        }
        return true;
      }
      if (!KEYS[code]) return false;
      if (down) keys.add(code);
      else keys.delete(code);
      return true;
    },
    fresh: () => {
      pointers.clear();
      keys.clear();
      aim = rest();
      last = performance.now();
    },
    dispose: () => scene.dispose(),
  };
}
