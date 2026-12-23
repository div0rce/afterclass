import { describe, expect, it } from 'vitest';
import { daily } from '@quad/core';
import { BANK_MOST, batches, CHECK_RULE, dayRow, parseAnswers, ranLine, readBank } from './desk-daily';

describe('the staff prompt form', () => {
  it('reads one answer a line, with other spellings after a bar', () => {
    expect(parseAnswers('Busch Dining Hall | busch, the busch one\n\n  Livingston Dining Commons  \nNeilson|')).toEqual([
      { label: 'Busch Dining Hall', aliases: ['busch', 'the busch one'] },
      { label: 'Livingston Dining Commons' },
      { label: 'Neilson' },
    ]);
    expect(parseAnswers('  \n')).toEqual([]);
  });

  it('gives the API a draft its own check accepts, and catches two answers that read the same', () => {
    const text = 'Name a dining hall on campus';
    expect(daily.draftProblem({ kind: 'fact', text, answers: parseAnswers('Busch | busch dining\nLivingston') })).toBeNull();
    expect(daily.draftProblem({ kind: 'fact', text, answers: parseAnswers('Busch\nLivingston | busch') })).toContain('listed under both');
  });
});

describe("what a prompt's last run says", () => {
  it('is nothing until the prompt has run', () => {
    expect(ranLine({ lastDay: null, players: null, entropyBits: null, topShare: null, check: null })).toBeNull();
  });

  it('gives the day, the players, the spread, the top answer and what the check made of it', () => {
    expect(ranLine({ lastDay: '2027-01-19', players: 1204, entropyBits: 3.42, topShare: 0.316, check: 'proven' })).toBe('Ran 2027-01-19: 1,204 players, 3.4 bits, top answer 32%. Passed the check');
    expect(ranLine({ lastDay: '2027-01-20', players: 300, entropyBits: 1.9, topShare: 0.61, check: 'retired' })).toBe('Ran 2027-01-20: 300 players, 1.9 bits, top answer 61%. Failed the check');
    expect(ranLine({ lastDay: '2027-01-20', players: 1, entropyBits: 0, topShare: 1, check: 'thin' })).toBe('Ran 2027-01-20: 1 player, 0.0 bits, top answer 100%. Too few answers to check');
  });

  it('says nothing of the check for a prompt that ran before the check was kept', () => {
    expect(ranLine({ lastDay: '2027-01-19', players: 900, entropyBits: 3.6, topShare: 0.2, check: null })).toBe('Ran 2027-01-19: 900 players, 3.6 bits, top answer 20%');
  });

  it('prints the bar from the rules, so the page cannot disagree with the check', () => {
    expect(CHECK_RULE).toBe('Passes at 3 bits or more with the top answer under 40%, once 30 listed answers are in.');
  });
});

describe('a saved bank', () => {
  const answers = Array.from({ length: 12 }, (_, i) => ({ label: `Hall ${i}` }));
  const prompt = { kind: 'fact', text: 'Name a dining hall on campus', answers };

  it('reads the file the page saves', () => {
    expect(readBank(JSON.stringify({ prompts: [prompt] }))).toEqual({ prompts: [prompt] });
  });

  it('says what is wrong with a file it cannot use, and which prompt', () => {
    expect(readBank('not json')).toEqual({ problem: 'That file is not a saved bank.' });
    expect(readBank('null')).toEqual({ problem: 'That file holds no prompts.' });
    expect(readBank(JSON.stringify({ prompts: [] }))).toEqual({ problem: 'That file holds no prompts.' });
    expect(readBank(JSON.stringify({ prompts: Array(501).fill(prompt) }))).toMatchObject({ prompts: { length: 501 } });
    expect(readBank(JSON.stringify({ prompts: Array(BANK_MOST + 1).fill(prompt) }))).toEqual({ problem: 'A bank file holds at most 5000 prompts.' });
    expect(readBank(JSON.stringify({ prompts: [prompt, { ...prompt, text: 'Hi' }] }))).toEqual({ problem: 'Prompt 2: A prompt is 8 to 140 characters.' });
    expect(readBank(JSON.stringify({ prompts: [prompt, 7] }))).toEqual({ problem: 'Prompt 2: It is not a prompt.' });
    expect(readBank(JSON.stringify({ prompts: [{ ...prompt, answers: [null, null] }] }))).toEqual({ problem: 'Prompt 1: An answer is { label, aliases }.' });
  });
});

describe('a day of the game in counts', () => {
  it('reads the steps and the games a shared result began, and zero for what did not happen', () => {
    expect(dayRow({ day: '2027-01-19', steps: { started: 40, finished: 31, shared: 6, guest_started: 9 }, sources: { 'daily/share': 4, 'qr/sticker': 2 } })).toEqual({ day: '2027-01-19', started: 40, finished: 31, shared: 6, fromShare: 4, guests: 9 });
    expect(dayRow({ day: '2027-01-20', steps: {}, sources: {} })).toEqual({ day: '2027-01-20', started: 0, finished: 0, shared: 0, fromShare: 0, guests: 0 });
  });
});

describe('bringing a saved bank in', () => {
  it('sends a full bank as requests the API takes, in order and with nothing lost', () => {
    const all = Array.from({ length: 500 }, (_, i) => i);
    const parts = batches(all);
    expect(parts.map((p) => p.length)).toEqual([200, 200, 100]);
    expect(parts.flat()).toEqual(all);
    expect(batches([1, 2, 3])).toEqual([[1, 2, 3]]);
    expect(batches([])).toEqual([]);
  });

  it('keeps every request within the room the API gives one, whatever the drafts weigh', () => {
    const heavy = { text: 'é'.repeat(50) };
    const weight = new TextEncoder().encode(JSON.stringify(heavy)).length + 1;
    const parts = batches(Array(10).fill(heavy), 200, weight * 3);
    expect(parts.map((p) => p.length)).toEqual([3, 3, 3, 1]);
    // One draft heavier than the room still goes, alone: the API answers for it.
    expect(batches([heavy, heavy], 200, 10).map((p) => p.length)).toEqual([1, 1]);
  });
});
