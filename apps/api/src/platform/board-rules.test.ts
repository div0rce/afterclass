// The money board's facts and the rules an answer is held to (ADR-0040, packages/core/src/platform/board.ts), without a database.
import { describe, expect, it } from 'vitest';
import { platform as rules } from '@quad/core';

const line = (source: rules.MoneySource, payments: number, paid: number, reversed = 0, currency = 'usd'): rules.MoneyLine => ({ source, currency, paid, reversed, net: paid - reversed, payments, afterOffer: { net: 0, payments: 0 } });
const input = (over: Partial<rules.BoardInput> = {}): rules.BoardInput => ({
  days: 30, test: false, lines: [], before: [], audit: { missing: 0, extra: 0 }, players: { players: 0, payers: 0, cents: 0 }, featureDays: 28, features: [], offers: [], offerMoney: [], leaks: [],
  brain: { mode: 'watching', picks: [] }, tests: [], ...over,
});
const facts = (over: Partial<rules.BoardInput> = {}): Map<string, rules.BoardFact> => new Map(rules.boardFacts(input(over)).map((f) => [f.id, f]));
const measure = (value: number): rules.Measure => ({ n: 400, value, low: value - 1, high: value + 1 });
const test = (over: Partial<rules.StaffExperiment> = {}): rules.StaffExperiment => ({ id: 'W-01', plan: rules.PLANS['W-01'], state: 'running', startedAt: '2027-03-01T00:00:00.000Z', nextRead: '2027-04-26T00:00:00.000Z', winner: null, reads: [], ...over });
const numbers: rules.Reading = { test: { players: 200, units: 200, metric: measure(120), guards: {} }, control: { players: 201, units: 201, metric: measure(80), guards: {} }, gap: measure(40) };

describe('why money moved', () => {
  it('splits the change into parts that add up to it, to the cent', () => {
    const cases: Array<[rules.MoneyLine | undefined, rules.MoneyLine | undefined]> = [
      [line('plus', 7, 3493, 499), line('plus', 3, 1097)], [line('store', 0, 0, 299), line('store', 4, 1196)], [line('store', 5, 1499), undefined], [undefined, line('store', 2, 598, 299)], [line('plus', 3, 1000), line('plus', 3, 1000)],
    ];
    for (const [now, then] of cases) {
      const m = rules.moneyMoved(now, then);
      expect(m.payments + m.size + m.reversed).toBe(m.change);
      expect(m.change).toBe((now?.net ?? 0) - (then?.net ?? 0));
    }
    expect(rules.moneyMoved(line('plus', 4, 2400), line('plus', 2, 1000))).toEqual({ change: 1400, payments: 1000, size: 400, reversed: 0 });
  });

  it('says it in words, and says no change when there was none', () => {
    const f = facts({ lines: [line('plus', 4, 2400), line('store', 1, 299)], before: [line('plus', 2, 1000), line('store', 1, 299)] });
    expect(f.get('why.plus')).toMatchObject({ value: '+$14.00', says: 'Against the 30 days before: +$10.00 from more payments (2 to 4), +$4.00 from a higher average payment.' });
    expect(f.get('why.store')?.says).toContain('no change');
    expect(f.has('why.shop_plan')).toBe(false);
  });
});

describe('what kind of number each fact is', () => {
  it('gives every fact one label, one id, and a number exactly when somebody measured it', () => {
    const all = rules.boardFacts(input({
      lines: [line('plus', 2, 998), line('store', 1, 500, 0, 'eur')], players: { players: 100, payers: 2, cents: 998 }, audit: { missing: 1, extra: 0 },
      features: [{ feature: 'quad', players: 60, payers: 2, cents: 998 }, { feature: 'room', players: 3, payers: 1, cents: 499 }],
      offers: [{ action: 'plus_offer', shown: 40, followed: 5 }, { action: 'sponsor_offer', shown: 30, followed: 9 }], offerMoney: [{ action: 'plus_offer', payments: 1, cents: 499 }],
      leaks: rules.rankLeaks([{ id: 'plus_failing', count: 2, cents: 998, unpriced: 1, pastLost: null, pastBack: null }]),
      brain: { mode: 'live', picks: [{ action: 'play_quad', cards: 10, random: 1, shown: 6, followed: 4, today: 0, later: 9.04, next: 8.8 }] }, tests: [test()],
    }));
    expect(new Set(all.map((f) => f.id)).size).toBe(all.length);
    for (const f of all) expect(f.value === null, f.id).toBe(f.state === 'unmeasured');
    for (const s of rules.BOARD_SECTIONS) expect(all.some((f) => f.section === s), s).toBe(true);
  });

  it('never calls test-mode money live', () => {
    const f = rules.boardFacts(input({ test: true, lines: [line('plus', 2, 998)], players: { players: 100, payers: 2, cents: 998 }, features: [{ feature: 'quad', players: 60, payers: 2, cents: 998 }], offers: [{ action: 'plus_offer', shown: 4, followed: 1 }] }));
    for (const x of f.filter((y) => y.value?.includes('$'))) expect(x.state, x.id).toBe('test');
  });

  it('keeps what the brain picked (counted) apart from what it expects (a forecast)', () => {
    const f = facts({ brain: { mode: 'watching', picks: [{ action: 'play_quad', cards: 10, random: 0, shown: 6, followed: 4, today: 0.1, later: 9, next: 8.8 }] } });
    expect(f.get('brain.play_quad')).toMatchObject({ state: 'live', value: '10 of 10' });
    expect(f.get('brain.play_quad.why')).toMatchObject({ state: 'guess', value: '9.1 cents' });
    expect(f.get('brain.play_quad')?.says).toContain('only watches');
  });

  it('hides the money of a feature few players opened, and ranks the rest by dollars a player', () => {
    const f = rules.boardFacts(input({ features: [{ feature: 'room', players: 9, payers: 1, cents: 499 }, { feature: 'quad', players: 100, payers: 2, cents: 1000 }, { feature: 'daily', players: 10, payers: 2, cents: 1000 }, { feature: 'made_up', players: 99, payers: 9, cents: 9 }] })).filter((x) => x.section === 'features');
    expect(f.map((x) => [x.id, x.value])).toEqual([['feature.daily', '$1.00 a player'], ['feature.quad', '$0.10 a player'], ['feature.thin', null]]);
    expect(JSON.stringify(f)).not.toContain('4.99');
  });
});

