// The Common Ground page (docs/GROUND.md §8), one state at a time: what each step shows and, as much, what
// it must not: no options before the promise, never a computer passed off as a student, and words that
// neither guess at somebody's pronouns nor carry a dash. Played for real by scripts/e2e-ground.mjs.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { character, ground as g } from '@quad/core';
import { GroundRoom } from './ground';
import { PLACE_LINES, PLACE_NAMES, askLine, deedOf, endingLine, morningLine, needLine, nextLine, optionWords, shortLine, shortName, skyLine, truthLine, visitorWords, wolvesLine, wordLine } from './ground-words';

const state = vi.hoisted(() => ({ player: undefined as unknown, view: null as unknown, error: null as string | null }));
vi.mock('./player', async (real) => ({ ...(await real<typeof import('./player')>()), usePlayer: () => ({ player: state.player }) }));
vi.mock('./api', async (real) => ({ ...(await real<typeof import('./api')>()), useApi: (path: string | null) => ({ data: path ? state.view : null, error: state.error, status: 0, reload: () => undefined }) }));
vi.mock('next/navigation', () => ({ usePathname: () => '/ground', useRouter: () => ({ push: () => undefined }) }));

const card = { handle: 'ben', look: character.STARTERS[1]!, frame: null } as unknown as NonNullable<g.Partner['card']>;
const BEN: g.Partner = { card, computer: false };
const COMPUTER: g.Partner = { card: null, computer: true };
const WOOD: g.Ask = { good: 'wood', n: 6 };
const EVERY: readonly g.Option[] = [{ do: 'send', good: 'wood', n: 6 }, { do: 'lean' }, { do: 'rest' }, { do: 'chop' }, { do: 'hut' }, { do: 'share' }, { do: 'leave' }, { do: 'watch' }, { do: 'settle', good: 'food', n: 3 }, ...(['sled', 'path', 'smokehouse', 'tower'] as const).map((what) => ({ do: 'build' as const, what }))];

