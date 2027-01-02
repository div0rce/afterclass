// A playable moment on the page (docs/MOMENTS.md, docs/FEED.md §7.14): what each game's card draws,
// what it asks for, where it leads, and that every word on it comes from a stored number.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { moments, type feed } from '@quad/core';
import { tileOf } from './character';
import { MIX_ROOM, momentUsable } from './feed-mix';
import { leaveFor, metOf, momentHref, momentRoom, plateOf, throwsOf, useMoment } from './feed-moment';
import { Stored } from './feed-stored';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }) }));

const LOOK = '15002105000010id00100d000011ad0b110b003';
const ana = { handle: 'ana', look: LOOK, accent: null, avatar: null, frame: null } as unknown as moments.MomentCard['owner'];
const card = (over: Partial<moments.MomentCard>): moments.MomentCard => ({
  moment: 'm1', game: 'daily', type: 'beat', owner: ana, facts: { score: 1240 }, tally: { tried: 0, beat: 0 }, relation: null, hook: { kind: 'plain' }, play: {}, ...over,
});
const DAILY = card({});
const QUICK = card({ game: 'quick', type: 'ghost', facts: { streak: 6 }, hook: { kind: 'streak', n: 6 } });
const RPS = card({ game: 'rps', type: 'replay', facts: { behind: 2 }, hook: { kind: 'comeback', behind: 2 }, play: { mine: 0, theirs: 2, need: 3, throws: 4 } });
const QUAD = card({ game: 'quad', type: 'turf', facts: { held: 41 }, play: { part: 'top-left' } });
const QUAD_URL = 'https://quad.example.test';

function Drawn({ of, quadUrl = QUAD_URL }: { readonly of: moments.MomentCard; readonly quadUrl?: string | null }) {
  const view = useMoment(of, quadUrl, () => undefined, () => undefined);
  return <div data-state={view.state}>{view.scene}{view.info}</div>;
}
const html = (of: moments.MomentCard, quadUrl: string | null = QUAD_URL): string => renderToStaticMarkup(<Drawn of={of} quadUrl={quadUrl} />);
const count = (text: string, part: string): number => text.split(part).length - 1;

