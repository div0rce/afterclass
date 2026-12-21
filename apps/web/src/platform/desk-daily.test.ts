import { describe, expect, it } from 'vitest';
import { daily } from '@quad/core';
import { parseAnswers, ranLine } from './desk-daily';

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
    expect(ranLine({ lastDay: null, players: null, topShare: null, keep: null })).toBeNull();
  });

  it('gives the day, the players, the top answer and whether it is a model', () => {
    expect(ranLine({ lastDay: '2027-01-19', players: 1204, topShare: 0.316, keep: true })).toBe('Ran 2027-01-19: 1,204 players, top answer 32%. Spread well: write more like it');
    expect(ranLine({ lastDay: '2027-01-20', players: 1, topShare: 1, keep: false })).toBe('Ran 2027-01-20: 1 player, top answer 100%. Too few answers won: not a model');
  });
});
