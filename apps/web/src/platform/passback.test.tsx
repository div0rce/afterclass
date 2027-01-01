// Pass It Back's page (docs/PASSBACK.md): what a flick means, the one line, and that a phone lying in the
// open never says who its owner is.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';
import { ENDINGS, GAME_NAMES, SCREENS } from './party';
import { lineFor, letGo, PassbackEnding, PassbackScreen, ROLES } from './passback';
import { ahead, left } from './passback-clock';

const x = party.exam;
type View = party.exam.PassbackView;
type You = NonNullable<View['you']>;
const NAMES = ['ana', 'ben', 'cat', 'dee', 'eli'];
const you = (over: Partial<You> = {}): You => ({ brain: 3, role: 'snitch', left: 3, strikes: 0, caught: false, paper: Array(10).fill(null), ways: Array.from({ length: 10 }, (_, i) => (i < 5 ? ['head' as const] : [])), work: null, things: [], edges: [{ way: 'right', handle: 'ben', dark: false }], tas: [], gift: null, vote: null, ...over });
const view = (over: Partial<View> = {}): View => ({ phase: 'exam', endsAt: 100_000, seats: NAMES.map((handle) => ({ handle, dark: false, caught: false })), passed: null, votes: 0, questions: Array.from({ length: 10 }, (_, i) => `Question text ${i}`), you: you(), ...over });
const room = (v: View): party.RoomView => ({ code: 'BCDF', seq: 1, now: 10_000, you: { handle: 'ana', host: true, playing: v.you !== null }, members: [], room: 12, games: [], game: { id: 'passback', n: 1, deadline: null, view: v }, last: null });
const draw = (v: View): string => renderToStaticMarkup(<PassbackScreen room={room(v)} move={() => Promise.resolve('')} />);

describe('letting go of a thing', () => {
  const at = { x: 180, y: 500, w: 360, h: 700 };
  it('sends a quick flick the way it was flicked', () => {
    expect(letGo({ dx: 60, dy: 10, ms: 80 }, at)).toBe('right');
    expect(letGo({ dx: -60, dy: 10, ms: 80 }, at)).toBe('left');
    expect(letGo({ dx: 4, dy: -80, ms: 100 }, at)).toBe('up');
    expect(letGo({ dx: 4, dy: 80, ms: 100 }, at)).toBe('down');
  });
  it('sends a slow drag only once it reaches an edge', () => {
    expect(letGo({ dx: 100, dy: 0, ms: 900 }, at)).toBeNull();
    expect(letGo({ dx: 160, dy: 0, ms: 900 }, { ...at, x: 340 })).toBe('right');
  });
  it('lays a slow drag up on the paper, and a nudge back where it was', () => {
    expect(letGo({ dx: 0, dy: -200, ms: 1_000 }, { ...at, y: 300 })).toBe('paper');
    expect(letGo({ dx: 6, dy: 6, ms: 20 }, at)).toBeNull();
  });
});

describe('the screen', () => {
  const everyRole = Object.keys(ROLES) as party.exam.Role[];
  it('says nothing of a role in any state of play, and looks the same for every role', () => {
    for (const phase of ['ready', 'exam', 'vote'] as const) {
      const pages = everyRole.map((role) => draw(view({ phase, you: you({ role, left: role === 'snitch' ? 3 : 0 }) })));
      expect(new Set(pages).size, phase).toBe(1);
      for (const role of everyRole) expect(pages[0]).not.toContain(ROLES[role].name);
    }
  });
  it('gives each of the ten questions a key that says what it asks and what a hold does', () => {
    const html = draw(view({ you: you({ paper: ['A', ...Array(9).fill(null)] as You['paper'] }) }));
    expect(html.match(/class="psb-q"/g)).toHaveLength(10);
    expect(html).toContain('Question 1. Question text 0 Answered A. Tap to write a note.');
    expect(html).toContain('Question 2. Question text 1 Hold to answer.');
    expect(html).toContain('Question 10. Question text 9 You can’t get this one alone.');
  });
  it('shows a TA on the way and a TA who is here, and none before their shadow', () => {
    const ta = (at: number): string => draw(view({ you: you({ tas: [{ id: 1, at, from: 'left' }] }) }));
    expect(ta(10_000 + 5_000)).not.toContain('psb-ta');
    expect(ta(10_000 + 900)).toContain('data-state="near"');
    expect(ta(10_000 - 100)).toContain('data-state="here"');
  });
  it('lets somebody who came late watch, with nobody named as anything', () => {
    const html = draw(view({ you: null }));
    expect(html).toContain('You&#x27;re in the next one.');
    expect(html).not.toMatch(/snitch|saboteur|friend/i);
  });
  it('has a screen, an ending and a name in the room', () => {
    expect([SCREENS, ENDINGS, GAME_NAMES].every((m) => 'passback' in m && 'spacebus' in m)).toBe(true);
  });
});

describe('the one line', () => {
  const v = view();
  it('tells a first-timer the next thing to do', () => {
    expect(lineFor(v, you(), 0, null, null)).toBe('Hold a bright one.');
    expect(lineFor(v, you({ ways: Array(10).fill([]) }), 0, null, null)).toBe('Yell for the sheet.');
    expect(lineFor(v, you({ paper: ['A', ...Array(9).fill(null)] as You['paper'] }), 0, null, null)).toBe('Tap an answer to make a note.');
    expect(lineFor(v, you({ paper: ['A', ...Array(9).fill(null)] as You['paper'], things: [{ id: 1, kind: 'note', q: 3, letter: 'B', under: false }] }), 0, null, null)).toBe('Tap a note to copy it. Flick it to pass it.');
  });
  it('says what got you, and only for a moment', () => {
    expect(lineFor(v, you({ strikes: 1 }), 1_000, null, { kind: 'strike', at: 0 })).toBe('Strike. They took your notes.');
    expect(lineFor(v, you({ strikes: 1 }), 4_000, null, { kind: 'strike', at: 0 })).toBe('Hold a bright one.');
    expect(lineFor(v, you({ strikes: x.STRIKES, caught: true }), 0, null, null)).toBe('You’re out. Keep passing.');
  });
});

describe('the lobby afterwards', () => {
  const end = (over: Partial<party.exam.PassbackEnding> = {}): string => renderToStaticMarkup(<PassbackEnding last={{ gameId: 'passback', n: 1, results: [], ending: { passed: true, calledOff: false, sitters: [{ handle: 'ana', role: 'snitch', brain: 5, right: 9, caught: false, votes: 2 }, { handle: 'ben', role: 'cheater', brain: 1, right: 4, caught: true, votes: 0 }], ...over } }} />);
  it('says who everybody was', () => {
    expect(end()).toContain('The row passed');
    expect(end()).toContain('>Snitch<');
    expect(end()).toContain('>Out<');
    expect(end({ passed: false, calledOff: true })).toContain('Exam called off');
  });
  it('draws nothing for an ending it does not know', () => {
    expect(renderToStaticMarkup(<PassbackEnding last={{ gameId: 'passback', n: 1, results: [] }} />)).toBe('');
  });
});

describe('the clock', () => {
  it('trusts the picture that got here fastest', () => {
    expect(ahead(null, 1_000, 900)).toBe(100);
    expect(ahead(100, 2_000, 1_950)).toBe(100);
    expect(ahead(100, 3_000, 2_850)).toBe(150);
  });
  it('counts in minutes and seconds and never below nothing', () => {
    expect([left(142_000), left(60_001), left(900), left(-5)]).toEqual(['2:22', '1:01', '0:01', '0:00']);
  });
});
