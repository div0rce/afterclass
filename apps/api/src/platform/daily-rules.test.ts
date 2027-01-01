// The daily game's rules (docs/DAILY.md §2–§3, @quad/core `daily`): how a typed answer is read, what an
// answer is worth, and the numbers the plan quotes for them.
import { describe, expect, it } from 'vitest';
import { daily } from '@quad/core';

const list = (...labels: Array<string | [string, ...string[]]>): daily.ListedAnswer[] =>
  labels.map((l, i) => (typeof l === 'string' ? { id: `a${i}`, label: l, aliases: [] } : { id: `a${i}`, label: l[0], aliases: l.slice(1) }));

describe('normalize', () => {
  it('drops case, accents, punctuation, a leading "the" and extra spaces', () => {
    expect(daily.normalize('  The   Yard! ')).toBe('yard');
    expect(daily.normalize('Café  Zío')).toBe('cafe zio');
    expect(daily.normalize('R&B')).toBe('r and b');
    expect(daily.normalize("Hansel 'n Griddle")).toBe('hansel n griddle');
    expect(daily.normalize('!!!')).toBe('');
  });
});

describe('matchAnswer', () => {
  const answers = list(['Hill Center', 'hill'], 'Busch Student Center', ['Science and Engineering Resource Center', 'SERC'], 'ARC', 'Route 18', 'Route 1');

  it('matches the name or an alias exactly, whatever the case and punctuation', () => {
    expect(daily.matchAnswer('hill center', answers)?.label).toBe('Hill Center');
    expect(daily.matchAnswer('HILL', answers)?.label).toBe('Hill Center');
    expect(daily.matchAnswer('serc', answers)?.label).toBe('Science and Engineering Resource Center');
    expect(daily.matchAnswer('the ARC', answers)?.label).toBe('ARC');
  });

  it('forgives one typo in a medium answer and two in a long one, and none in a short one', () => {
    expect(daily.matchAnswer('hill centr', answers)?.label).toBe('Hill Center');
    expect(daily.matchAnswer('busch studnet centre', answers)?.label).toBe('Busch Student Center');
    expect(daily.matchAnswer('arx', answers)).toBeNull();
    expect(daily.matchAnswer('hull', answers)).toBeNull();
  });

  it('never forgives a number', () => {
    expect(daily.matchAnswer('route 18', answers)?.label).toBe('Route 18');
    expect(daily.matchAnswer('route 8', answers)).toBeNull();
    expect(daily.matchAnswer('route 11', answers)).toBeNull();
  });

  it('matches nothing when a typo is as close to two listed answers', () => {
    const close = list('Brower', 'Bromer');
    expect(daily.matchAnswer('brover', close)).toBeNull();
    expect(daily.matchAnswer('brower', close)?.label).toBe('Brower');
  });

  it('matches nothing for an empty or unlisted answer', () => {
    expect(daily.matchAnswer('', answers)).toBeNull();
    expect(daily.matchAnswer('   ', answers)).toBeNull();
    expect(daily.matchAnswer('the moon', answers)).toBeNull();
  });
});

describe('editDistance', () => {
  it('counts a swap of neighbours as one edit and stops past the limit', () => {
    expect(daily.editDistance('center', 'cetner', 2)).toBe(1);
    expect(daily.editDistance('abc', 'abc', 2)).toBe(0);
    expect(daily.editDistance('abcdef', 'uvwxyz', 2)).toBe(3);
  });
});

