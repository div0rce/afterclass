// Blackout's page (docs/BLACKOUT.md): the one line and the one key in every state, which hall is shown,
// when an open page asks again, and what a shared link says. The feed card's words are here too.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { blackout as rules, type feed } from '@quad/core';
import { TENANTS } from '@quad/config';
import { answerFor, hallLine, hallShown, refreshIn, settleAnswer, shareText, shareUrl, standing } from './blackout';
import { SIDE_COLORS, sideColor } from './blackout-sides';
import { Stored, blackoutLine, blackoutSub } from './feed-stored';

const HALLS = [['busch', 'Busch', 105], ['livi', 'Livingston', 37], ['cac', 'College Ave', 68], ['cook', 'Cook/Douglass', 72]] as const;
const sidesOf = (players: readonly number[]): rules.Side[] => HALLS.map(([zone, name, windows], i) => ({ zone, name, players: players[i]!, halls: rules.fill([{ art: zone, windows }], players[i]!) }));
const view = (more: Partial<rules.BlackoutView> = {}, players = [41, 52, 23, 9]): rules.BlackoutView => ({
  state: 'on', campus: 'Rutgers', day: '2027-01-20', night: 2, nights: 4, at: '2027-01-21T05:00:00.000Z', sides: sidesOf(players), winners: [], ...more,
});
const mine = (more: Partial<rules.Mine> = {}): rules.Mine => ({ zone: 'busch', picked: true, lit: true, spot: { hall: 0, window: 3 }, ...more });

describe('where a reader stands', () => {
  it('asks a visitor to sign in, before and during it', () => {
    expect(standing(view(), false)).toEqual({ line: 'Light a window.', key: 'signin' });
    expect(standing(view({ state: 'soon' }), false).key).toBe('signin');
  });
  it('has a player pick a campus before anything else', () => {
    for (const state of ['soon', 'on'] as const) expect(standing(view({ state, mine: mine({ picked: false }) }), true)).toEqual({ line: 'Pick a campus. No switching.', key: 'pick' });
  });
  it('sends a player whose window is off to play, and lets one whose window is on share', () => {
    expect(standing(view({ mine: mine({ lit: false, spot: null }) }), true)).toEqual({ line: 'Play anything to light a window.', key: 'play' });
    expect(standing(view({ mine: mine() }), true).key).toBe('share');
  });
  it('never points a player past the last window at one', () => {
    const full = standing(view({ mine: mine({ zone: 'livi', spot: null }) }), true);
    expect(full.line).toBe('Full house. You count too.');
  });
  it('names who won, a tie, or nobody', () => {
    expect(standing(view({ state: 'over', winners: ['livi'] }), false)).toEqual({ line: 'Livingston won.', key: 'share' });
    expect(standing(view({ state: 'over', winners: ['busch', 'livi'] }), true).line).toBe('Busch and Livingston won.');
    expect(standing(view({ state: 'over' }), true)).toEqual({ line: 'Nobody came on the last night.', key: null });
  });
});

describe('the hall on screen', () => {
  it("is the one the reader's window is in, else the one still filling", () => {
    const halls = [{ art: 'busch', windows: 105, lit: 105 }, { art: 'livi', windows: 37, lit: 4 }];
    const side = { zone: 'busch', name: 'Busch', players: 109, halls };
    const two = view({ sides: [side], mine: mine({ spot: { hall: 0, window: 9 } }) });
    expect(hallShown(two, side)).toEqual({ hall: halls[0], yours: 9 });
    expect(hallShown(view({ sides: [side] }), side)).toEqual({ hall: halls[1], yours: null });
  });
  it('is named with the counts it was drawn from', () => {
    const v = view();
    expect(hallLine(v, v.sides[0]!)).toBe('McCormick Suites: 41 of 105 windows');
    expect(hallLine(v, v.sides[1]!)).toBe('Quad III: 37 of 37 windows');
  });
  it('has a color of its own for every side of every campus', () => {
    for (const t of TENANTS) expect(t.launch?.chalk.length ?? 0).toBeLessThanOrEqual(SIDE_COLORS.length);
    expect(sideColor(0)).not.toBe(sideColor(1));
  });
});

