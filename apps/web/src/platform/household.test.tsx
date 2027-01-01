// apps/web — the household page and its room (docs/HOUSEHOLD.md §7): every state it can be in is drawn
// here from the answer the server would give, with no browser. What a tap does is walked by
// scripts/e2e-platform.mjs, and how it looks is photographed by the look check.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { art, household as rules, type room as roomRules } from '@quad/core';
import { CHORE_ART, ChoreArt, JAR_INK, JarArt, RoomState } from './household-art';
import { sized } from './household-photo';
import { ownerOf, shelfOf } from './household-room';
import { centsOf, dayName, dollars, HomeView, jarLine, weekLine } from './household';
import { layersOf, standingTile, standingTiles } from './room-scene';

const LOOK = '1.skin3.hairwaves.brown.round.brown.smile.hoodie.red.none';
const card = (handle: string) => ({ handle, look: LOOK });
const [mira, ben, jo] = [card('mira'), card('ben'), card('jo')];
const TODAY = '2027-01-07'; // a Thursday

const turn = (id: string, over: Partial<rules.TurnView> = {}): rules.TurnView => ({ id, common: id, name: rules.commonOf(id)?.name ?? id, day: TODAY, who: 'mira', done: null, photo: null, swap: null, ...over });
const home = (over: Partial<rules.HouseholdView> = {}): rules.HouseholdView => ({
  me: 'mira',
  people: [mira, ben, jo],
  asked: [],
  moved: [],
  today: TODAY,
  list: {
    chores: [
      { id: 'c1', common: 'dishes', name: 'Dishes', weekday: 4 },
      { id: 'c2', common: null, name: 'Water the plants', weekday: 5 },
    ],
    turns: [turn('dishes'), turn('trash', { who: 'ben', day: '2027-01-08' }), turn('floors', { who: 'jo', done: ['mira', 'jo'] })],
    done: 1,
    total: 4,
    canBeWhole: true,
    next: '2027-01-14',
  },
  pays: { tickets: 10, perDay: 3 },
  buff: { percent: 10, days: 7, until: null },
  groceries: { open: [{ id: 'g1', name: 'Rice' }], got: [{ id: 'g2', name: 'Eggs' }], often: ['Oat milk'] },
  money: {
    costs: [{ id: 'k1', what: 'Pizza', jar: 'fun', cents: 2700, day: TODAY, paidBy: 'mira', for: ['mira', 'ben', 'jo'], mine: true }],
    settle: [{ from: 'ben', to: 'mira', cents: 950 }, { from: 'jo', to: 'ben', cents: 833 }],
    jars: [{ jar: 'food', budget: 30000, spent: 8450 }, { jar: 'bills', budget: 6000, spent: 9000 }, { jar: 'fun', budget: 0, spent: 2700 }],
  },
  ...over,
});
const withTurns = (...turns: rules.TurnView[]): rules.HouseholdView => home({ list: { ...home().list, turns } });
const draw = (page: Partial<rules.HouseholdResponse>, busy: string | null = null): string =>
  renderToStaticMarkup(<HomeView page={{ home: null, invites: [], ...page }} room={null} self={mira} busy={busy} act={async () => true} tell={() => undefined} />);
const words = (html: string): string => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ');

describe('the numbers on the page', () => {
  it('reads an amount the way people type one, and nothing else', () => {
    expect(['12', '$12.50', '1,200', '.75', '12.', ' 8.4 '].map(centsOf)).toEqual([1200, 1250, 120000, 75, 1200, 840]);
    for (const no of ['', '0', '-4', '1.234', 'ten', '1e3', '12.5.0', '.', '99999999']) expect(centsOf(no), no).toBeNull();
  });

  it('writes dollars without cents only when there are none', () => {
    expect([2700, 2733, 50, 120000].map(dollars)).toEqual(['$27', '$27.33', '$0.50', '$1,200']);
  });

  it('says what a jar holds, and how far over it is', () => {
    expect(jarLine({ budget: 30000, spent: 8450 })).toBe('$215.50 left');
    expect(jarLine({ budget: 6000, spent: 6000 })).toBe('$0 left');
    expect(jarLine({ budget: 6000, spent: 9000 })).toBe('$30 over');
    expect(jarLine({ budget: 0, spent: 2700 })).toBe('$27 spent');
    expect(jarLine({ budget: 0, spent: 0 })).toBe('Set a budget');
  });

  it('names a day as the campus calendar has it, whatever the reader’s clock', () => {
    expect(dayName(TODAY, TODAY)).toBe('Today');
    expect(dayName('2027-01-09', TODAY)).toBe('Sat');
  });
});