describe('rarity points', () => {
  it('gives a unique answer 100 and an answer everyone gave 10', () => {
    expect(daily.rarityPoints(1, 150)).toBe(100);
    expect(daily.rarityPoints(150, 150)).toBe(10);
    expect(daily.rarityPoints(1, 15_000)).toBe(100);
    expect(daily.rarityPoints(15_000, 15_000)).toBe(10);
    expect(daily.rarityPoints(1, 1)).toBe(100);
  });

  it('gives the plan\'s worked numbers for 150 players', () => {
    expect(daily.rarityPoints(2, 150)).toBe(88);
    expect(daily.rarityPoints(10, 150)).toBe(59);
    expect(daily.rarityPoints(50, 150)).toBe(30);
  });

  it('never rises as more players give the answer, and stays between 10 and 100', () => {
    for (const players of [2, 3, 20, 150, 1000]) {
      let last = 101;
      for (let count = 1; count <= players; count++) {
        const points = daily.rarityPoints(count, players);
        expect(points).toBeGreaterThanOrEqual(daily.MIN_POINTS);
        expect(points).toBeLessThanOrEqual(daily.MAX_POINTS);
        expect(points).toBeLessThanOrEqual(last);
        last = points;
      }
    }
  });

  it('refuses a count that is not among the players', () => {
    expect(() => daily.rarityPoints(0, 10)).toThrow(RangeError);
    expect(() => daily.rarityPoints(11, 10)).toThrow(RangeError);
  });
});

describe('provisional points', () => {
  it('does not call the first answer of the morning unique', () => {
    // One player, one answer, a list of 12: settled alone it would be 100.
    const first = daily.provisionalPoints(1, 1, daily.expectedShare(12));
    expect(first).toBeLessThan(daily.MAX_POINTS);
    expect(first).toBeGreaterThan(daily.MIN_POINTS);
  });

  it('comes close to the settled score once many have played', () => {
    const settled = daily.rarityPoints(100, 2000);
    expect(Math.abs(daily.provisionalPoints(100, 2000, daily.expectedShare(12)) - settled)).toBeLessThanOrEqual(2);
  });

  it('stays between 10 and 100 whatever the expected share', () => {
    for (const q of [0, 0.01, 0.5, 1, 7]) {
      for (const [count, players] of [[1, 1], [1, 40], [40, 40]] as const) {
        const points = daily.provisionalPoints(count, players, q);
        expect(points).toBeGreaterThanOrEqual(daily.MIN_POINTS);
        expect(points).toBeLessThanOrEqual(daily.MAX_POINTS);
      }
    }
  });
});

describe('prompt quality', () => {
  it('measures eight equally common answers as 3 bits', () => {
    expect(daily.entropyBits([5, 5, 5, 5, 5, 5, 5, 5])).toBeCloseTo(3, 10);
    expect(daily.entropyBits([10])).toBe(0);
    expect(daily.entropyBits([])).toBe(0);
  });

  it('keeps a prompt that is spread wide with no answer dominating, and retires the rest', () => {
    expect(daily.keepPrompt({ entropyBits: 3.2, topShare: 0.25 })).toBe(true);
    expect(daily.keepPrompt({ entropyBits: 2.9, topShare: 0.25 })).toBe(false);
    expect(daily.keepPrompt({ entropyBits: 3.2, topShare: 0.4 })).toBe(false);
  });

  it('says nothing of a prompt until enough listed answers are in, then proves or retires it', () => {
    expect(daily.checkPrompt({ entropyBits: 3.2, topShare: 0.25, given: daily.KEEP_MIN_GIVEN - 1 })).toBe('thin');
    expect(daily.checkPrompt({ entropyBits: 0, topShare: 1, given: 0 })).toBe('thin');
    expect(daily.checkPrompt({ entropyBits: 3.2, topShare: 0.25, given: daily.KEEP_MIN_GIVEN })).toBe('proven');
    expect(daily.checkPrompt({ entropyBits: 2.9, topShare: 0.25, given: 500 })).toBe('retired');
    expect(daily.checkPrompt({ entropyBits: 3.4, topShare: 0.4, given: 500 })).toBe('retired');
  });

  it('checks each prompt of a settled day on the listed answers its counted players gave', () => {
    const play = (runId: string, promptId: string, answerId: string | null, counted = true) => ({ runId, promptId, answerId, counted });
    const plays = Array.from({ length: 40 }, (_, i) => [
      play(`r${i}`, 'wide', `a${i % 10}`), // ten answers, four players each: log2(10) bits, top 10%
      play(`r${i}`, 'narrow', i < 30 ? 'a0' : `a${i}`), // one answer took 75%
      play(`r${i}`, 'quiet', i < 12 ? `a${i}` : null), // 12 listed answers: too few to say
    ]).flat();
    // A load-test account's answers are scored and never counted toward the check.
    plays.push(play('load', 'wide', 'a0', false));
    const byId = new Map(daily.settleDay(plays).prompts.map((p) => [p.promptId, p]));
    expect(byId.get('wide')).toMatchObject({ players: 40, check: 'proven', topShare: 0.1 });
    expect(byId.get('wide')?.entropyBits).toBeCloseTo(Math.log2(10), 10);
    expect(byId.get('narrow')).toMatchObject({ check: 'retired', topShare: 0.75 });
    expect(byId.get('quiet')).toMatchObject({ players: 40, check: 'thin' });
  });

  it('turns a prompt back into a draft with every answer and spelling, and the draft is valid', () => {
    const answers = Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, label: `Hall ${i}`, aliases: i === 0 ? ['h0', 'zero hall'] : [] }));
    const draft = daily.asDraft({ kind: 'opinion', text: 'Best hall on campus', answers });
    expect(draft).toEqual({ kind: 'opinion', text: 'Best hall on campus', answers: [{ label: 'Hall 0', aliases: ['h0', 'zero hall'] }, ...answers.slice(1).map((a) => ({ label: a.label }))] });
    expect(daily.draftProblem(draft)).toBeNull();
    expect(JSON.stringify(draft)).not.toContain('"id"');
  });
});

