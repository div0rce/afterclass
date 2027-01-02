// apps/web — Fat Sandwich on a card of the feed (docs/FEED.md §7.17): twenty seconds, one cook, and a tap drops.
import { rounds } from '@quad/core';
import * as sw from '@quad/sandwich';
import type { RoundStage, StageInput } from './round-stage';
import { badNews, feltOf, saidOf } from './sandwich-round';
import { createKitchen, loadFood } from './sandwich-scene';

export async function open({ canvas, look, tells, act }: StageInput): Promise<RoundStage<sw.State>> {
  const food = await loadFood();
  let heard = false;
  const scene = createKitchen(canvas, food, {
    reduced: look.reduced,
    onEvent: (fx) => {
      const to = heard ? tells() : null;
      // The cook on the other side is seen and not heard.
      if (!to || fx.seat !== 0) return;
      const text = saidOf(fx);
      if (text) to.word(text, badNews(fx) ? 'bad' : 'good', canvas.clientWidth * 0.28, canvas.clientHeight * 0.34);
      const felt = feltOf(fx);
      if (felt) to.feel(felt);
    },
  });
  return {
    rules: sw.ROUND, lead: 5 * sw.TPS,
    bot: (s) => {
      const did = sw.aimed(s);
      return did ? [did] : [];
    },
    frame: (state, now, live) => {
      heard = live;
      scene.frame(state, now);
    },
    cue: (s) => (sw.count(s.sides[0]) < 2 ? rounds.ROUND_WORDS.sandwich.cue : ''),
    count: (s) => sw.count(s.sides[0]),
    left: (s) => Math.max(0, Math.min(1, s.left / sw.ROUND_SECONDS)),
    held: () => undefined,
    down: () => void act(sw.DROP),
    move: () => undefined,
    up: () => undefined,
    key: (_s, { code, down }) => {
      if (code !== 'Space') return false;
      if (down) act(sw.DROP);
      return true;
    },
    fresh: () => undefined,
    dispose: () => scene.dispose(),
  };
}
