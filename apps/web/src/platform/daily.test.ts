import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DailyPlace, answerNote, campusOf, guestStore, linkSource, seatQuery, secondsLeft, shareUrl } from './daily';
import { PLATFORM_PATHS, routePage } from './routes';
import { ROOMS, roomOfPath } from './rooms';

describe('the daily room: the clock it shows', () => {
  const deadline = '2027-01-19T15:00:20.000Z';
  const at = (iso: string): number => Date.parse(iso);

  it('counts whole seconds down to zero and never below', () => {
    expect(secondsLeft(deadline, at('2027-01-19T15:00:00.000Z'), 20)).toBe(20);
    expect(secondsLeft(deadline, at('2027-01-19T15:00:00.400Z'), 20)).toBe(20);
    expect(secondsLeft(deadline, at('2027-01-19T15:00:19.100Z'), 20)).toBe(1);
    expect(secondsLeft(deadline, at('2027-01-19T15:00:20.000Z'), 20)).toBe(0);
    expect(secondsLeft(deadline, at('2027-01-19T15:05:00.000Z'), 20)).toBe(0);
  });

  it('never shows more than the allowance when the device clock is behind the server', () => {
    expect(secondsLeft(deadline, at('2027-01-19T14:59:00.000Z'), 20)).toBe(20);
  });

  it('shows no time for a deadline it cannot read', () => {
    expect(secondsLeft('soon', Date.now(), 20)).toBe(0);
  });
});

describe('the daily room: a visitor', () => {
  it('reads the campus a link names, and nothing that is not shaped like one', () => {
    expect(campusOf('campus=rutgers')).toBe('rutgers');
    expect(campusOf('?campus=Rutgers&utm_source=share')).toBe('rutgers');
    expect(campusOf('')).toBeNull();
    expect(campusOf('campus=')).toBeNull();
    expect(campusOf('campus=../admin')).toBeNull();
    expect(campusOf('campus=a%20b')).toBeNull();
  });

  it('sends the campus and a well-formed token, and nothing for an account', () => {
    const token = 'a'.repeat(32);
    expect(seatQuery(null, token)).toBe('');
    expect(seatQuery('rutgers', null)).toBe('?campus=rutgers');
    expect(seatQuery('rutgers', token)).toBe(`?campus=rutgers&guest=${token}`);
    expect(seatQuery('rutgers', 'not a token')).toBe('?campus=rutgers');
  });

  it('keeps one token per campus', () => {
    expect(guestStore('rutgers')).not.toBe(guestStore('other'));
  });

  it('shares a link that opens the game at the campus and says it came from a share', () => {
    const url = shareUrl('https://afterclass.lol', 'rutgers');
    expect(url).toBe('https://afterclass.lol/daily?campus=rutgers&utm_source=daily&utm_medium=share');
    expect(campusOf(new URL(url).search)).toBe('rutgers');
  });

  it('reads the tags off the link a shared result carries, and nothing off a link without a clean source', () => {
    expect(linkSource(new URL(shareUrl('https://afterclass.lol', 'rutgers')).search)).toEqual({ source: 'daily', medium: 'share' });
    expect(linkSource('?campus=rutgers&utm_source=QR&utm_medium=Sticker')).toEqual({ source: 'qr', medium: 'sticker' });
    expect(linkSource('?utm_source=daily&utm_medium=not%20a%20tag')).toEqual({ source: 'daily' });
    expect(linkSource('?campus=rutgers')).toBeNull();
    expect(linkSource('?utm_source=someone%40example.edu')).toBeNull();
    expect(linkSource('?utm_medium=share')).toBeNull();
  });
});

describe('the daily room: what it says about one answer', () => {
  const base = { position: 1, kind: 'fact', prompt: 'Name a campus.', typed: 'livi', answer: 'Livingston', unlisted: false, addedLate: false, points: 52 } as const;

  it('gives the real count once the day is settled, and nothing before', () => {
    expect(answerNote({ ...base, count: 3, players: 41 })).toBe('3 of 41 said this');
    expect(answerNote(base)).toBe('');
  });

  it('says why an answer scored nothing', () => {
    expect(answerNote({ ...base, typed: null, answer: null, points: 0 })).toBe('Time ran out.');
    expect(answerNote({ ...base, answer: null, unlisted: true, points: 0 })).toMatch(/Not on the list/);
    expect(answerNote({ ...base, addedLate: true })).toMatch(/added it/);
  });
});

describe('the daily room: where it lives', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is a platform page with its own room', () => {
    expect(PLATFORM_PATHS).toContain('/daily');
    expect(ROOMS.daily.href).toBe('/daily');
    expect(roomOfPath('/daily')).toBe('daily');
  });

  it('is served on the platform root and sent there from a game host, link and all', () => {
    const env = { AFTERCLASS_PLATFORM_HOST: 'afterclass.lol' };
    vi.stubEnv('QUAD_TENANT_HOSTS', 'rutgers=quad.afterclass.lol');
    expect(routePage('afterclass.lol', '/daily', '?campus=rutgers', 'https', env)).toEqual({ kind: 'next' });
    expect(routePage('quad.afterclass.lol', '/daily', '?campus=rutgers', 'https', env)).toEqual({ kind: 'redirect', to: 'https://afterclass.lol/daily?campus=rutgers' });
  });
});

describe('the daily room: where a score stands', () => {
  const said = (result: Parameters<typeof DailyPlace>[0]['result']): string => renderToStaticMarkup(createElement(DailyPlace, { result, campus: 'Rutgers' })).replace(/<[^>]+>/g, '');

  it('says the share in the better half and the place itself below it, never "Top 100%"', () => {
    expect(said({ rank: 3, topPercent: 12, players: 25, settled: true })).toBe('Top 12% at Rutgers · #3 of 25');
    expect(said({ rank: 3, topPercent: 12, players: 25, settled: false })).toBe('Top 12% at Rutgers so far · Final at midnight');
    expect(said({ rank: 2, players: 2, settled: true })).toBe('#2 of 2 at Rutgers');
    expect(said({ rank: 5, players: 6, settled: false })).toBe('#5 of 6 at Rutgers so far · Final at midnight');
  });
});