describe('tickets, squares and the share text', () => {
  it('pays the score in proportion, up to the most', () => {
    expect(daily.scoreTickets(500, 20)).toBe(20);
    expect(daily.scoreTickets(250, 20)).toBe(10);
    expect(daily.scoreTickets(0, 20)).toBe(0);
    expect(daily.scoreTickets(24, 20)).toBe(0);
    expect(daily.scoreTickets(9999, 20)).toBe(20);
  });

  it('colors a tile by the same steps the shared squares use', () => {
    expect([0, 1, 39, 40, 69, 70, 89, 90, 100].map(daily.tier)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect([0, 20, 40, 70, 90].map(daily.square)).toEqual(['⬛', '🟨', '🟩', '🟦', '🟪']);
  });

  it('takes an operator clock only when it is a whole number of seconds in range', () => {
    expect(daily.SECONDS_PER_PROMPT).toBe(10);
    expect([5, 10, 20, 60].map(daily.lowSeconds)).toEqual([2, 3, 6, 18]);
    expect([5, 15, 60].map(daily.promptSeconds)).toEqual([5, 15, 60]);
    expect([undefined, null, '15', 4, 61, 12.5, Number.NaN].map(daily.promptSeconds)).toEqual(Array(7).fill(10));
  });

  it('shares squares, the score and the placing, and never an answer', () => {
    const text = daily.shareText({ dayLabel: 'Jan 19', points: [100, 72, 41, 10, 0], score: 223, topPercent: 12, campus: 'Rutgers' });
    expect(text).toBe('Afterclass Daily · Jan 19\n🟪🟦🟩🟨⬛ 223\nTop 12% at Rutgers');
    expect(daily.shareText({ dayLabel: 'Jan 19', points: [0, 0, 0, 0, 0], score: 0, campus: 'Rutgers' })).toBe('Afterclass Daily · Jan 19\n⬛⬛⬛⬛⬛ 0');
  });

  it('says a place is "so far" until the day settles', () => {
    const base = { dayLabel: 'Jan 19', points: [100, 72, 41, 10, 0], score: 223, topPercent: 12, campus: 'Rutgers' };
    expect(daily.shareText({ ...base, settled: false })).toBe('Afterclass Daily · Jan 19\n🟪🟦🟩🟨⬛ 223\nTop 12% at Rutgers so far');
    expect(daily.shareText({ ...base, settled: true })).toBe('Afterclass Daily · Jan 19\n🟪🟦🟩🟨⬛ 223\nTop 12% at Rutgers');
    expect(daily.shareText({ ...base, topPercent: undefined, settled: false })).not.toContain('so far');
  });

  it('places a score among the field, ties sharing the better place, and not at all in a field too small', () => {
    expect(daily.placeAmong(300, [300, 120, 450, 300, 90])).toEqual({ rank: 2, players: 5, topPercent: 40 });
    expect(daily.placeAmong(450, [300, 120, 450, 300, 90])).toEqual({ rank: 1, players: 5, topPercent: 20 });
    expect(daily.placeAmong(90, [300, 120, 450, 300, 90])).toEqual({ rank: 5, players: 5, topPercent: 100 });
    expect(daily.placeAmong(300, [300, 120, 450, 300], daily.PLACE_MIN_PLAYERS)).toBeUndefined();
    expect(daily.placeAmong(300, [300, 120, 450, 300, 90], daily.PLACE_MIN_PLAYERS)?.rank).toBe(2);
    expect(daily.placeAmong(0, [])).toBeUndefined();
  });

  it('turns a rank into a top percent that is never 0', () => {
    expect(daily.topPercent(1, 200)).toBe(1);
    expect(daily.topPercent(24, 200)).toBe(12);
    expect(daily.topPercent(200, 200)).toBe(100);
    expect(daily.topPercent(1, 3)).toBe(34);
    // Said only in the better half: the last of two is not "top 100%".
    expect([daily.topShare(1, 200), daily.topShare(100, 200), daily.topShare(1, 2)]).toEqual([1, 50, 50]);
    expect([daily.topShare(101, 200), daily.topShare(2, 2), daily.topShare(1, 1)]).toEqual([undefined, undefined, undefined]);
  });

  it('counts the days of prompts left by the scarcer kind', () => {
    expect(daily.daysOfPrompts({ fact: 80, opinion: 20 })).toBe(20);
    expect(daily.daysOfPrompts({ fact: 7, opinion: 20 })).toBe(1);
    expect(daily.daysOfPrompts({ fact: 80, opinion: 0 })).toBe(0);
  });
});

describe('draftProblem', () => {
  it('names an answer that is not an answer, and never throws on a list of nothing', () => {
    expect(daily.draftProblem({ kind: 'fact', text: 'Name a dining hall on campus', answers: [null, null] } as unknown as daily.DailyPromptDraft)).toBe('An answer is { label, aliases }.');
  });

  const ok: daily.DailyPromptDraft = { kind: 'fact', text: 'Name a building on Busch', answers: [{ label: 'Hill Center', aliases: ['hill'] }, { label: 'ARC' }] };

  it('accepts a well-formed draft', () => {
    expect(daily.draftProblem(ok)).toBeNull();
  });

  it('refuses two answers that would read as the same answer', () => {
    expect(daily.draftProblem({ ...ok, answers: [{ label: 'Hill Center' }, { label: 'The Hill', aliases: ['hill center!'] }] })).toMatch(/both/);
  });

  it('refuses a bad kind, a short prompt, a one-answer list and a spelling with nothing to match', () => {
    expect(daily.draftProblem({ ...ok, kind: 'poll' as daily.PromptKind })).not.toBeNull();
    expect(daily.draftProblem({ ...ok, text: 'Hi' })).not.toBeNull();
    expect(daily.draftProblem({ ...ok, answers: [{ label: 'ARC' }] })).not.toBeNull();
    expect(daily.draftProblem({ ...ok, answers: [{ label: 'ARC' }, { label: '???' }] })).not.toBeNull();
  });
});
