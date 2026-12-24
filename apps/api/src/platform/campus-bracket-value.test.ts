// A bracket vote has no value (docs/BRACKET.md §4, ADR-0027). This holds the line in the code: the
// bracket's route file and repository never reach the ledger, the catalogue or a grant, and the
// only thing a vote hands the platform is one play. It also checks the draft reader staff input goes through.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readDraft } from './campus-bracket.js';

const strip = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const routes = strip(readFileSync(new URL('./campus-bracket.ts', import.meta.url), 'utf8'));
const repo = strip(readFileSync(new URL('../../../../packages/db/src/platform/bracket.ts', import.meta.url), 'utf8'));
const FORBIDDEN = /repo\.(economy|catalogue|market|store|plus)\b|rewards\b|ledger|wallet|ticket|grant|\.apply\(/i;

describe('a bracket vote has no value', () => {
  it('has no path to the ledger, the catalogue or a grant in its routes or its repository', () => {
    expect(routes.match(FORBIDDEN)).toBeNull();
    expect(repo.match(FORBIDDEN)).toBeNull();
  });

  it('catches a planted payment (mutation check)', () => {
    expect(`${routes}\nawait repo.economy.apply({ userId, delta: 5 });`.match(FORBIDDEN)).not.toBeNull();
    expect(`${routes}\nconst tickets = platform.rewards.bracket.vote;`.match(FORBIDDEN)).not.toBeNull();
  });

  it('tells the platform about a vote only as one play', () => {
    expect(routes.match(/recordPlay\(/g)).toHaveLength(1);
    expect(routes).toMatch(/if \(cast\.first\)/);
  });
});

describe('a draft', () => {
  const entries = (n: number): Array<{ name: string }> => Array.from({ length: n }, (_, i) => ({ name: `Thing ${i + 1}` }));
  it('is a title, a first day that fits the week, and a full field of distinct names', () => {
    const ok = readDraft({ title: '  Best of campus ', startDay: '2027-02-01', entries: [...entries(31), { name: 'Last', color: '#AABBCC' }] });
    expect(typeof ok).toBe('object');
    if (typeof ok === 'string') return;
    expect(ok.title).toBe('Best of campus');
    expect(ok.entries).toHaveLength(32);
    expect(ok.entries[31]).toEqual({ name: 'Last', color: '#aabbcc' });
    expect(ok.entries.slice(0, 9).map((e) => e.color)).toEqual(['#51e9f4', '#ff5c5c', '#7cf29a', '#8fa8ff', '#ff99aa', '#b6f03c', '#c77dff', '#ff9d4d', '#51e9f4']);
  });

  it('says what is wrong otherwise', () => {
    for (const bad of [
      { startDay: '2027-02-01', entries: entries(4) },
      { title: 'x', startDay: '2027-02-30x', entries: entries(4) },
      // Not on the calendar: it would roll into March 1, a Monday that fits.
      { title: 'x', startDay: '2027-02-29', entries: entries(4) },
      { title: 'x', startDay: '2027-02-01', entries: entries(6) },
      { title: 'x', startDay: '2027-02-01', entries: 'four' },
      { title: 'x', startDay: '2027-02-03', entries: entries(32) },
      { title: 'x', startDay: '2027-02-06', entries: entries(4) },
      { title: 'x', startDay: '2027-02-01', entries: [...entries(3), { name: '   ' }] },
      { title: 'x', startDay: '2027-02-01', entries: [...entries(3), { name: 'thing 1' }] },
      { title: 'x', startDay: '2027-02-01', entries: [...entries(3), { name: 'D', color: 'gold' }] },
    ]) {
      expect(typeof readDraft(bad), JSON.stringify(bad).slice(0, 60)).toBe('string');
    }
  });
});