describe('a moment card before it is played', () => {
  it('a daily score leads into the daily game, with the score on the plate', () => {
    const out = html(DAILY);
    expect(out).toContain('Beat @ana&#x27;s 1,240 today.');
    expect(out).toContain('Play today&#x27;s five');
    expect(plateOf(DAILY)).toBe('1,240');
    expect(out).not.toContain('fd-pick');
  });

  it('a streak is thrown at in the card: three places, three throws to pick from, and no way to send yet', () => {
    const out = html(QUICK);
    expect(out).toContain('End @ana&#x27;s 6-win streak.');
    expect(count(out, 'data-empty="true"')).toBe(3);
    expect(count(out, 'class="fd-pick"')).toBe(3);
    expect(out).not.toContain('fd-key');
    expect(plateOf(QUICK)).toBe('x6');
  });

  it('a match is picked up where it stood, with a place for each throw it has left', () => {
    const out = html(RPS);
    expect(out).toContain('@ana was 2 down, and won.');
    expect(out).toContain('Take @ana&#x27;s seat at 0-2.');
    expect(count(out, 'data-empty="true"')).toBe(4);
    expect(plateOf(RPS)).toBe('0-2');
  });

  it('ground on Quad names the part and leads to the canvas on the game host', () => {
    const out = html(QUAD);
    expect(out).toContain('@ana holds the top-left of Quad with 41 pixels.');
    // Nine of the 81 squares are theirs.
    expect(count(out, 'class="fd-a-blink"')).toBe(9);
  });

  it('a Squirrels win leads into the game, with the fries that were left on the plate', () => {
    const win = card({ game: 'squirrels', facts: { score: 14 }, play: { computer: true } });
    const out = html(win);
    expect(out).toContain('@ana beat the computer with 14 fries left. Win with more.');
    expect(out).toContain('Play Squirrels');
    expect(plateOf(win)).toBe('14');
  });

  it("a Last Bus score leads into the game, with the points to beat", () => {
    const run = card({ game: 'bus', facts: { score: 1240 }, play: {} });
    const out = html(run);
    expect(out).toContain('@ana caught the last bus with 1,240 points.');
    expect(out).toContain('Beat it');
    expect(momentHref('bus', null)).toBe('/bus?run=today');
    expect(momentRoom('bus')).toBe('bus');
  });

  it('an Eyes Down run is a grade to beat, written the way a GPA is', () => {
    const out = html(card({ game: 'exam', facts: { score: 370 }, play: {} }));
    expect(out).toContain('@ana got a 3.70 and learned nothing.');
    expect(out).not.toContain('370');
    expect(momentHref('exam', null)).toBe('/exam');
    expect(momentRoom('exam')).toBe('exam');
  });

  it('a run in Common Ground leads into the game, and says what ended it without saying who', () => {
    const lasted = html(card({ game: 'ground', facts: { score: 120 }, play: { how: 'together', computer: false } }));
    expect(lasted).toContain('120 days');
    expect(lasted).toContain('Start your own');
    const robbed = html(card({ game: 'ground', facts: { score: 41 }, play: { how: 'robbed', computer: false } }));
    expect(robbed).toContain('@ana, after 41 days: their partner took everything and left.');
  });

  it('keeps the number and the poster word clear of the rail of keys down the right of a card', () => {
    // The rail covers a scene from about x 320 of 400; the plate of a card with a number is drawn left of the player.
    for (const c of [DAILY, QUICK, RPS, QUAD]) {
      const at = /translate\((\d+)[ ,]+\d+\) rotate\(-8/.exec(html(c));
      expect(Number(at?.[1])).toBeLessThan(200);
      expect(moments.wordsOf(c.game, c.type)?.poster.length).toBeLessThanOrEqual(5);
    }
  });

  it('draws the player as the character they made, and their Quad ground in its color', () => {
    const other = { ...ana, look: LOOK.replace(/^15/, '25') };
    expect(html(DAILY)).not.toBe(html({ ...DAILY, owner: other }));
    expect(count(html(QUAD), `fill="${tileOf(LOOK)}"`)).toBeGreaterThanOrEqual(9);
  });

  it('loads no picture and says nothing about who the player is', () => {
    for (const c of [DAILY, QUICK, RPS, QUAD]) {
      const out = html(c);
      expect(out).not.toMatch(/<img|<image|url\(/);
      expect(out).not.toMatch(/\b(he|she|his|her|him)\b/i);
    }
  });
});

describe('leaving for the game a moment is played in', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

  it('waits for the try to be stored, and only then opens the game', async () => {
    let store: (res: Response) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((done) => { store = done; })));
    const open = vi.fn();
    const left = leaveFor('/api/v1/moments/m1/try', open);
    await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
    store(new Response(JSON.stringify({ outcome: 'open', tally: { tried: 0, beat: 0 } })));
    expect(await left).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('stays and says why when the try was not stored, and offers it again unless it is over', async () => {
    const open = vi.fn();
    for (const [status, gone] of [[429, false], [500, false], [404, true], [409, true]] as const) {
      answer(status, { error: { message: `no ${status}` } });
      expect(await leaveFor('/try', open)).toEqual({ message: `no ${status}`, gone });
    }
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    expect(await leaveFor('/try', open)).toMatchObject({ gone: false });
    expect(open).not.toHaveBeenCalled();
  });
});

describe('what a moment asks for', () => {
  it('as many throws as the match has left, never more than a row holds, and none for one played elsewhere', () => {
    expect(throwsOf(QUICK)).toBe(3);
    expect(throwsOf(RPS)).toBe(4);
    expect(throwsOf({ ...RPS, play: { throws: 40 } })).toBe(moments.REPLAY_MAX_THROWS);
    expect(throwsOf({ ...RPS, play: { throws: 'x' } })).toBe(0);
    expect(throwsOf(DAILY)).toBe(0);
    expect(throwsOf(QUAD)).toBe(0);
  });

  it('leads to its own game, and nowhere for a game this page does not know', () => {
    expect(momentHref('daily', null)).toBe('/daily');
    expect(momentHref('squirrels', null)).toBe('/squirrels');
    expect(momentHref('ground', null)).toBe('/ground');
    expect(momentHref('quad', null)).toBeNull();
    expect(momentHref('later', QUAD_URL)).toBeNull();
    expect(momentRoom('daily')).toBe('daily');
    expect(momentRoom('squirrels')).toBe('squirrels');
    expect(momentRoom('ground')).toBe('ground');
    expect(momentRoom('later')).toBe('games');
    expect(MIX_ROOM.moment).toBe('games');
  });

  it('is left off the reel when it could not be played from here', () => {
    expect(momentUsable(QUAD, QUAD_URL)).toBe(true);
    expect(momentUsable(QUAD, null)).toBe(false);
    expect(momentUsable(QUICK, null)).toBe(true);
    expect(momentUsable(card({ game: 'later' }), QUAD_URL)).toBe(false);
    expect(momentUsable(card({ game: 'daily', type: 'ghost' }), QUAD_URL)).toBe(false);
  });

  it('reads the other side only from the result, and only when it is throws', () => {
    const tally = { tried: 1, beat: 1 };
    expect(metOf({ outcome: 'beat', tally, reveal: { theirs: ['rock', 'paper', 'rock'] } })).toEqual(['rock', 'paper', 'rock']);
    expect(metOf({ outcome: 'beat', tally, reveal: { met: ['paper'] } })).toEqual(['paper']);
    expect(metOf({ outcome: 'beat', tally, reveal: { met: ['<b>'] } })).toEqual([]);
    expect(metOf({ outcome: 'open', tally })).toEqual([]);
  });
});

describe('the catch-up cards about moments', () => {
  const draw = (c: feed.HeldCard | feed.TriedCard): string => renderToStaticMarkup(<Stored card={c} quadUrl={null} />);
  const held: feed.HeldCard = { id: 'h', kind: 'held', game: 'daily', type: 'beat', facts: { score: 900 }, play: {}, tried: 4, beat: 1, people: [ana] };
  const tried: feed.TriedCard = { id: 't', kind: 'tried', game: 'daily', type: 'beat', owner: ana, facts: { score: 900 }, play: {}, outcome: 'beat' };

  it('tells the owner how many went for theirs, and opens the page of a player who beat it', () => {
    const out = draw(held);
    expect(out).toContain('4 players went for yours. 1 beat it.');
    expect(out).toContain('href="/u/ana"');
    expect(draw({ ...held, beat: 0, people: [] })).toContain('4 players went for yours. None beat it.');
    expect(draw({ ...held, beat: 0, people: [] })).not.toContain('href="/u/');
  });

  it('tells the reader how a try of theirs ended', () => {
    expect(draw(tried)).toContain('You beat @ana.');
    expect(draw({ ...tried, outcome: 'missed' })).toContain('You didn&#x27;t get past @ana.');
    expect(draw({ ...tried, outcome: 'level' })).toContain('You and @ana finished level.');
  });
});
