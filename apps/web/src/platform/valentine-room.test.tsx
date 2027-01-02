import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { character, valentine } from '@quad/core';
import { Whole } from './character';
import { ValentineHeart } from './valentine-art';
import { JOIN_STEPS, JoinStep, NO_MATCH, ValentinePlay, ValentineScreen, cardsLeft, dateLabel, dayLabel, draftOf, entryOf, momentLabel, nextRound, reach, refreshIn, stepDone, type JoinDraft, type RoomProps } from './valentine-room';

/** Who the page is told is signed in. */
const reader = vi.hoisted(() => ({ player: null as unknown }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: reader.player, refresh: () => Promise.resolve() }) }));

type View = valentine.ValentineView;

const count = (html: string, part: string) => html.split(part).length - 1;
const season = valentine.seasonFrom('2027-01-31', 'America/New_York');
const TAGLINE = 'Fourteen games to find a match.';

/** Every card of the given days answered with its first option. */
const played = (...days: number[]): valentine.Answers => Object.fromEntries(valentine.ROUNDS.filter((r) => days.includes(r.day)).flatMap((r) => r.cards.map((c) => [c.id, 0])));
/** The short survey, whole. */
const surveyed: valentine.Answers = Object.fromEntries(valentine.ANCHORS.map((c) => [c.id, 0]));
const entry: valentine.Entry = { gender: 'woman', into: ['man'], goal: 'open', contact: { kind: 'instagram', value: 'night.owl' } };

