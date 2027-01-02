import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { character, valentine } from '@quad/core';
import { ValentineHeart } from './valentine-art';
import { LOOKS, StoryPicture, reunionOf, sceneOf, waitingOf } from './valentine-story-art';
import { JOIN_STEPS, JoinStep, NO_MATCH, ValentinePlay, ValentineScreen, dateLabel, dayLabel, draftOf, entryOf, momentLabel, reach, refreshIn, stepDone, type JoinDraft, type RoomProps } from './valentine-room';

/** Who the page is told is signed in. */
const reader = vi.hoisted(() => ({ player: null as unknown }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: reader.player, refresh: () => Promise.resolve() }) }));

type View = valentine.ValentineView;

const count = (html: string, part: string) => html.split(part).length - 1;
const season = valentine.seasonFrom('2027-01-31', 'America/New_York');
const TAGLINE = 'One dating sim. One real match.';

/** Every card of the given days answered with its first option. */
const played = (...days: number[]): valentine.Answers => Object.fromEntries(valentine.ROUNDS.filter((r) => days.includes(r.day)).flatMap((r) => r.cards.map((c) => [c.id, 0])));
/** The short version, whole. */
const short: valentine.Answers = Object.fromEntries(valentine.ANCHORS.map((c) => [c.id, 0]));
const entry: valentine.Entry = { gender: 'woman', into: ['man'], goal: 'open', contact: { kind: 'instagram', value: 'night.owl' } };

