import { describe, expect, it } from 'vitest';
import { openBeforeSetup, setupAddress, unfinished } from './setup';

describe('who still has first run ahead of them', () => {
  it('is an account that has not finished it, or that is still under the name it was created with', () => {
    expect(unfinished({ onboarded: false, handle: 'user_0123456789' })).toBe(true);
    expect(unfinished({ onboarded: false, handle: 'ana' })).toBe(true);
    expect(unfinished({ onboarded: true, handle: 'user_0a1b2c' })).toBe(true);
    expect(unfinished({ onboarded: true, handle: 'ana' })).toBe(false);
    // A name that only starts like the placeholder is a name somebody picked.
    expect(unfinished({ onboarded: true, handle: 'user_friendly' })).toBe(false);
  });
});

describe('what stays open before first run is finished', () => {
  it('is first run, signing in, the settings and what anyone may read', () => {
    for (const path of ['/start', '/signin', '/settings', '/privacy', '/terms', '/unsubscribe', '/partners', '/schools', '/schools/confirm', '/policy']) expect(openBeforeSetup(path), path).toBe(true);
  });

  it('is nothing a player plays, owns or is seen in', () => {
    for (const path of ['/', '/feed', '/arcade', '/daily', '/rps', '/you', '/room', '/guilds', '/drops', '/d/abc', '/scores', '/friends', '/store', '/u/ana', '/canvas', '/archives', '/starts']) expect(openBeforeSetup(path), path).toBe(false);
  });
});

describe('the way back to first run', () => {
  it('returns to the page it was opened from, query and all', () => {
    expect(setupAddress('/feed')).toBe('/start?next=%2Ffeed');
    expect(setupAddress('/d/abc?utm_source=tag')).toBe('/start?next=%2Fd%2Fabc%3Futm_source%3Dtag');
  });

  it('names no page when there is none to return to', () => {
    expect(setupAddress('/')).toBe('/start');
    expect(setupAddress('https://elsewhere.example/')).toBe('/start');
  });
});
