// Not on the List's page (docs/HOUSE.md): what a run looks like at each moment, a drawing for everything a
// player can touch, and no word that gives the other side away.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { house as rules } from '@quad/core';
import { Porch, Stage } from './house';
import { HouseFront, ItemArt, WAY_IDS, WayArt, paintOf } from './house-art';
import { doorLine, keptLine, sceneOf, settledLine, triesLine, visitorLine } from './house-play';

const past: rules.Settled = { pick: 1, guard: 0, moved: false };
const caught: rules.Settled = { pick: 2, guard: 2, moved: true };
const view = (over: Partial<rules.WalkerView> = {}): rules.WalkerView => ({ phase: 'pick', spot: 0, open: [0, 1, 2], items: [], trail: [], score: 0, result: null, guard: 'computer', hint: 1, left: 9000, ...over });
const stage = (over: Partial<Parameters<typeof Stage>[0]> = {}): string =>
  renderToStaticMarkup(<Stage name="Theta Nu Couch" spot={0} score={0} eyes={1} who="Computer on the door" open={[0, 1, 2]} items={[]} settled={null} onWay={() => undefined} {...over}><p>line</p></Stage>);

describe('the drawings', () => {
  it('has one for every way in, and no spare', () => {
    const ways = rules.SPOTS.flatMap((s) => s.choices.map((c) => c.id));
    expect([...WAY_IDS].sort()).toEqual([...new Set(ways)].sort());
    for (const id of ways) expect(renderToStaticMarkup(<WayArt id={id} />).length, id).toBeGreaterThan(120);
  });
  it('has one for everything a player can carry', () => {
    for (const id of ['pizza', 'speaker', 'friend'] as const) expect(renderToStaticMarkup(<ItemArt id={id} />)).toContain('<svg');
  });
  it('gives each made-up house its own color, which no real house takes', () => {
    const made = rules.HOUSES.map((h) => paintOf(h.id));
    expect(new Set(made).size).toBe(rules.HOUSES.length);
    for (let i = 0; i < 200; i += 1) expect(made).not.toContain(paintOf(`crew:${i}`));
    expect(renderToStaticMarkup(<HouseFront id="crew:x" />)).toBe(renderToStaticMarkup(<HouseFront id="crew:x" />));
  });
});

describe('the scene', () => {
  it('stays on a settled spot until it has had its moment, then moves on', () => {
    const run = view({ spot: 1, trail: [past] });
    expect(sceneOf(run, 0)).toEqual({ spot: 0, settled: past, over: false });
    expect(sceneOf(run, 1)).toEqual({ spot: 1, settled: null, over: false });
  });
  it('ends on the spot that ended it, and shows where the two of them were', () => {
    expect(sceneOf(view({ spot: 1, phase: 'over', trail: [past, caught], result: 'caught' }), 1)).toEqual({ spot: 1, settled: caught, over: true });
  });
  it('sent home for standing there: nothing to show but the end', () => {
    expect(sceneOf(view({ phase: 'over', result: 'slow' }), 0)).toEqual({ spot: 0, settled: null, over: true });
  });
});

describe('the words', () => {
  it('teaches in one line beside the ways', () => {
    expect(visitorLine(view())).toBe('Pick a way they aren’t watching. Eyes are right 2 times in 3.');
    expect(rules.HINT_TRUE).toBeCloseTo(2 / 3);
  });
  it('says when something in hand opens a spot, and when hands are full', () => {
    const at = rules.SPOTS.findIndex((s) => s.pass === 'pizza');
    expect(visitorLine(view({ spot: at, items: ['pizza'] }))).toBe('Nobody stops the pizza. Once.');
    const full = rules.SPOTS.findIndex((s, i) => i > 0 && s.pass !== 'pizza');
    expect(visitorLine(view({ spot: full, items: ['pizza'], open: [0, 2] }))).toBe('No climbing with your hands full.');
  });
  it('tells each side how a spot went in its own words', () => {
    expect([settledLine(0, past, 'visitor'), settledLine(0, past, 'door')]).toEqual(['Past them.', 'They got past.']);
    expect([settledLine(0, caught, 'visitor'), settledLine(0, caught, 'door')]).toEqual(['They had that one.', 'Got them.']);
    expect(settledLine(3, { ...caught, saved: 'pizza' }, 'visitor')).toBe('Waved the pizza through.');
    expect(settledLine(rules.SPOTS.length - 1, past, 'visitor')).toBe("You're in.");
    expect(doorLine({ phase: 'pick', canMove: false })).toBe('They’re picking. You can’t move again.');
  });
  it('counts plainly', () => {
    expect([triesLine(1), triesLine(11), keptLine(0), keptLine(1240)]).toEqual(['1 try', '11 tries', 'Nobody kept out yet this week', 'Kept out 1,240 this week']);
  });
});

describe('the stage', () => {
  it('offers three named ways, and marks the one the eyes are on in words too', () => {
    const html = stage();
    expect(html.match(/<button/g)).toHaveLength(3);
    for (const c of rules.SPOTS[0]!.choices) expect(html).toContain(`aria-label="${c.label}`);
    expect(html).toContain('eyes on this one');
  });
  it('shuts a way the hands are too full for, and says why', () => {
    const html = stage({ open: [0, 2] });
    expect(html).toContain('hands full');
    expect(html.match(/disabled=""/g)).toHaveLength(1);
  });
  it('draws neither of them until the spot is settled, then both', () => {
    expect(stage()).not.toMatch(/hs-doorman|hs-guest/);
    const html = stage({ settled: caught, onWay: null });
    expect(html).toContain('hs-doorman');
    expect(html).toContain('hs-guest');
    expect(html).toContain('data-end="caught"');
  });
});

describe('the porch of a real house', () => {
  it('asks members to stay, and offers the door when somebody knocks, never who', () => {
    expect(renderToStaticMarkup(<Porch door={{ waiting: null, run: null }} take={() => undefined} busy={false} />)).not.toContain('<button');
    const html = renderToStaticMarkup(<Porch door={{ waiting: { id: 'r1', left: 4000 }, run: null }} take={() => undefined} busy={false} />);
    expect(html).toContain('Get the door');
    expect(html).not.toContain('@');
  });
});
