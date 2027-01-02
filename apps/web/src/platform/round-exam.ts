// apps/web — Eyes Down on a card of the feed (docs/FEED.md §7.17): the last seconds of a quiz. Hold either side to
// read a friend's paper, and let go before somebody looks.
import { exam, rounds, runs } from '@quad/core';
import { createHall } from './exam-scene';
import { TOP, type RoundStage, type StageInput } from './round-stage';

const { DO } = exam;
/** The clock of the quiz when the round begins. */
const ENDS = exam.paperOf(rounds.EXAM.start(1)).ticks;

export function open({ canvas, look, tells, act }: StageInput): RoundStage<exam.State> {
  const scene = createHall(canvas, look);
  let heard: exam.Fx | undefined;
  let run: exam.State | null = null;
  let finger: number | null = null;
  let peeked = false;
  /** What happened since the last frame, said over the desk it happened at. */
  const hear = (s: exam.State): void => {
    if (s !== run) heard = undefined;
    run = s;
    const news = s.fx.slice(heard ? s.fx.lastIndexOf(heard) + 1 : 0);
    heard = s.fx[s.fx.length - 1];
    const to = tells();
    if (!to) return;
    const say = (text: string, tone: 'good' | 'bad'): void => to.word(text, tone, canvas.clientWidth / 2, canvas.clientHeight * 0.52);
    for (const e of news) {
      if (e.t === 'peek' || e.t === 'clean') {
        peeked = true;
        say(`+${e.n}`, 'good');
        to.feel(e.t === 'clean' ? 'mark' : 'right');
      } else if (e.t === 'missed') say('Covered', 'bad');
      else if (e.t === 'rush') say('Double', 'good');
      else if (e.t === 'seen' || e.t === 'stand' || e.t === 'caught' || e.t === 'face') to.feel('wrong');
    }
  };
  const up = (s: exam.State): void => {
    if (s.act !== 'none') act([DO.up]);
  };
  return {
    rules: rounds.EXAM, lead: 3 * runs.TPS,
    bot: (s) => {
      const did = exam.bot(s);
      return did ? [did] : [];
    },
    frame: (state, now, live) => {
      if (live) hear(state);
      scene.frame({ now, state, top: TOP, bottom: 0, still: look.reduced && !live, target: null });
    },
    cue: (s) => (s.act !== 'none' && exam.shadow(s) > 0 ? 'Let go!' : s.act === 'none' && !peeked ? rounds.ROUND_WORDS.exam.cue : ''),
    count: (s) => s.points,
    left: (s) => Math.max(0, Math.min(1, (ENDS - s.t) / rounds.EXAM_TICKS)),
    held: () => undefined,
    down: (_s, at) => {
      if (finger !== null) return;
      if (act([DO.peek, at.x < canvas.clientWidth / 2 ? 0 : 1])) finger = at.id;
    },
    move: () => undefined,
    up: (s, at) => {
      if (finger !== at.id) return;
      finger = null;
      up(s);
    },
    key: (s, { code, down }) => {
      const side = code === 'ArrowLeft' || code === 'KeyA' ? 0 : code === 'ArrowRight' || code === 'KeyD' ? 1 : null;
      if (side === null) return false;
      if (down) act([DO.peek, side]);
      else up(s);
      return true;
    },
    fresh: () => {
      finger = null;
      peeked = false;
    },
    dispose: () => scene.dispose(),
  };
}