function open(over: Partial<View> = {}): View {
  const round = over.round ?? 3;
  return { phase: 'open', season, round, standing: 'player', rounds: valentine.ROUNDS.filter((r) => r.day <= round), survey: valentine.ANCHORS, answers: {}, entry: null, ...over };
}
const draw = (view: View | null, over: Partial<RoomProps> = {}): string => renderToStaticMarkup(<ValentineScreen tagline={TAGLINE} state="ready" view={view} {...over} />);
/** The words on the keys, in the order they are drawn. */
const keys = (html: string): string[] => [...html.matchAll(/<(?:button|a)[^>]*class="vl-key[^"]*"[^>]*>(.*?)<\/(?:button|a)>/g)].map((m) => m[1] ?? '');
const line = (html: string): string => /<p class="vl-line"[^>]*>(.*?)<\/p>/.exec(html)?.[1] ?? '';

describe("Valentine's room: the small rules", () => {
  it('names a campus day, and a moment on the clock of whoever reads it', () => {
    expect(dayLabel('2027-01-31')).toBe('January 31');
    expect(dayLabel('2027-02-01')).toBe('February 1');
    expect(season.revealAt).toBe('2027-02-14T15:00:00.000Z');
    expect(dateLabel(season.revealAt, 'America/New_York')).toBe('February 14');
    expect(momentLabel(season.revealAt, 'America/New_York')).toBe('February 14 at 10:00 AM');
    // The same moment is the afternoon in London and the next morning in Tokyo.
    expect(momentLabel(season.revealAt, 'Europe/London')).toBe('February 14 at 3:00 PM');
    expect(momentLabel(season.revealAt, 'Asia/Tokyo')).toBe('February 15 at 12:00 AM');
  });

  it("plays today's game first, then the earliest one still open, and nothing once every card is answered", () => {
    const rounds = valentine.ROUNDS.slice(0, 3);
    expect(nextRound(rounds, 3, {})?.day).toBe(3);
    expect(nextRound(rounds, 3, played(3))?.day).toBe(1);
    expect(nextRound(rounds, 3, played(1, 3))?.day).toBe(2);
    expect(nextRound(rounds, 3, played(1, 2, 3))).toBeNull();
    const first = valentine.ROUNDS[0]!;
    expect(cardsLeft(first.cards, {})).toHaveLength(first.cards.length);
    expect(cardsLeft(first.cards, { [first.cards[0]!.id]: 1 }).map((c) => c.id)).toEqual(first.cards.slice(1).map((c) => c.id));
    // An answer that is not one of the card's options does not count as answered.
    expect(cardsLeft(first.cards, { [first.cards[0]!.id]: 99 })).toHaveLength(first.cards.length);
  });

  it('turns the contact a match chose into the one link that opens it', () => {
    expect(reach({ kind: 'instagram', value: 'night.owl' })).toEqual({ where: 'Instagram', label: '@night.owl', href: 'https://www.instagram.com/night.owl/' });
    expect(reach({ kind: 'snapchat', value: 'night-owl' })).toEqual({ where: 'Snapchat', label: 'night-owl', href: 'https://www.snapchat.com/add/night-owl' });
    expect(reach({ kind: 'phone', value: '+17325550100' })).toEqual({ where: 'Text', label: '(732) 555-0100', href: 'sms:+17325550100' });
    expect(reach({ kind: 'phone', value: '+442079460000' })).toEqual({ where: 'Text', label: '+442079460000', href: 'sms:+442079460000' });
  });

  it('asks the server again when matches come out, and every few seconds until the campus is paired', () => {
    const reveal = Date.parse(season.revealAt);
    const waiting = { phase: 'matching', season, standing: 'player', match: undefined } as const;
    expect(refreshIn(null, reveal)).toBeNull();
    expect(refreshIn(waiting, reveal - 60_000)).toBe(61_000);
    // The clock passed the moment and the server still says matching: try again shortly.
    expect(refreshIn(waiting, reveal + 5)).toBe(20_000);
    // Further off than a browser timer can hold: left to the next visit.
    expect(refreshIn(waiting, reveal - 30 * 86_400_000)).toBeNull();
    expect(refreshIn({ ...waiting, phase: 'revealed' }, reveal + 5)).toBe(20_000);
    expect(refreshIn({ ...waiting, phase: 'revealed', match: { state: 'out' } }, reveal + 5)).toBeNull();
    expect(refreshIn({ ...waiting, phase: 'revealed', standing: 'visitor' }, reveal + 5)).toBeNull();
  });

  it('asks the server again at campus midnight while the days bring games, so an open page never sits on yesterday', () => {
    const turnsAt = '2027-02-14T05:00:00.000Z';
    const midnight = Date.parse(turnsAt);
    for (const phase of ['soon', 'open'] as const) {
      const lastDay = { phase, season, standing: 'player', match: undefined, turnsAt } as const;
      expect(refreshIn(lastDay, midnight - 3_600_000), phase).toBe(3_601_000);
      expect(refreshIn(lastDay, midnight + 5), phase).toBe(20_000);
      expect(refreshIn({ ...lastDay, turnsAt: undefined }, midnight - 5), phase).toBeNull();
    }
  });

  it('is a new room for each reader, so nothing one player typed is ever up for the next', () => {
    const roomOf = (player: unknown) => {
      reader.player = player;
      return ValentinePlay({ tagline: TAGLINE }).key;
    };
    const ana = roomOf({ card: { handle: 'ana' }, joinedAt: '2026-12-01T00:00:00Z' });
    const ben = roomOf({ card: { handle: 'ben' }, joinedAt: '2026-12-02T00:00:00Z' });
    const nobody = roomOf(null);
    expect(new Set([ana, ben, nobody]).size).toBe(3);
    // The same reader, read again, keeps their room and whatever is half done in it.
    expect(roomOf({ card: { handle: 'ana' }, joinedAt: '2026-12-01T00:00:00Z' })).toBe(ana);
  });

  it('says why there is no match in three different sentences, none of them a promise', () => {
    expect(new Set(Object.values(NO_MATCH)).size).toBe(3);
    expect(Object.keys(NO_MATCH).sort()).toEqual(['low', 'nobody', 'taken']);
    for (const text of Object.values(NO_MATCH)) expect(text).not.toMatch(/next time|soon|sorry|!/i);
  });
});

describe("Valentine's heart as it fills", () => {
  it('inks a band for each day played, colors in a day answered only in the survey, and leaves the rest paper', () => {
    const html = renderToStaticMarkup(<ValentineHeart done={[1, 3]} begun={[1, 2, 3, 4]} />);
    expect(count(html, '<rect ')).toBe(valentine.GAME_DAYS);
    expect(count(html, 'data-done=""')).toBe(2);
    expect(html).toMatch(/fill="#e8112d" data-day="1" data-done=""/);
    expect(html).toMatch(/fill="#e8112d" data-day="3" data-done=""/);
    // A day that is done is never also drawn as only begun.
    expect(count(html, 'data-begun=""')).toBe(2);
    expect(html).toMatch(/fill="#ff6b8a" data-day="2" data-begun=""/);
    expect(html).toMatch(/fill="#ff6b8a" data-day="4" data-begun=""/);
    expect(count(html, 'fill="#ffd3df"')).toBe(valentine.GAME_DAYS - 4);
  });

  it('draws the other half three ways: not known yet, there, and not there', () => {
    const unknown = renderToStaticMarkup(<ValentineHeart done={[]} />);
    expect(unknown).toContain('stroke-dasharray');
    expect(unknown).toContain('>?</text>');
    const matched = renderToStaticMarkup(<ValentineHeart done={[]} other="matched" />);
    expect(matched).toContain('data-half="matched"');
    expect(matched).not.toContain('stroke-dasharray');
    expect(matched).not.toContain('>?</text>');
    // A half that is there casts a shadow like the first; one that is not casts none.
    expect(count(matched, 'fill="#0b0d1c" transform="translate(6 6)"')).toBe(2);
    const none = renderToStaticMarkup(<ValentineHeart done={[]} other="none" />);
    expect(none).not.toMatch(/data-half|stroke-dasharray|>\?<\/text>/);
    expect(count(none, 'fill="#0b0d1c" transform="translate(6 6)"')).toBe(1);
  });
});

describe("Valentine's room: before anyone plays", () => {
  it('has one heading, the heart before the words, and a line that is read out, in every state', () => {
    const states: string[] = [
      draw(null, { state: 'loading' }),
      draw(null, { state: 'closed' }),
      draw(null, { state: 'error', error: 'Too many requests.' }),
      draw({ phase: 'soon', season, round: 0, standing: 'visitor' }),
      draw({ phase: 'open', season, round: 3, standing: 'visitor' }),
      draw({ phase: 'open', season, round: 3, standing: 'age' }),
      draw({ phase: 'open', season, round: 3, standing: 'minor' }),
      draw(open()),
      draw(open({ phase: 'matching', round: 0 })),
      draw(open({ phase: 'revealed', round: 0 })),
      draw(open({ phase: 'revealed', round: 0, match: { state: 'out' } })),
    ];
    for (const html of states) {
      expect(count(html, '<h1')).toBe(1);
      expect(html).toContain('<h1 class="vl-name">Valentine</h1>');
      expect(html.indexOf('vl-heart')).toBeGreaterThan(-1);
      expect(html.indexOf('vl-heart')).toBeLessThan(html.indexOf('vl-line'));
      expect(count(html, 'class="vl-line" role="status"')).toBe(1);
      // No em dash anywhere a player reads (docs/DESIGN.md).
      expect(html).not.toContain('—');
    }
  });

  it('loading, closed and failed each say one thing; only a failure has a key, and it tries again', () => {
    const loading = draw(null, { state: 'loading' });
    expect(line(loading)).toBe('Loading…');
    expect(loading).toContain('aria-busy="true"');
    expect(keys(loading)).toEqual([]);
    const closed = draw(null, { state: 'closed' });
    expect(line(closed)).toBe('Closed for now.');
    expect(closed).toContain(TAGLINE);
    expect(keys(closed)).toEqual([]);
    const failed = draw(null, { state: 'error', error: 'Too many requests.' });
    expect(line(failed)).toBe('Too many requests.');
    expect(keys(failed)).toEqual(['Try again']);
    expect(line(draw(null, { state: 'error' }))).toBe('Something went wrong. Try again.');
    // Ready with nothing to show is still loading, never an empty stage.
    expect(line(draw(null))).toBe('Loading…');
  });

  it('says the day it opens while it is coming, with nothing to press', () => {
    const html = draw({ phase: 'soon', season, round: 0, standing: 'player' });
    expect(line(html)).toBe('Opens January 31.');
    expect(html).toContain(TAGLINE);
    expect(html).not.toMatch(/<button|<a |<input/);
  });

  it('asks a visitor to sign in, and sends an account that is not past the line to it before anything else', () => {
    const visitor = draw({ phase: 'open', season, round: 3, standing: 'visitor' });
    expect(line(visitor)).toBe('Sign in to play.');
    expect(visitor).toContain('<a class="vl-key" href="/signin">Sign in</a>');
    const age = draw({ phase: 'open', season, round: 3, standing: 'age' });
    expect(line(age)).toBe('Valentine is 18 and over.');
    // One way on, to the line first run ends with: nobody is asked to pick an age (ADR-0059).
    expect(age).toContain('<a class="vl-key" href="/start?next=%2Fvalentine">');
    expect(keys(age)).toEqual(['Go on']);
    expect(age).not.toMatch(/Under 18|older\?/);
    // No card, no question about who they are into, nothing of the game before the answer.
    expect(age).not.toMatch(/vl-card|Get matched|Play</);
    const minor = draw({ phase: 'open', season, round: 3, standing: 'minor' });
    expect(line(minor)).toBe('Valentine is 18 and over.');
    expect(minor).toContain('The rest of the arcade is yours.');
    expect(keys(minor)).toEqual([]);
    expect(minor).not.toMatch(/<button|<a |<input/);
  });
});

describe("Valentine's room: the days of the game", () => {
  it("offers today's game and, apart from it, getting matched; playing signs nobody up", () => {
    const html = draw(open());
    expect(line(html)).toBe('Day 3. Finish the text.');
    expect(keys(html)).toEqual(['Play', 'Get matched']);
    expect(html).toContain('<p class="vl-small">Playing does not sign you up. If you join, your answers pick your match.</p>');
    // Nobody who has given nothing is offered a way to leave or change it.
    expect(html).not.toMatch(/Leave|Change/);
    // The heart has a band for each day and none is inked yet.
    expect(count(html, 'data-day=')).toBe(valentine.GAME_DAYS);
    expect(html).not.toContain('data-done=""');
  });

  it('moves to a day that was missed once today is played, and says it is still open', () => {
    const html = draw(open({ answers: played(3) }));
    expect(line(html)).toBe('Day 1. First week.');
    expect(html).toContain('<p class="vl-small">Still open.</p>');
    // A player who only plays has given their answers, and can take them back without joining.
    expect(keys(html)).toEqual(['Play', 'Get matched', 'Leave']);
    expect(count(html, 'data-done=""')).toBe(1);
    expect(html).toMatch(/data-day="3" data-done=""/);
  });

  it('says when the next game opens once every open game is played, and that the last one was the last', () => {
    const done = draw(open({ answers: played(1, 2, 3) }));
    expect(line(done)).toBe('Done for today.');
    expect(done).toContain('The next game opens at midnight.');
    expect(keys(done)).toEqual(['Get matched', 'Leave']);
    const all = valentine.ROUNDS.map((r) => r.day);
    const last = draw(open({ round: 14, answers: played(...all) }));
    expect(line(last)).toBe('Done for today.');
    expect(last).toContain('That was the last game.');
  });

  it('counts what stands between a player who joined and the pool, then says they are in and when matches come out', () => {
    const some = draw(open({ entry, answers: played(3) }));
    expect(keys(some)).toEqual(['Play', 'Finish the survey', 'Change', 'Leave']);
    expect(some).toContain(`<p class="vl-small">${valentine.GAME_DAYS - 1} left to be in the pool.</p>`);
    const inPool = draw(open({ entry, answers: surveyed }));
    expect(keys(inPool)).toEqual(['Play', 'Change', 'Leave']);
    expect(inPool).toMatch(/You are in\. Matches come out February 1[45]\./);
    // The survey colors in every band; none is inked until that day's whole game is played.
    expect(count(inPool, 'data-begun=""')).toBe(valentine.GAME_DAYS);
    expect(inPool).not.toContain('data-done=""');
    // What they gave is not printed back on the stage.
    expect(inPool).not.toMatch(/night\.owl|instagram/i);
  });

  it('shows a refusal from the server in its own words, where the small line is', () => {
    const html = draw(open(), { note: 'The games are over for this year.' });
    expect(html).toContain('<p class="vl-small">The games are over for this year.</p>');
  });
});

describe("Valentine's room: a card", () => {
  const day3 = valentine.ROUNDS[2]!;
  const day1 = valentine.ROUNDS[0]!;

  it('puts one card on the stage with one press an option, and says which day and how far in', () => {
    const html = draw(open(), { screen: { at: 'round', day: 3 } });
    expect(count(html, '<h1')).toBe(1);
    expect(html).toContain(`<span>Day 3. ${day3.name}</span>`);
    expect(html).toContain(`<span class="vl-count">1/${day3.cards.length}</span>`);
    expect(html).toContain(`data-kind="${day3.kind}"`);
    expect(count(html, 'class="vl-opt"')).toBe(day3.cards[0]!.options.length);
    expect(count(html, 'aria-pressed="false"')).toBe(day3.cards[0]!.options.length);
    expect(html).not.toContain('disabled=""');
    // Nothing to move on with until the card is answered.
    expect(keys(html)).toEqual(['Back']);
    // The card took the heart's place: one picture at a time.
    expect(html).not.toContain('vl-heart');
  });

  it('draws what they texted as a bubble on a Finish the text card, and a flag card in two tones', () => {
    expect(day3.kind).toBe('text');
    const text = draw(open(), { screen: { at: 'round', day: 3 } });
    expect(text).toContain(`<p class="vl-said">${day3.cards[0]!.prompt}</p>`);
    expect(day1.kind).toBe('flag');
    const flag = draw(open(), { screen: { at: 'round', day: 1 } });
    expect(flag).toContain('class="vl-prompt"');
    expect(flag).toMatch(/data-tone="good" aria-pressed="false"[^>]*><span class="vl-opt-text">Green flag<\/span>/);
    expect(flag).toMatch(/data-tone="bad" aria-pressed="false"[^>]*><span class="vl-opt-text">Red flag<\/span>/);
  });

  it('keeps an answered card up with the pick pressed, every option spent, and the way on', () => {
    const first = day3.cards[0]!;
    const html = draw(open({ answers: { [first.id]: 1 } }), { screen: { at: 'round', day: 3 }, held: { card: first.id, split: null } });
    expect(html).toContain(`<span class="vl-count">1/${day3.cards.length}</span>`);
    expect(count(html, 'aria-pressed="true"')).toBe(1);
    expect(count(html, 'class="vl-opt"')).toBe(count(html, 'disabled=""'));
    expect(keys(html)).toEqual(['Next', 'Back']);
    // Too few answers for a split: no share is drawn and no number is invented.
    expect(html).not.toMatch(/vl-share|--share|%/);
  });

  it("shows the campus's split on the answered card when the server sends one, and Done on the last card", () => {
    const answers = played(3);
    const last = day3.cards.at(-1)!;
    const split = last.options.map((_, i) => (i === 0 ? 100 - 12 * (last.options.length - 1) : 12));
    const html = draw(open({ answers }), { screen: { at: 'round', day: 3 }, held: { card: last.id, split } });
    expect(html).toContain(`<span class="vl-count">${day3.cards.length}/${day3.cards.length}</span>`);
    expect(count(html, 'class="vl-share"')).toBe(last.options.length);
    expect(html).toContain(`--share:${split[0]}%`);
    expect(html).toContain(`<span class="vl-share">${split[0]}%</span>`);
    expect(keys(html)).toEqual(['Done', 'Back']);
  });

  it('runs the short survey as the first card of each day, skipping the ones already answered', () => {
    const html = draw(open({ entry, answers: played(3) }), { screen: { at: 'survey' } });
    expect(html).toContain('<span>Short survey</span>');
    expect(html).toContain(`<span class="vl-count">2/${valentine.GAME_DAYS}</span>`);
    // The first card still open is day 1's, drawn as its own kind of game.
    expect(html).toContain(`data-kind="${day1.kind}"`);
    expect(html).toContain(day1.cards[0]!.prompt);
  });

  it('goes home, not to a card, when a deck has nothing left or the games are over', () => {
    const none = draw(open({ answers: played(3) }), { screen: { at: 'round', day: 3 } });
    expect(none).not.toContain('vl-card');
    expect(line(none)).toBe('Day 1. First week.');
    const over = draw(open({ phase: 'matching', round: 0 }), { screen: { at: 'round', day: 3 } });
    expect(over).not.toContain('vl-card');
    // A day the server has not opened is not drawn from the page's own copy of the bank.
    const early = draw(open(), { screen: { at: 'round', day: 9 } });
    expect(early).not.toContain('vl-card');
  });
});

describe("Valentine's room: joining", () => {
  const empty = draftOf(null);
  const full: JoinDraft = { gender: 'woman', into: ['man', 'nonbinary'], goal: 'open', kind: 'snapchat', value: 'night-owl' };
  const step = (n: number, draft: JoinDraft, over: { editing?: boolean; note?: string; busy?: boolean } = {}): string => renderToStaticMarkup(<JoinStep step={n} draft={draft} {...over} />);

  it('starts empty for a new player and from what they said for one changing it', () => {
    expect(empty).toEqual({ gender: null, into: [], goal: null, kind: 'instagram', value: '' });
    expect(draftOf(entry)).toEqual({ gender: 'woman', into: ['man'], goal: 'open', kind: 'instagram', value: 'night.owl' });
    expect(JOIN_STEPS).toBe(5);
  });

  it('lets a step be passed only once it has what it asks for', () => {
    expect([0, 1, 2, 3, 4].map((n) => stepDone(n, empty))).toEqual([false, false, false, true, false]);
    expect([0, 1, 2, 3, 4].map((n) => stepDone(n, full))).toEqual([true, true, true, true, true]);
    expect(stepDone(4, { ...full, value: '   ' })).toBe(false);
  });

  it('sends exactly what was asked, and that the player was shown where the contact goes', () => {
    const sent = entryOf(full);
    expect(sent).toEqual({ gender: 'woman', into: ['man', 'nonbinary'], goal: 'open', contact: { kind: 'snapchat', value: 'night-owl' }, shown: true });
    // What the page sends is what the server's own reader accepts.
    expect(valentine.readEntry(sent)).toEqual({ gender: 'woman', into: ['man', 'nonbinary'], goal: 'open', contact: { kind: 'snapchat', value: 'night-owl' } });
  });

  it('asks one thing a screen: who I am, who I am into, what I want, and where my match reaches me', () => {
    const asked = [0, 1, 2, 3].map((n) => step(n, empty));
    expect(asked.map((html) => /<p class="vl-prompt">(.*?)<\/p>/.exec(html)?.[1])).toEqual(['I am', 'I am into', 'Looking for', 'My match gets my']);
    expect(asked.map((html) => [...html.matchAll(/class="vl-opt-text">(.*?)</g)].map((m) => m[1]))).toEqual([
      ['Man', 'Woman', 'Nonbinary'],
      ['Men', 'Women', 'Nonbinary people'],
      ['Casual', 'Serious', 'Open to either'],
      ['Instagram', 'Snapchat', 'Number'],
    ]);
    asked.forEach((html, n) => {
      expect(count(html, '<h1')).toBe(1);
      expect(html).toContain('<span>Get matched</span>');
      expect(html).toContain(`<span class="vl-count">${n + 1}/5</span>`);
      expect(keys(html)).toEqual(['Next', 'Back']);
      // Nothing is typed, and nothing is sent, before the last screen.
      expect(html).not.toMatch(/<input|<form|type="submit"/);
    });
    // Who a player is into is asked directly and can be more than one.
    expect(asked[1]).toContain('<p class="vl-small">Pick all that fit.</p>');
    // The first three wait for an answer; where to be reached starts on Instagram.
    expect(asked.map((html) => /class="vl-key" disabled=""/.test(html))).toEqual([true, true, true, false]);
    expect(count(asked[3]!, 'aria-pressed="true"')).toBe(1);
  });

  it('shows what is picked as pressed, more than one where more than one fits', () => {
    expect(step(0, full)).toMatch(/aria-pressed="true"><span class="vl-opt-text">Woman</);
    expect(count(step(0, full), 'aria-pressed="true"')).toBe(1);
    expect(count(step(1, full), 'aria-pressed="true"')).toBe(2);
    expect(step(3, full)).toMatch(/aria-pressed="true"><span class="vl-opt-text">Snapchat</);
    for (const n of [0, 1, 2]) expect(step(n, full)).not.toContain('class="vl-key" disabled=""');
  });

  it('takes the contact last, names what it is for, and says plainly who sees it right above the key that sends it', () => {
    const html = step(4, full);
    expect(html).toContain('<label class="vl-prompt" for="vl-contact">My Snapchat</label>');
    expect(html).toMatch(/<input id="vl-contact" class="vl-input" placeholder="username"[^>]*value="night-owl"/);
    expect(html).toContain('<p class="vl-line">Only your match sees it.</p>');
    // It says what the match does see as plainly as what they do not.
    expect(html).toContain('<p class="vl-small">Your answers pick your match. The two of you see up to three you both gave. Who you are into is never shown.</p>');
    expect(valentine.BOTH_MAX).toBe(3);
    expect(html.indexOf('Only your match sees it.')).toBeLessThan(html.indexOf('>Join<'));
    // The key sends the card's form, so Enter on a phone's keyboard does the same thing.
    expect(html).toContain('<form id="vl-join" class="vl-card" data-kind="contact">');
    expect(html).toMatch(/<button type="submit" form="vl-join" class="vl-key">Join<\/button>/);
    expect(keys(html)).toEqual(['Join', 'Back']);
    expect(step(4, { ...full, kind: 'phone', value: '' })).toMatch(/placeholder="\(732\) 555-0100"[^>]*inputMode="tel"/);
    expect(step(4, { ...full, kind: 'phone', value: '' })).toContain('>My number</label>');
    expect(step(4, { ...full, kind: 'instagram', value: '' })).toMatch(/placeholder="@handle"/);
  });

  it('cannot be sent empty or twice, says Save when changing, and shows a refusal by the key', () => {
    expect(step(4, { ...full, value: '' })).toMatch(/<button type="submit" form="vl-join" class="vl-key" disabled="">Join</);
    expect(step(4, full, { busy: true })).toMatch(/class="vl-key" disabled="">Join</);
    expect(keys(step(4, full, { editing: true }))).toEqual(['Save', 'Back']);
    expect(step(4, full, { note: 'That does not look like a Snapchat username.' })).toContain('<p class="vl-note" role="alert">That does not look like a Snapchat username.</p>');
  });

  it('opens on its first screen from the room, for a new player and for one changing what they gave', () => {
    const fresh = draw(open(), { screen: { at: 'join' } });
    expect(fresh).toContain('<p class="vl-prompt">I am</p>');
    expect(count(fresh, 'aria-pressed="true"')).toBe(0);
    const again = draw(open({ entry }), { screen: { at: 'join' } });
    expect(again).toMatch(/aria-pressed="true"><span class="vl-opt-text">Woman</);
    // Joining is over once the games are: the screen is not drawn after the last day.
    expect(draw(open({ phase: 'matching', round: 0 }), { screen: { at: 'join' } })).not.toContain('Get matched');
  });
});

describe("Valentine's room: the fourteenth", () => {
  const inPool = { entry, answers: surveyed, round: 0 } as const;

  it('says when matches come out between the last game and the reveal, and tells each player where they stand', () => {
    const waiting = draw(open({ phase: 'matching', ...inPool }));
    expect(line(waiting)).toMatch(/^Matches come out February 1[45] at \d{1,2}:00 [AP]M\.$/);
    expect(waiting).toContain('<p class="vl-small">You are in.</p>');
    expect(keys(waiting)).toEqual(['Leave']);
    const unfinished = draw(open({ phase: 'matching', entry, answers: played(3), round: 0 }));
    expect(line(unfinished)).toBe('The games are over.');
    expect(unfinished).toContain('You joined without finishing the survey, so you are not in the pool.');
    const never = draw(open({ phase: 'matching', round: 0 }));
    expect(line(never)).toBe('The games are over.');
    expect(never).toMatch(/Matches come out February 1[45] at \d{1,2}:00 [AP]M for players who joined\./);
    expect(keys(never)).toEqual([]);
    const alone = draw(open({ phase: 'matching', answers: played(3), round: 0 }));
    expect(keys(alone)).toEqual(['Leave']);
    // Nothing more can be answered or joined.
    for (const html of [waiting, unfinished, never]) expect(html).not.toMatch(/>Play<|Get matched|Finish the survey|vl-card/);
  });

  it('waits out loud while the campus is being paired', () => {
    const html = draw(open({ phase: 'revealed', ...inPool }));
    expect(line(html)).toBe('Matching…');
    expect(html).toContain('aria-busy="true"');
    expect(keys(html)).toEqual([]);
  });

  const matched: valentine.MatchView = {
    state: 'matched',
    handle: 'moth',
    look: character.STARTERS[4]!,
    contact: { kind: 'instagram', value: 'moth.light' },
    shared: 14,
    agreed: 11,
    both: [
      { prompt: 'Twenty dollars. One night. Where to?', answer: 'Diner at 2 AM' },
      { prompt: '', answer: 'Beach' },
    ],
  };

  it('shows a match as a whole heart, their handle, how alike, the one contact they chose and what both picked', () => {
    const html = draw(open({ phase: 'revealed', ...inPool, match: matched }));
    expect(html).toContain('data-half="matched"');
    expect(line(html)).toBe('@moth');
    expect(html).toContain('<p class="vl-small">11 of 14 the same.</p>');
    expect(html).toContain('<a class="vl-key" href="https://www.instagram.com/moth.light/" target="_blank" rel="noopener noreferrer nofollow">Instagram: @moth.light</a>');
    expect(html).toContain('<ul class="vl-both" aria-label="You both picked">');
    expect(count(html, '<li>')).toBe(2);
    expect(html).toContain('<span class="vl-small">Twenty dollars. One night. Where to?</span><span>Diner at 2 AM</span>');
    // A card with no prompt of its own is just the pick.
    expect(html).toContain('<li><span>Beach</span></li>');
    // The other player is looking at the same thing, and is told so: their handle, their contact, the same picks.
    expect(html).toContain('They see your handle and character, the contact you chose and these same picks.');
    // Report, block and leave are always there.
    expect(keys(html)).toEqual(['Instagram: @moth.light', 'Report', 'Block', 'Leave']);
  });

  it('stands the two of them in front of the heart, the player first, both glad, and nobody when there is no match', () => {
    const mine = character.STARTERS[1]!;
    const glad = (look: string): string => renderToStaticMarkup(<Whole look={look} over={{ eyes: 5, mouth: 4 }} />);
    const pair = (html: string): string | undefined => /<div class="vl-pair">(.*?)<\/div>/s.exec(html)?.[1];
    expect(pair(draw(open({ phase: 'revealed', ...inPool, match: matched }), { look: mine }))).toBe(glad(mine) + glad(matched.look));
    // One to a half: the line the heart closed on (100, moved 8) is the middle of the stage they are centered on.
    const [x = 0, , wide = 0] = (/class="vl-heart" viewBox="([^"]+)"/.exec(renderToStaticMarkup(<ValentineHeart other="matched" />))?.[1] ?? '').split(' ').map(Number);
    expect(x + wide / 2).toBe(108);
    // Until there is a match, and when there is none, no second person is drawn or hinted at.
    for (const match of [undefined, { state: 'gone' }, { state: 'none', reason: 'nobody' }, { state: 'out' }] as const) {
      expect(pair(draw(open({ phase: 'revealed', ...inPool, ...(match ? { match } : {}) }), { look: mine }))).toBeUndefined();
    }
    for (const phase of ['open', 'matching'] as const) expect(pair(draw(open({ phase, ...inPool }), { look: mine }))).toBeUndefined();
  });

  it('hands over nothing about the match that the server did not send: no gender, no orientation, no score', () => {
    const html = draw(open({ phase: 'revealed', ...inPool, match: matched }));
    const said = html.replace(/<svg.*?<\/svg>/gs, '').replace(/<dialog.*?<\/dialog>/gs, '');
    expect(said).not.toMatch(/\bwoman\b|\bman\b|nonbinary|\binto\b|casual|serious|%|score|compatib/i);
    // The player's own contact is not printed either.
    expect(said).not.toContain('night.owl');
  });

  it('opens a number in the texting app and never in a new tab', () => {
    const html = draw(open({ phase: 'revealed', ...inPool, match: { ...matched, contact: { kind: 'phone', value: '+17325550100' }, both: [] } }));
    expect(html).toContain('<a class="vl-key" href="sms:+17325550100">Text: (732) 555-0100</a>');
    expect(html).not.toContain('vl-both');
    expect(html).toContain('They see your handle and character, and the contact you chose.');
    expect(html).not.toContain('same picks');
  });

  it('tells the truth when there is no match, in the reason the engine gave, with half a heart', () => {
    for (const reason of ['nobody', 'low', 'taken'] as const) {
      const html = draw(open({ phase: 'revealed', ...inPool, match: { state: 'none', reason } }));
      expect(line(html)).toBe('No match this year.');
      expect(html).toContain(`<p class="vl-small">${NO_MATCH[reason]}</p>`);
      expect(html).not.toMatch(/data-half|stroke-dasharray/);
      expect(html).not.toContain('@');
      expect(keys(html)).toEqual(['Leave']);
    }
  });

  it('says a match who left is gone, and shows nothing of them', () => {
    const html = draw(open({ phase: 'revealed', ...inPool, match: { state: 'gone' } }));
    expect(line(html)).toBe('Your match is no longer here.');
    expect(html).toContain('Nothing of yours is shown to them.');
    expect(html).not.toMatch(/data-half|instagram\.com|sms:|@/);
    expect(keys(html)).toEqual(['Leave']);
  });

  it('tells a player who was not in the pool why, by what they did', () => {
    const played3 = draw(open({ phase: 'revealed', round: 0, answers: played(3), match: { state: 'out' } }));
    expect(line(played3)).toBe('You were not in the pool.');
    expect(played3).toContain('You played without joining.');
    expect(keys(played3)).toEqual(['Leave']);
    const neither = draw(open({ phase: 'revealed', round: 0, match: { state: 'out' } }));
    expect(neither).toContain('You did not join.');
    expect(keys(neither)).toEqual([]);
    const joined = draw(open({ phase: 'revealed', round: 0, entry, answers: played(3), match: { state: 'out' } }));
    expect(joined).toContain('You joined without finishing the survey.');
    expect(keys(joined)).toEqual(['Leave']);
  });
});