const me: NonNullable<g.View['me']> = { day: 41, health: 7, huts: 1, things: [], wood: 14, food: 9, tonight: { wood: 6, food: 2 }, storm: false, stormIn: 3 };
const camp = (over: Partial<g.CampView>): g.CampView => ({
  id: 'c1', day: 4, partner: BEN, tookOver: false, step: 'answer', morning: null, haul: { wood: 3, food: 0, back: true }, theirAsk: WOOD, answer: null, options: null, pick: null, myAsk: { good: 'food', n: 2 },
  theirAnswer: null, wish: { good: 'food', n: 3 }, theyAreDone: false, mayMoveOn: false,
  places: [{ place: 'woods', most: 'wood' }, { place: 'river', most: 'food' }], went: null, sky: 'clear', wolves: false, wolvesNext: false, visitor: null, dealt: false, word: { mine: [], theirs: [] }, owed: { byMe: null, byThem: null }, ...over,
});
const view = (over: Partial<g.View>): g.View => ({ open: true, now: 1, best: 12, at: 'start', looking: null, me: null, camp: null, over: null, ...over });
const shown = (v: g.View | null, open = true): string => {
  state.view = v;
  return renderToStaticMarkup(<GroundRoom open={open} />).replace(/&#x27;/g, "'");
};
const at = (c: Partial<g.CampView>, m: Partial<typeof me> = {}): string => shown(view({ at: 'camp', me: { ...me, ...m }, camp: camp(c) }));

beforeEach(() => {
  state.player = { card: { handle: 'ana', look: character.STARTERS[0]! } };
  state.error = null;
});

describe('the door', () => {
  it('says so while the game is off, and offers no Play', () => {
    const out = shown(null, false);
    expect(out).toContain("isn't open yet");
    expect(out).not.toContain('>Play<');
    // The API can close it while the page is open.
    expect(shown(view({ open: false }))).toContain("isn't open yet");
  });

  it('asks a visitor to sign in, a new player to play, and somebody mid-run to carry on', () => {
    state.player = null;
    expect(shown(null)).toContain('Sign in');
    state.player = { card: { handle: 'ana', look: character.STARTERS[0]! } };
    expect(shown(view({ best: 0 }))).toContain('>Play<');
    expect(shown(view({ best: 0 }))).not.toContain('Your best');
    const back = shown(view({ me }));
    expect(back).toContain('>Carry on<');
    expect(back).toContain('Day 41. 14 wood, 9 food.');
    expect(back).toContain('Your best is 12 days.');
  });
});

describe('a day', () => {
  it('shows what they need and three ways to answer, and not a word of what can be done', () => {
    const out = at({});
    expect(out).toContain('@ben needs 6 wood.');
    for (const key of ['Okay', 'No', 'Say nothing']) expect(out).toContain(`>${key}<`);
    expect(out).not.toContain('gr-option');
    // Options that came early would still not be drawn.
    expect(at({ options: [EVERY[0]!, EVERY[1]!] })).not.toContain('gr-option');
  });

  it('shows two options once the promise is made', () => {
    const out = at({ step: 'choose', answer: 'okay', options: [EVERY[0]!, EVERY[6]!] });
    expect(out.match(/class="gr-option"/g)).toHaveLength(2);
    expect(out).toContain('You said okay to 6 wood.');
    expect(out).toContain('Take everything and go');
  });

  it('starts the ask at what would help, and keeps it in bounds', () => {
    const out = at({ step: 'ask' });
    expect(out).toContain('Ask for 3 food');
    expect(at({ step: 'ask', wish: { good: 'wood', n: 1 } })).toMatch(/aria-label="One less" disabled/);
    expect(at({ step: 'ask', wish: { good: 'wood', n: g.MOST_ASKED } })).toMatch(/aria-label="One more" disabled/);
  });

  it('waits without hurrying anybody, and lets go only when the server says', () => {
    const out = at({ step: 'done' });
    expect(out).toContain('Waiting for @ben.');
    expect(out).toContain('Nothing happens without you.');
    expect(out).not.toContain('>Move on<');
    expect(at({ step: 'done', mayMoveOn: true })).toContain('>Move on<');
  });

  it('calls the computer the computer, everywhere, and gives it nothing to block or report', () => {
    const out = at({ partner: COMPUTER });
    expect(out).toContain('>Computer<');
    expect(out).toContain('The computer needs 6 wood.');
    expect(out).not.toContain('@');
    expect(out).not.toContain('ac-menu');
    expect(at({ partner: COMPUTER, tookOver: true, step: 'gather' })).toContain('The computer took their place.');
  });

  it('warns of a storm the day before and on the day', () => {
    expect(at({ step: 'gather' }, { stormIn: 1 })).toContain('Storm tomorrow');
    expect(at({ step: 'gather' }, { storm: true })).toContain('<b>Storm tonight</b> Tonight: 6 wood, 2 food');
    expect(at({ step: 'gather' })).not.toContain('Storm');
  });

  it('tells the morning what they said, what they did and what it cost', () => {
    const morning: g.Morning = { answer: 'okay', did: { do: 'rest' }, kept: false, asked: WOOD, mine: { got: { wood: 0, food: 0 }, lost: { wood: 0, food: 0 }, took: { wood: 0, food: 0 }, burned: { wood: 1, food: 2 }, short: ['wood'], change: -3, kept: false }, myDeed: { do: 'rest' }, storm: false, wolves: false };
    const out = at({ step: 'gather', morning });
    expect(out).toContain('@ben said okay to 6 wood, then rested.');
    expect(out).toContain('−3 health');
    expect(out).toContain('Not enough wood.');
    // Nothing is a number nobody has to read.
    expect(at({ step: 'gather', morning: { ...morning, mine: { ...morning.mine, short: [], change: 0 } } })).not.toContain('data-way');
  });
});

describe('days that differ', () => {
  it('sends you to one of the places there are, and says which is new', () => {
    const out = at({ step: 'gather', places: [{ place: 'den', most: 'food' }, { place: 'river', most: 'wood' }] }, { day: 5 });
    expect(out.match(/class="gr-place"/g)).toHaveLength(2);
    expect(out).toContain("The bear's den");
    expect(out.match(/<em>New<\/em>/g)).toHaveLength(1);
    expect(out).toContain('Mostly wood');
    // Somebody who lost the page on the way goes back to where they were going, not to the other place.
    const back = at({ step: 'gather', went: 1 });
    expect(back).toContain('data-place="river"');
    expect(back).not.toContain('data-place="woods"');
  });

  it('names one thing to last for: what opens next, or your best when that is nearer', () => {
    expect([nextLine(1, 0), nextLine(4, 0), nextLine(9, 30), nextLine(19, 0), nextLine(20, 0)]).toEqual(['Day 3: the river', "Day 5: the bear's den", 'Day 10: the deep woods', 'Day 20: a watchtower', null]);
    expect([nextLine(11, 12), nextLine(13, 12), nextLine(14, 12), nextLine(31, 12)]).toEqual(['Day 13 beats your best', 'Tonight beats your best', 'Day 20: a watchtower', null]);
  });

  it('says what is in the sky, and wolves before anything', () => {
    const line = (c: Partial<g.CampView>, m: Partial<typeof me> = {}): string | null => skyLine(camp(c), { ...me, ...m });
    expect([line({ wolves: true }), line({ wolves: true }, { storm: true }), line({ sky: 'frost' }), line({ wolvesNext: true }), line({})]).toEqual(['Wolves tonight', 'Wolves and a storm tonight', 'Cold snap', 'Wolves tomorrow', null]);
  });

  it('offers a swap only to somebody who can pay for it, and once', () => {
    const visitor: g.Visitor = { who: 'trader', wants: { good: 'food', n: 3 }, gives: { good: 'wood', n: 5 } };
    expect(at({ step: 'gather', visitor })).toContain('A trader offers 5 wood.');
    expect(at({ step: 'gather', visitor })).not.toMatch(/disabled="">Swap/);
    expect(at({ step: 'gather', visitor }, { food: 2 })).toMatch(/disabled="">Swap for 3 food/);
    expect(at({ step: 'gather', visitor, dealt: true })).not.toContain('trader');
  });

  it('asks for the watch on the night the wolves come, and for nothing else the evening before', () => {
    const out = at({ step: 'answer', theirAsk: g.WATCH, myAsk: g.WATCH, wolves: true });
    expect(out).toContain('Will you keep watch tonight?');
    expect(out).toContain('Keep watch with me.');
    expect(at({ step: 'done', wolvesNext: true })).toContain('Wolves tomorrow. You have each asked the other to watch.');
  });

  it('shows what is owed both ways, and tells a string of lanterns to whoever cannot see it', () => {
    expect(at({ owed: { byMe: WOOD, byThem: null } } as Partial<g.CampView>)).toContain('You still owe them 6 wood.');
    expect(at({ word: { mine: ['kept', 'late'], theirs: ['broken', 'part'] } })).toContain('Your last promises: kept, kept late. Their last promises: broken, kept in part.');
  });
});

describe('the end', () => {
  const them = (over: Partial<g.StoryDay['them']>): g.StoryDay => {
    const side: g.StoryDay['them'] = { asked: WOOD, answer: 'okay', options: [EVERY[2]!, EVERY[3]!], pick: 0, had: false, kept: false, ...over };
    return { day: 40, them: side, you: side };
  };

  it('counts the days, and shows what the other one was really offered', () => {
    const out = shown(view({ at: 'over', best: 41, over: { ending: 'robbed', partner: BEN, together: 4, lasted: 41, newBest: true, story: [{ ...them({}), day: 39 }, them({})] }, me }));
    expect(out).toContain('41 days');
    expect(out).toContain('@ben took everything and left.');
    expect(out).toContain('Your best yet.');
    // The day that ended it comes first.
    expect(out.indexOf('<b>40</b>')).toBeGreaterThan(0);
    expect(out.indexOf('<b>40</b>')).toBeLessThan(out.indexOf('<b>39</b>'));
    expect(out).toContain('Said okay to 6 wood. Never had it.');
    expect(out).toMatch(/data-picked="">Rest/);
    expect(out).toContain('>Find somebody new<');
  });

  it('offers a new run after the last night, and never a shop', () => {
    const out = shown(view({ at: 'over', best: 41, over: { ending: 'died', partner: COMPUTER, together: 1, lasted: 1, newBest: false, story: [] } }));
    expect(out).toContain('1 day<');
    expect(out).toContain('>Start again<');
    expect(out).not.toMatch(/store|ticket|buy/i);
  });

  it('tells each kind of day apart', () => {
    const line = (over: Partial<g.StoryDay['them']>): string => truthLine(them(over).them);
    expect(line({ kept: true, had: true, options: [EVERY[0]!, EVERY[2]!] })).toBe('Said okay to 6 wood. Sent it.');
    expect(line({ had: true, options: [{ do: 'send', good: 'wood', n: 2 }, EVERY[2]!] })).toBe('Said okay to 6 wood. Sent 2 wood.');
    expect(line({})).toBe('Said okay to 6 wood. Never had it.');
    expect(line({ had: true, pick: 1, options: [EVERY[0]!, EVERY[2]!] })).toBe("Said okay to 6 wood. Could have. Didn't.");
    expect(line({ had: true })).toBe('Said okay to 6 wood. Never got the chance.');
    expect(line({ answer: 'no', had: true })).toBe('Said no to 6 wood. Had it.');
    expect(line({ answer: 'silent', had: true, options: [EVERY[0]!, EVERY[2]!] })).toBe("Didn't answer about 6 wood. Sent 6 wood anyway.");
  });
});

it('every sentence the game can put together is plain: no dash, no guess at who somebody is', () => {
  const lines: string[] = [];
  for (const o of EVERY) {
    lines.push(shortName(o), deedOf(o));
    for (const said of ['okay', 'no', 'silent', null] as const) for (const asked of [g.WATCH, WOOD, { good: 'food', n: 2 } as const, { good: 'wood', n: 12 } as const]) lines.push(optionWords(o, asked, said).name, optionWords(o, asked, said).line);
    for (const answer of ['okay', 'no', 'silent'] as const) {
      for (const partner of [BEN, COMPUTER]) {
        lines.push(morningLine({ answer, did: o, kept: false, asked: WOOD } as g.Morning, partner), morningLine({ answer, did: o, kept: true, asked: WOOD } as g.Morning, partner));
        for (const had of [true, false]) lines.push(truthLine({ asked: WOOD, answer, options: [o, EVERY[2]!], pick: 0, had, kept: false }));
      }
    }
  }
  for (const ending of ['died', 'left', 'robbed', 'widowed', 'moved'] as const) for (const partner of [BEN, COMPUTER, { card: null, computer: false }]) lines.push(endingLine({ ending, partner }));
  for (const answer of ['okay', 'no', 'silent'] as const) for (const kept of [true, false]) lines.push(truthLine({ asked: g.WATCH, answer, options: [{ do: 'watch' }, { do: 'rest' }], pick: kept ? 0 : 1, had: true, kept }));
  for (const took of [{ wood: 0, food: 0 }, { wood: 2, food: 2 }, { wood: 0, food: 4 }]) lines.push(wolvesLine({ wolves: true, mine: { took } } as g.Morning)!);
  for (const v of [{ who: 'dog', wants: g.DOG_EATS }, { who: 'trader', wants: WOOD, gives: { good: 'food', n: 4 } }] as g.Visitor[]) lines.push(visitorWords(v).line, visitorWords(v).key);
  lines.push(...Object.values(PLACE_NAMES), ...Object.values(PLACE_LINES), askLine(g.WATCH), askLine(WOOD), needLine(g.WATCH, BEN), needLine(WOOD, COMPUTER), wordLine('Your', ['kept', 'broken']));
  lines.push(shortLine(['wood'])!, shortLine(['wood', 'food'])!);
  for (const line of lines) {
    expect(line).not.toBe('');
    expect(line).not.toMatch(/[—–]|undefined|null|\b(he|she|his|her|him|hers)\b/i);
  }
});
