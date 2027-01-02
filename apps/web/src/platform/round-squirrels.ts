// apps/web — Squirrels on a card of the feed (docs/FEED.md §7.17): your tray and nobody else's, for twenty seconds.
// Tap the squirrels before they reach it.
import { rounds, runs, squirrels as sq } from '@quad/core';
import { TOP, type RoundStage, type StageInput } from './round-stage';
import { createLawn } from './squirrels-scene';

const TICKS = (rounds.LAWN_MS * runs.TPS) / 1000;
/** How good the computer at rest is: it gets most of them. */
const SKILL = 0.75;

export function open({ canvas, look, tells, act }: StageInput): RoundStage<rounds.Lawn> {
  let heard = false;
  const scene = createLawn(canvas, {
    ...look,
    onEvent: (e) => {
      const to = heard ? tells() : null;
      if (!to) return;
      if (e.t === 'word') to.word(e.text, e.tone, e.x, e.y);
      else if (e.t === 'acorn') to.word('+1', 'good', e.x, e.y);
      else if (e.t === 'thump') to.feel('tap');
      else if (e.t === 'bitten') to.feel('wrong');
    },
  });
  const tapsNow = (s: rounds.Lawn): number[] =>
    sq.bot(s.g, 0, SKILL, s.g.at, rounds.lawnAt(s.ticks + 1)).flatMap((did) => (did.t === 'tap' ? [did.id] : []));
  return {
    rules: rounds.SQUIRRELS, lead: 3 * runs.TPS,
    bot: (s) => tapsNow(s).map((id) => [id]),
    frame: (state, now, live) => {
      heard = live;
      scene.frame({ now, state: state.g, seat: 0, mode: 'play', aim: null, placing: null, pad: null, party: false, top: TOP, bottom: 0 });
    },
    cue: (s) => (s.g.sides[0].tapped < 3 ? rounds.ROUND_WORDS.squirrels.cue : ''),
    count: (s) => s.g.sides[0].tapped,
    left: (s) => Math.max(0, 1 - s.ticks / TICKS),
    held: () => undefined,
    down: (_s, at) => {
      const id = scene.pick(at.x, at.y);
      if (id !== null) act([id]);
    },
    move: () => undefined,
    up: () => undefined,
    key: (s, { code, down }) => {
      if (code !== 'Space') return false;
      // With no pointer, Space gets the one that is soonest at the tray, and never the student in a hoodie.
      const next = down ? s.g.squirrels.filter((q) => q.field === 0 && !q.out && q.bornAt <= s.g.at && q.kind !== 'hoodie').sort((a, b) => a.hitAt - b.hitAt)[0] : undefined;
      if (next) act([next.id]);
      return true;
    },
    fresh: () => undefined,
    dispose: () => scene.dispose(),
  };
}