describe("Valentine's room on the day of the bus", () => {
  const ride = { seat: 'on', route: 'LX' } as const;
  const day10: RoomProps['screen'] = { at: 'round', day: valentine.RIDE_DAY };
  const day = (over: Partial<View> = {}): View => open({ round: 10, ride, ...over });
  const rode = valentine.rideAnswers([0, 0, 0, 0, 0, 0, 0, 0]);

  it('opens the ride from the same key as any day, and never its moments as cards', () => {
    expect(line(draw(day()))).toBe('Day 10. Date on the bus.');
    expect(draw(day(), { screen: day10 })).toContain('>Get on</button>');
    const joined = draw(day({ entry }), { screen: day10 });
    expect(joined).toContain('class="vr-picture"');
    expect(joined).not.toContain('class="vl-card"');
  });

  it("asks the day's survey card as one of two in the short survey, where there is no bus", () => {
    const rest = Object.fromEntries(Object.entries(surveyed).filter(([id]) => id !== 'tempo'));
    const html = draw(day({ answers: rest, entry }), { screen: { at: 'survey' } });
    expect(html).toContain('data-kind="either"');
    expect(html).toContain('Calm and steady');
  });

  it('inks the band for a ride, and offers another only after one', () => {
    expect(keys(draw(day({ answers: surveyed })))).not.toContain('Ride again');
    const html = draw(day({ answers: rode }));
    expect(html).toMatch(/data-day="10" data-done=""/);
    expect(keys(html)).toContain('Ride again');
    // The bus stops running when the games do.
    expect(keys(draw(open({ phase: 'matching', answers: rode })))).not.toContain('Ride again');
  });
});