describe('an open page', () => {
  const at = '2027-01-21T05:00:00.000Z';
  const midnight = Date.parse(at);
  it('asks again every minute while it is on, and just past midnight', () => {
    expect(refreshIn({ state: 'on', at }, midnight - 3_600_000)).toBe(60_000);
    expect(refreshIn({ state: 'on', at }, midnight - 5000)).toBe(6000);
    expect(refreshIn({ state: 'on', at }, midnight + 5000)).toBe(60_000);
  });
  it('waits for the first night, and stops once the result is kept', () => {
    expect(refreshIn({ state: 'soon', at }, midnight - 3_600_000)).toBe(3_601_000);
    expect(refreshIn({ state: 'soon', at }, midnight - 40 * 86_400_000)).toBeNull();
    expect(refreshIn({ state: 'over', at }, midnight - 600_000)).toBe(601_000); // the last plays are still being written
    expect(refreshIn({ state: 'over' }, midnight)).toBeNull();
    expect(refreshIn(null, midnight)).toBeNull();
  });
});

describe('what is on screen', () => {
  const answer = { reader: 'ana|', view: view({ mine: mine() }), error: '' };
  it("is never the last player's window while the next one's is on its way", () => {
    expect(answerFor(answer, 'ana|')).toBe(answer);
    expect(answerFor(answer, 'ben|')).toBeNull();
    expect(answerFor(answer, '|rutgers')).toBeNull();
    expect(answerFor(null, 'ana|')).toBeNull();
  });
  it('stays through a reload that fails, for the same reader only', () => {
    const failed = { view: null, error: 'Try again.' };
    expect(settleAnswer(answer, { reader: 'ana|', ...failed })).toBe(answer);
    expect(settleAnswer(answer, { reader: 'ben|', ...failed })).toEqual({ reader: 'ben|', ...failed });
    expect(settleAnswer(answer, { reader: 'ana|', view: null, error: '' }).view).toBeNull(); // turned off: it goes
  });

  it('keeps a pick when an answer asked for before it comes in after it', () => {
    const picked = { reader: 'ana|', view: view({ mine: mine() }), error: '' };
    const old = { reader: 'ana|', view: view({ mine: mine({ picked: false }) }), error: '' };
    expect(settleAnswer(picked, old)).toBe(picked);
    expect(settleAnswer(old, picked)).toBe(picked);
    expect(settleAnswer(picked, { ...old, reader: 'ben|' }).reader).toBe('ben|');
  });
});

describe('a shared link', () => {
  it("opens the reader's campus and says which side they are on", () => {
    expect(shareUrl('https://afterclass.lol', 'rutgers')).toBe('https://afterclass.lol/blackout?campus=rutgers&utm_source=blackout&utm_medium=share');
    expect(shareText(view({ mine: mine({ zone: 'cook' }) }))).toBe('Light up Cook/Douglass.');
    expect(shareText(view({ state: 'over', winners: ['livi'] }))).toBe('Livingston won Blackout.');
  });
});

describe('the feed card', () => {
  const card = (more: Partial<feed.BlackoutCard> = {}, players = [41, 52, 23, 9]): feed.BlackoutCard => ({ id: 'blackout:2027-01-20', kind: 'blackout', over: false, night: 2, day: '2027-01-20', sides: sidesOf(players), winners: [], ...more });
  it('says who is brightest by players, a tie, and a night nobody has come to yet', () => {
    expect([blackoutLine(card()), blackoutSub(card())]).toEqual(['Livingston is the brightest', '52 players there on night 2 of 4']);
    expect(blackoutLine(card({}, [4, 4, 1, 0]))).toBe('Busch and Livingston are tied');
    expect([blackoutLine(card({}, [0, 0, 0, 0])), blackoutSub(card({}, [0, 0, 0, 0]))]).toEqual(['Every hall is dark', 'Play anything to light a window.']);
    expect(blackoutSub(card({}, [1, 0, 0, 0]))).toBe('1 player there on night 2 of 4');
  });
  it('says who won from the stored result', () => {
    const over = card({ over: true, night: 4, winners: ['cook'] });
    expect([blackoutLine(over), blackoutSub(over)]).toEqual(['Cook/Douglass won Blackout', '9 players there on the last night']);
  });
  it("draws the brightest hall and keeps a visitor's campus on its key", () => {
    const html = renderToStaticMarkup(<Stored card={card()} quadUrl={null} campus="rutgers" />);
    expect(html).toContain('aria-label="Quad III, 37 of 37 windows lit"');
    expect(html).toContain('href="/blackout?campus=rutgers"');
    expect(renderToStaticMarkup(<Stored card={card()} quadUrl={null} />)).toContain('href="/blackout"');
  });
});