function open(over: Partial<View> = {}): View {
  const round = over.round ?? 3;
  return { phase: 'open', season, round, standing: 'player', seat: 'on', route: 'LX', answers: {}, entry: null, ...over };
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

  it('asks the server again at campus midnight while the days bring scenes, so an open page never sits on yesterday', () => {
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
  it('inks a band for each day played, colors in a day answered only in the short version, and leaves the rest paper', () => {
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

  it('draws the other half as not known yet, or not there: a match is never a heart, it is a person', () => {
    const unknown = renderToStaticMarkup(<ValentineHeart done={[]} />);
    expect(unknown).toContain('stroke-dasharray');
    expect(unknown).toContain('>?</text>');
    const none = renderToStaticMarkup(<ValentineHeart done={[]} other="none" />);
    expect(none).not.toMatch(/data-half|stroke-dasharray|>\?<\/text>/);
    expect(count(none, 'fill="#0b0d1c" transform="translate(6 6)"')).toBe(1);
  });
});

describe("Valentine's room: before anyone plays", () => {
  it('has one heading, the picture before the words, and a line that is read out, in every state', () => {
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
      const art = html.search(/vl-heart|vr-picture/);
      expect(art).toBeGreaterThan(-1);
      expect(art).toBeLessThan(html.indexOf('vl-line'));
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

describe("Valentine's room: the days", () => {
  const MINA = { [valentine.WHO]: 1 };
  const you = character.STARTERS[0]!;

  it('opens on the bus beside an empty seat, with the first day to play and, apart from it, getting matched', () => {
    const html = draw(open());
    expect(html).toContain(renderToStaticMarkup(<StoryPicture scene={waitingOf({ you, route: 'LX' })} />));
    expect(line(html)).toBe('Day 1. On the LX.');
    expect(keys(html)).toEqual(['Play', 'Get matched']);
    expect(html).toContain('<p class="vl-small">Playing does not sign you up. If you join, how you played picks your match.</p>');
    // Nobody who has given nothing is offered a way to leave or change it, hearts, or a day to look back on.
    expect(html).not.toMatch(/Leave|Change|vr-hearts|vr-days|vr-text/);
  });

  it('shows where the two of them are next, how close they are, and what was texted last', () => {
    const answers = { ...MINA, ...played(1) };
    const html = draw(open({ answers }));
    expect(line(html)).toBe(`Day 2. ${valentine.STORY[1]!.name}.`);
    expect(html).toContain(renderToStaticMarkup(<StoryPicture scene={sceneOf({ day: 2, seat: 'on', rider: LOOKS['mina']!, you, route: 'LX', picks: [], after: false })} />));
    expect(html).toContain(`aria-label="${valentine.heartsOf(answers)} of 10 hearts"`);
    expect(html).toContain('<p class="vr-text"><b>Mina</b>');
    expect(html).toContain(valentine.STORY[0]!.text[valentine.CAST[1]!.voice]);
    // A player who only plays has given their story, and can take it back without joining.
    expect(keys(html)).toEqual(['Play', 'Get matched', 'Leave']);
  });

  it('lets any open day be played again, and none that is not out yet', () => {
    const html = draw(open({ answers: { ...MINA, ...played(1) } }));
    const days = [...html.matchAll(/<button[^>]*class="vr-day"[^>]*>/g)].map((m) => m[0]);
    expect(days).toHaveLength(valentine.GAME_DAYS);
    expect(days.map((d) => d.includes('disabled=""'))).toEqual(days.map((_, i) => i >= 3));
    expect(days.filter((d) => d.includes('data-done=""'))).toHaveLength(1);
    expect(days[0]).toContain('aria-label="Day 1. On the LX"');
  });

  it('says when the next day opens once every open one is played, and that the last one was the last', () => {
    const done = draw(open({ answers: { ...MINA, ...played(1, 2, 3) } }));
    expect(line(done)).toBe('Done for today.');
    expect(done).toContain('Day 4 opens at midnight.');
    expect(keys(done)).toEqual(['Get matched', 'Leave']);
    const last = draw(open({ round: 14, answers: { ...MINA, ...played(...valentine.STORY.map((s) => s.day)) } }));
    expect(line(last)).toBe('Done for today.');
    expect(last).toContain('That was the last day.');
  });

  it('counts what stands between a player who joined and the pool, then says they are in and when matches come out', () => {
    const some = draw(open({ entry, answers: { ...MINA, ...played(1) } }));
    expect(keys(some)).toEqual(['Play', 'Short version', 'Change', 'Leave']);
    expect(some).toContain(`<p class="vl-small">${valentine.GAME_DAYS - 1} days left to be in the pool. The short version is one moment of each.</p>`);
    const inPool = draw(open({ entry, answers: { ...MINA, ...short } }));
    expect(keys(inPool)).toEqual(['Play', 'Change', 'Leave']);
    expect(inPool).toMatch(/You are in\. Matches come out February 1[45]\./);
    // What they gave is not printed back on the stage.
    expect(inPool).not.toMatch(/night\.owl|instagram/i);
  });

  it('shows a refusal from the server in its own words, where the small line is', () => {
    expect(draw(open(), { note: 'The days are over for this year.' })).toContain('<p class="vl-small">The days are over for this year.</p>');
  });

  it('asks who it is with before the first day and never after, and goes from there to the day', () => {
    const first = draw(open(), { screen: { at: 'day', day: 1 } });
    expect(first).toContain('I am into');
    expect(draw(open({ entry }), { screen: { at: 'day', day: 1 } })).toContain('class="vr-who"');
    expect(draw(open({ entry }), { screen: { at: 'short' } })).toContain('class="vr-who"');
    const day = draw(open({ answers: MINA }), { screen: { at: 'day', day: 2 } });
    expect(day).not.toMatch(/vr-who|I am into/);
    expect(day).toContain(`<span>Day 2. ${valentine.STORY[1]!.name}</span>`);
    expect(count(day, '<h1')).toBe(1);
  });

  it('runs the short version as the key moment of each day, skipping the ones there are', () => {
    const screen: RoomProps['screen'] = { at: 'short' };
    const html = draw(open({ entry, answers: { ...MINA, ...played(1) } }), { screen });
    expect(html).toContain('<span class="vl-count">2/14</span>');
    const held = valentine.ANCHORS[1]!.id;
    const after = draw(open({ entry, answers: { ...MINA, ...played(1), [held]: 0 } }), { screen, held: { card: held, split: null } });
    expect(after).toContain('<span class="vl-count">2/14</span>');
    expect(keys(after)).toEqual(['Next', 'Back']);
  });

  it('goes home, not to a day, when it is not out, when nothing is left of the short version, or when the days are over', () => {
    for (const html of [draw(open({ answers: MINA }), { screen: { at: 'day', day: 9 } }), draw(open({ entry, answers: { ...MINA, ...short } }), { screen: { at: 'short' } })]) {
      expect(html).toContain('vr--home');
    }
    expect(draw(open({ phase: 'matching', round: 0, answers: MINA }), { screen: { at: 'day', day: 3 } })).not.toContain('vr-picture');
  });

  it('teaches it at the bus stop, from the first Play and from the corner at any time', () => {
    const html = draw(open(), { screen: { at: 'practice' } });
    expect(html).toContain('<span>The bus stop</span>');
    expect(html).toContain('data-place="stop"');
    expect(draw(open())).toContain('How to play');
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
    expect(html).toContain('<p class="vl-small">How you played picks your match. The two of you see up to three things you both did. Who you are into is never shown.</p>');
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
  const inPool = { entry, answers: short, round: 0 } as const;

  it('says when matches come out between the last day and the reveal, and tells each player where they stand', () => {
    const waiting = draw(open({ phase: 'matching', ...inPool }));
    expect(line(waiting)).toMatch(/^Matches come out February 1[45] at \d{1,2}:00 [AP]M\.$/);
    expect(waiting).toContain('<p class="vl-small">You are in.</p>');
    expect(keys(waiting)).toEqual(['Leave']);
    const unfinished = draw(open({ phase: 'matching', entry, answers: played(3), round: 0 }));
    expect(line(unfinished)).toBe('The last bus is gone.');
    expect(unfinished).toContain('You joined without playing every day, so you are not in the pool.');
    const never = draw(open({ phase: 'matching', round: 0 }));
    expect(line(never)).toBe('The last bus is gone.');
    expect(never).toMatch(/Matches come out February 1[45] at \d{1,2}:00 [AP]M for players who joined\./);
    expect(keys(never)).toEqual([]);
    const alone = draw(open({ phase: 'matching', answers: played(3), round: 0 }));
    expect(keys(alone)).toEqual(['Leave']);
    // Nothing more can be answered or joined.
    for (const html of [waiting, unfinished, never]) expect(html).not.toMatch(/>Play<|Get matched|Short version|vl-card/);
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

  it('shows a match as the person in the seat beside them, their handle, how alike, the one contact they chose and what both did', () => {
    const html = draw(open({ phase: 'revealed', ...inPool, match: matched }));
    expect(line(html)).toBe('@moth');
    expect(html).toContain('<p class="vl-small">You played 11 of 14 moments the same way.</p>');
    expect(html).toContain('<a class="vl-key" href="https://www.instagram.com/moth.light/" target="_blank" rel="noopener noreferrer nofollow">Instagram: @moth.light</a>');
    expect(html).toContain('<ul class="vl-both" aria-label="You both did">');
    expect(count(html, '<li>')).toBe(2);
    expect(html).toContain('<span class="vl-small">Twenty dollars. One night. Where to?</span><span>Diner at 2 AM</span>');
    // A card with no prompt of its own is just the pick.
    expect(html).toContain('<li><span>Beach</span></li>');
    // The other player is looking at the same thing, and is told so: their handle, their contact, the same moments.
    expect(html).toContain('They see your handle and character, the contact you chose and these same moments.');
    // Report, block and leave are always there.
    expect(keys(html)).toEqual(['Instagram: @moth.light', 'Report', 'Block', 'Leave']);
  });

  it('seats the two of them together on the bus, and puts nobody there when there is no match', () => {
    const mine = character.STARTERS[1]!;
    const html = draw(open({ phase: 'revealed', ...inPool, match: matched }), { look: mine });
    expect(html).toContain(renderToStaticMarkup(<StoryPicture scene={reunionOf({ you: mine, them: matched.look, route: 'LX' })} />));
    expect(html).toContain('<span>You look up. So do they.</span>');
    for (const match of [undefined, { state: 'gone' }, { state: 'none', reason: 'nobody' }, { state: 'out' }] as const) {
      expect(draw(open({ phase: 'revealed', ...inPool, ...(match ? { match } : {}) }), { look: mine })).not.toContain('vr-picture');
    }
    expect(draw(open({ phase: 'matching', ...inPool }), { look: mine })).not.toContain('vr-picture');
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
    expect(html).not.toContain('same moments');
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
    expect(joined).toContain('You joined without playing every day.');
    expect(keys(joined)).toEqual(['Leave']);
  });
});