describe('the line under the room', () => {
  const list = home().list;
  const buff = home().buff;
  it('takes the prize from the server, not from the page', () => {
    expect(weekLine({ list, buff })).toBe('Finish all 4 and everyone earns 10% more tickets for 7 days.');
    expect(weekLine({ list, buff: { ...buff, percent: 25, days: 3 } })).toBe('Finish all 4 and everyone earns 25% more tickets for 3 days.');
  });
  it('promises nothing once a chore slipped, and blames nobody', () => {
    expect(weekLine({ list: { ...list, canBeWhole: false }, buff })).toBe('A new week starts Thursday.');
  });
  it('says what a whole week earned while it runs', () => {
    expect(weekLine({ list, buff: { ...buff, until: '2027-01-15T17:00:00.000Z' } })).toBe('Everyone earns 10% more tickets from playing until Friday.');
  });
  it('offers the eight common chores before there is a list', () => {
    expect(weekLine({ list: { ...list, chores: [], turns: [], done: 0, total: 0, canBeWhole: false, next: null }, buff })).toBe('8 chores, shared out fairly. Change any of them after.');
  });
});

describe('the page, state by state', () => {
  it('asks somebody with no household who they live with, and shows nothing they cannot use yet', () => {
    const said = words(draw({}));
    expect(said).toContain('Who do you live with?');
    expect(said).not.toMatch(/Chores|Groceries|Money|Move out|Decorate/);
  });

  it('lets the first one in take back an ask, decorate and move out', () => {
    const html = draw({ home: home({ people: [mira], asked: [ben] }) });
    expect(words(html)).toMatch(/Who do you live with\?.*Asked.*Move out/);
    expect(html).toContain('href="/home/room"');
    expect(html).toContain('Take back asking @ben');
  });

  it('shows an invitation with who lives there, to take or leave', () => {
    const said = words(draw({ invites: [{ id: 'i1', by: ben, people: [ben, jo] }] }));
    expect(said).toMatch(/@ben asked you to move in\..*Move in.*No thanks/);
  });

  it('starts a new household with one key and no empty headings', () => {
    const html = draw({ home: home({ list: { chores: [], turns: [], done: 0, total: 0, canBeWhole: false, next: null }, groceries: { open: [], got: [], often: [] }, money: { costs: [], settle: [], jars: home().money.jars.map((j) => ({ ...j, budget: 0, spent: 0 })) } }) });
    expect(words(html)).toContain('Make our list');
    expect(words(html)).not.toMatch(/ of 0 done|Chores|All settled up/);
    expect(words(html).match(/Set a budget/g)).toHaveLength(3);
  });

  it('shows the week: whose turn, when, and who did it', () => {
    const html = draw({ home: home() });
    expect(words(html)).toMatch(/1 of 4 done/);
    expect(html.match(/<i data-on=""/g)).toHaveLength(1);
    expect(words(html)).toContain('Dishes Today · You');
    expect(words(html)).toContain('Trash Fri · @ben');
    expect(words(html)).toContain('Floors You, @jo');
    expect(html.match(/data-mine=""/g)).toHaveLength(2); // the reader's turn, and the payment they are part of
    // What is done goes under what is not.
    expect(words(draw({ home: withTurns(turn('floors', { done: ['jo'] }), turn('dishes')) }))).toMatch(/Dishes.*Floors/);
  });

  it('puts a trade where it is seen, and only in front of the one it is asked of', () => {
    const swap = { by: 'ben', forId: 't2', forName: 'Trash' };
    expect(words(draw({ home: withTurns(turn('dishes', { swap })) }))).toMatch(/@ben will do your dishes if you do their trash\. Swap Keep mine/);
    expect(words(draw({ home: withTurns(turn('trash', { who: 'ben', swap: { by: 'mira', forId: 't1', forName: 'Dishes' } })) }))).not.toContain('Keep mine');
  });

  it('lets a thing on the list be taken off, and a bought one only be unticked: the server keeps what was bought', () => {
    const html = draw({ home: home() });
    expect(html).toContain('Take Rice off the list');
    expect(html).not.toContain('Take Eggs off the list');
    expect(words(html)).toContain('Oat milk');
  });

  it('keeps the count of money in words that say who pays whom', () => {
    const html = draw({ home: home() });
    expect(words(html)).toMatch(/\$9\.50 @ben to you Paid/);
    // Between two others: seen, and nothing to press.
    expect(words(html)).toMatch(/\$8\.33 @jo to @ben (?!Paid)/);
    expect(words(html)).toContain('Pizza You paid, for 3 $27');
    expect(words(draw({ home: home({ money: { ...home().money, settle: [] } }) }))).toContain('All settled up.');
  });

  it('still names and draws somebody who moved out with money between them', () => {
    const html = draw({ home: home({ people: [mira, jo], moved: [ben] }) });
    expect(words(html)).toContain('@ben to you');
    expect(html.match(/hh-pair">.*?<\/span><span class="hh-what"/)?.[0].match(/<svg/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it('closes every key while a change is on its way', () => {
    const html = draw({ home: home(), invites: [{ id: 'i1', by: ben, people: [ben] }] }, 'done');
    for (const label of ['Move in', 'Paid']) expect(html).toMatch(new RegExp(`disabled=""[^>]*>${label}<`));
  });

  it('stops asking when the household is full', () => {
    const people = [mira, ...Array.from({ length: 7 }, (_, i) => card(`mate${i}`))];
    expect(people).toHaveLength(rules.MAX_PEOPLE);
    expect(draw({ home: home({ people }) })).not.toContain('Their username');
  });

  it('never says who is behind, in any state', () => {
    const states = [home(), home({ list: { ...home().list, canBeWhole: false } }), home({ buff: { percent: 10, days: 7, until: '2027-01-15T17:00:00.000Z' } }), withTurns()];
    for (const at of states) expect(words(draw({ home: at }))).not.toMatch(/\b(late|overdue|missed|behind|forgot|slipped|lazy|failed|owes?|debt|fault|blame|streak)\b/i);
  });
});

describe('the drawings', () => {
  it('has one for each common chore, whole and distinct', () => {
    expect(Object.keys(CHORE_ART).sort()).toEqual(rules.COMMON.map((c) => c.id).sort());
    for (const [id, drawing] of Object.entries(CHORE_ART)) {
      expect(art.validateArt('collectible', drawing), id).not.toBeNull();
      expect([drawing.rows.length, ...new Set(drawing.rows.map((r) => r.length))], id).toEqual([16, 16]);
    }
    const html = [...rules.COMMON.map((c) => c.id), null].map((common) => renderToStaticMarkup(<ChoreArt common={common} />));
    expect(new Set(html).size).toBe(9);
  });

  it('draws a chore from a later version as one of their own', () => {
    expect(renderToStaticMarkup(<ChoreArt common="laundry" />)).toBe(renderToStaticMarkup(<ChoreArt common={null} />));
  });

  it('empties a jar as its month is spent, and never looks empty with money in it', () => {
    const at = (level: number): string => renderToStaticMarkup(<JarArt jar="food" level={level} />);
    expect(at(0)).not.toContain(JAR_INK.food[0]);
    expect(at(0.001)).toContain(JAR_INK.food[0]);
    expect(new Set([0, 0.001, 0.25, 0.5, 0.75, 0.999, 1].map(at)).size).toBe(7);
  });

  it('gathers dust step by step, and none under the shine', () => {
    const at = (dust: rules.Dust, shine = false): string => renderToStaticMarkup(<>{<RoomState dust={dust} shine={shine} />}</>);
    const bunnies = ([0, 1, 2, 3] as const).map((d) => at(d).match(/hh-bunny/g)?.length ?? 0);
    expect(bunnies).toEqual([0, 2, 4, 6]);
    expect(at(0)).toBe('');
    expect(at(3, true)).not.toContain('hh-bunny');
    expect(at(0, true)).toContain('hh-spark');
  });
});

describe('a photo on its way', () => {
  it('keeps its shape, never grows, and fits what the server keeps', () => {
    expect(sized(4032, 3024, 1600)).toEqual({ w: 1600, h: 1200 });
    expect(sized(3024, 4032, 1600)).toEqual({ w: 1200, h: 1600 });
    expect(sized(640, 480, 1600)).toEqual({ w: 640, h: 480 });
    expect(sized(9000, 2, 1600)).toEqual({ w: 1600, h: 1 });
    expect(Math.max(...Object.values(sized(8000, 6000)))).toBe(rules.PHOTO_MAX_SIDE);
  });
});

describe('the room they share', () => {
  const bare = { loft: false, nook: false };
  const piece = (id: string, kind: art.ItemKind): roomRules.RoomItem => ({ id, kind, name: id, rarity: 'common', art: { type: 'pixels', palette: ['#000000'], rows: ['0'] }, w: 1, h: 1, got: '2027-01-01', how: 'purchase' });
  const block = (x: number, y: number, w = 1, h = 1): roomRules.Standing => ({ itemId: `b${x}-${y}`, surface: 'floor', x, y, turn: 0, w, h });

  it('offers only the reader’s own pieces that are not standing, furniture first', () => {
    const mine = [piece('poster', 'wall'), piece('lamp', 'furniture'), piece('bed', 'furniture'), piece('tag', 'title' as art.ItemKind)];
    const standing = [{ ...block(0, 0), itemId: rules.pieceKey('mira', 'bed') }, { ...block(2, 0), itemId: rules.pieceKey('ben', 'lamp') }];
    expect(shelfOf({ me: 'mira', mine, standing }).map((i) => i.id)).toEqual(['lamp', 'poster']);
  });

  it('reads whose a piece is from its name in the room', () => {
    expect(ownerOf(rules.pieceKey('ben', 'furniture:bed'))).toEqual({ handle: 'ben', itemId: 'furniture:bed' });
  });

  it('stands eight roommates on eight tiles, near the middle, none on a piece or right behind another', () => {
    const standing = [block(0, 0, 2, 1), block(3, 2)];
    for (let n = 2; n <= rules.MAX_PEOPLE; n += 1) {
      const at = standingTiles({ layout: bare, standing }, n);
      expect(new Set(at.map((t) => `${t.x}:${t.y}`)).size).toBe(n);
      expect(at).not.toContainEqual({ x: 3, y: 2 });
      for (const a of at) for (const b of at) expect(a !== b && a.x - b.x === 1 && a.y - b.y === 1).toBe(false);
    }
    expect(standingTiles({ layout: bare, standing: [] }, 2).every((t) => t.x >= 2 && t.x <= 5)).toBe(true);
  });

  it('stands one person where their own room would, and fits who it can in a packed one', () => {
    const view = { layout: bare, standing: [] };
    expect(standingTiles(view, 1)).toEqual([standingTile(view)]);
    const packed = { layout: bare, standing: Array.from({ length: 4 }, (_, y) => block(0, y, 8, 1)) };
    expect(standingTiles(packed, 8).length).toBeLessThanOrEqual(8);
    expect(standingTiles({ layout: bare, standing: Array.from({ length: 5 }, (_, y) => block(0, y, 8, 1)) }, 3)).toEqual([]);
  });

  it('draws every roommate in with the furniture, back to front', () => {
    const layers = layersOf(bare, [], new Set(), { x: 3, y: 2 }, [{ x: 1, y: 1 }, { x: 5, y: 4 }]);
    expect(layers.me).toBeGreaterThan(0);
    expect(layers.more).toHaveLength(2);
    expect(layers.more[0]!).toBeLessThan(layers.me!);
    expect(layers.more[1]!).toBeGreaterThan(layers.me!);
  });
});