describe('tests on the board', () => {
  it('shows no number before the read date, even from a weekly check', () => {
    expect(facts({ tests: [test()] }).get('test.W-01')).toMatchObject({ value: null, state: 'unmeasured' });
    const checked = facts({ tests: [test({ reads: [{ at: '2027-03-08T01:00:00.000Z', due: '2027-03-08T00:00:00.000Z', kind: 'check', verdict: 'fine', because: 'players are not leaving', numbers }] })] }).get('test.W-01');
    expect(checked).toMatchObject({ value: null });
    expect(checked?.says).not.toContain('$');
  });

  it('shows a read with its dates, ranges and winner', () => {
    const f = facts({ tests: [test({ state: 'over', nextRead: null, winner: 'sent', reads: [{ at: '2027-04-26T01:00:00.000Z', due: '2027-04-26T00:00:00.000Z', kind: 'read', verdict: 'met', because: 'the whole range of the difference is above zero', numbers }] })] }).get('test.W-01');
    expect(f).toMatchObject({ state: 'live', value: 'The new way won' });
    expect(f?.says).toContain('sent $1.20 ($1.19 to $1.21) over 200 players');
    expect(f?.says).toContain('Winner: sent.');
  });

  it('tells a campus admin the numbers are not theirs to see', () => {
    expect(facts({ tests: null }).get('test.none')).toMatchObject({ state: 'unmeasured' });
  });
});

describe('an answer', () => {
  const board = rules.boardFacts(input({ lines: [line('plus', 4, 2400)], before: [line('plus', 2, 1000)], players: { players: 1200, payers: 4, cents: 2400 } }));
  const say = (...lines: Array<[string, string[]]>): string => JSON.stringify({ lines: lines.map(([text, cites]) => ({ text, cites })) });

  it('is shown when every line cites a fact and copies its numbers', () => {
    expect(rules.readAnswer(`Sure: ${say(['Afterclass+ rose $14.00, with $10.00 from more payments.', ['why.plus', 'why.plus']])}`, board)).toEqual([{ text: 'Afterclass+ rose $14.00, with $10.00 from more payments.', cites: ['why.plus'] }]);
    expect(rules.readAnswer(say(['1,200 players played.', ['money.player']]), board)).not.toBeNull();
  });

  it.each([
    ['a number nobody counted', say(['It rose $15.00.', ['why.plus']])],
    ['a number from a fact it does not cite', say(['1,200 players played.', ['why.plus']])],
    ['a number written as a word', say(['Income doubled.', ['why.plus']])],
    ['a fact that is not on the board', say(['It rose.', ['why.magic']])],
    ['no fact', say(['It rose.', []])],
    ['one good line and one bad', say(['It rose $14.00.', ['why.plus']], ['And it will rise 40% more.', ['why.plus']])],
    ['nothing', say()],
    ['too many lines', say(...Array.from({ length: 6 }, (): [string, string[]] => ['It rose.', ['why.plus']]))],
    ['prose', 'Income rose because of the feed.'],
    ['an empty reply', ''],
  ])('is refused whole for %s', (_what, raw) => expect(rules.readAnswer(raw, board)).toBeNull());

  it('is asked with every fact and its kind', () => {
    const asked = rules.askInput('Why did it move?', board);
    for (const f of board) expect(asked).toContain(`${f.id} | ${f.state} | `);
  });
});
