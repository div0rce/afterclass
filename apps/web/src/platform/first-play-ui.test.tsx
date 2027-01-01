// What a first play shows (first-play-ui.tsx): one line and a way out, one key at the end, and the mark that keeps it to once.
// Where the note stands on a real screen is the browser suites' and the look check's.
import { createRef } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Coach, type Lesson } from './first-play';
import { CoachMark, ReplayKey, playedOn, spotOf } from './first-play-ui';

const lesson: Lesson<{ n: number }> = {
  game: 'toy',
  version: 2,
  steps: [
    { id: 'one', say: 'Press the key', until: (s) => s.n > 0 },
    { id: 'two', say: 'Watch this', ms: 0 },
  ],
};
const none = (): void => undefined;
const draw = (coach: Coach<{ n: number }>, last?: string): string =>
  renderToStaticMarkup(<CoachMark coach={coach} state={null} stage={createRef()} {...(last ? { last } : {})} onPlay={none} onSkip={none} />);

describe('the coach on the stage', () => {
  it('says one line with a way out, and ends on the key that starts a round', () => {
    const coach = new Coach(lesson);
    expect(draw(coach)).toMatch(/data-step="one".*Practice.*role="status">Press the key<.*>Skip</);
    coach.see({ n: 1 }, 0);
    expect(draw(coach)).toContain('Watch this');
    coach.see({ n: 1 }, 1);
    expect(draw(coach)).toMatch(/data-step="end".*Practice.*class="fp-play">Play</);
    expect(draw(coach)).not.toMatch(/Skip|role="status"/);
    expect(draw(coach, 'Find a match')).toContain('>Find a match<');
  });
  it('stands over what is low on the stage and under what is high, with its tail on the middle of it', () => {
    const stage = { clientWidth: 400, clientHeight: 800 };
    expect(spotOf(stage, { x: 320, top: 700, bottom: 740 })).toEqual({ side: 'over', y: 100, tail: 0.8 });
    expect(spotOf(stage, { x: 100, top: 40, bottom: 90 })).toEqual({ side: 'under', y: 90, tail: 0.25 });
  });
  it('can be played again from the corner', () => {
    expect(renderToStaticMarkup(<ReplayKey title="How to play" onReplay={none} />)).toMatch(/ht-key--corner" aria-label="How to play"/);
  });
});

describe('once', () => {
  afterEach(() => vi.unstubAllGlobals());
  const storage = (getItem: (key: string) => string | null): void => vi.stubGlobal('window', { localStorage: { getItem } });
  it('goes by the mark a how-to leaves', () => {
    storage((key) => (key === 'ac.how.toy.2' ? '1' : null));
    expect([playedOn('ac.how.toy.2'), playedOn('ac.how.toy.3')]).toEqual([true, false]);
  });
  it('asks nobody again and again where nothing can be remembered', () => {
    storage(() => {
      throw new Error('blocked');
    });
    expect(playedOn('ac.how.toy.2')).toBe(true);
  });
});
