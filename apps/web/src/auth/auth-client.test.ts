import { afterEach, describe, it, expect, vi } from 'vitest';
import { afterSignIn, isLikelyEmail, requestMessage, confirmMessage, fetchSession, retainSignInToken, cleanCode, codeMessage, PENDING_MS, pendingSince, setupFor } from './auth-client';

afterEach(() => vi.unstubAllGlobals());

describe('isLikelyEmail', () => {
  it('accepts well-formed addresses and rejects malformed ones', () => {
    expect(isLikelyEmail('student@scarletmail.rutgers.edu')).toBe(true);
    expect(isLikelyEmail('  a@b.co  ')).toBe(true);
    expect(isLikelyEmail('nope')).toBe(false);
    expect(isLikelyEmail('a@b')).toBe(false);
    expect(isLikelyEmail('a b@c.de')).toBe(false);
    expect(isLikelyEmail('')).toBe(false);
  });
});

describe('retainSignInToken', () => {
  it('keeps the first token after the URL has been scrubbed during Strict Mode effect replay', () => {
    const first = retainSignInToken(undefined, '?token=secret-token');
    expect(first).toBe('secret-token');
    expect(retainSignInToken(first, '')).toBe('secret-token');
  });
});

describe('sign-in messages', () => {
  it('says what happened for each answer to a sign-in request', () => {
    expect(requestMessage(202)).toMatch(/check your email/i);
    expect(requestMessage(422)).toMatch(/valid email/i);
    expect(requestMessage(403)).toMatch(/university email/i);
    expect(requestMessage(429)).toMatch(/too many/i);
    expect(requestMessage(503)).toMatch(/no code was sent/i);
    expect(requestMessage(0)).toMatch(/connection/i);
    expect(requestMessage(500)).toMatch(/couldn't send/i);
  });

  it('says what happened when a link does not work', () => {
    expect(confirmMessage(409)).toMatch(/expired or was already used/i);
    expect(confirmMessage(422)).toMatch(/missing its code/i);
    expect(confirmMessage(429)).toMatch(/too many/i);
    expect(confirmMessage(500)).toMatch(/new link/i);
  });
});

describe('afterSignIn', () => {
  it('sends a returning player straight to where they were going', () => {
    expect(afterSignIn({ onboarded: true, next: 'https://quad.afterclass.lol/canvas' }, '/')).toBe('https://quad.afterclass.lol/canvas');
    expect(afterSignIn({ onboarded: true, next: null }, '/')).toBe('/');
  });

  it('sends a new player through setup and remembers the destination', () => {
    expect(afterSignIn({ onboarded: false, next: 'https://quad.afterclass.lol/canvas' }, '/')).toBe('/start?next=https%3A%2F%2Fquad.afterclass.lol%2Fcanvas');
    expect(afterSignIn({ onboarded: false, next: null }, '/canvas')).toBe('/start?next=%2Fcanvas');
  });
});

describe('fetchSession', () => {
  it('fails closed on a malformed successful session response', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ authenticated: 'yes', user: null }));
    await expect(fetchSession()).resolves.toEqual({ authenticated: false });
  });
});

describe('an account that left first run unfinished, on a game\'s own page', () => {
  const quit = { authenticated: true, handle: 'user_0123456789', onboarded: false };
  const replaced = (pathname: string, search = ''): string[] => {
    const went: string[] = [];
    vi.stubGlobal('window', { location: { pathname, search, replace: (to: string) => went.push(to) } });
    return went;
  };

  it('is sent back to first run, to return to the page it opened', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ authenticated: true, user: { handle: 'user_0123456789' }, role: 'participant', onboarded: false }));
    const went = replaced('/canvas', '?at=3,4');
    await expect(fetchSession()).resolves.toMatchObject({ authenticated: true, onboarded: false });
    expect(went).toEqual(['/start?next=%2Fcanvas%3Fat%3D3%2C4']);
  });

  it('goes nowhere once first run is finished, or as a visitor', async () => {
    const went = replaced('/canvas');
    vi.stubGlobal('fetch', async () => Response.json({ authenticated: true, user: { handle: 'ana' }, role: 'participant', onboarded: true }));
    await fetchSession();
    vi.stubGlobal('fetch', async () => Response.json({ authenticated: false }));
    await fetchSession();
    expect(went).toEqual([]);
  });

  it('is decided by what the API says: a name picked but first run open, or finished under a name nobody picked', () => {
    expect(setupFor(quit, '/canvas')).toBe('/start?next=%2Fcanvas');
    expect(setupFor({ ...quit, handle: 'ana' }, '/archives')).toBe('/start?next=%2Farchives');
    expect(setupFor({ ...quit, onboarded: true }, '/canvas')).toBe('/start?next=%2Fcanvas');
    expect(setupFor({ authenticated: true, handle: 'ana', onboarded: true }, '/canvas')).toBeNull();
    // An API that does not say (a game with no platform wired) holds nobody.
    expect(setupFor({ authenticated: true, handle: 'user_0123456789' }, '/canvas')).toBeNull();
  });

  it('may still read the rules and reach its settings', () => {
    expect(setupFor(quit, '/policy')).toBeNull();
    expect(setupFor(quit, '/settings?tab=account')).toBeNull();
    expect(setupFor(quit, '/start?next=%2Fcanvas')).toBeNull();
  });
});

describe('the typed sign-in code', () => {
  it('takes six digits, with the spaces or dash a phone shows them with', () => {
    expect(cleanCode('048213')).toBe('048213');
    expect(cleanCode(' 048 213 ')).toBe('048213');
    expect(cleanCode('048-213')).toBe('048213');
  });

  it('refuses anything else before it is sent', () => {
    for (const raw of ['', '04821', '0482134', 'o48213', '048.213']) expect(cleanCode(raw)).toBeNull();
  });

  it('has a line for every answer, and never blames the player for an outage', () => {
    expect(codeMessage(409)).toContain("didn't work");
    expect(codeMessage(422)).toContain('six digits');
    expect(codeMessage(429)).toContain('Wait a minute');
    expect(codeMessage(0)).toContain("Can't reach Afterclass");
    expect(codeMessage(500)).toContain("couldn't sign you in");
  });

  it('remembers a mail on its way for as long as the code can work, and no longer', () => {
    const now = 1_800_000_000_000;
    expect(pendingSince(String(now - 1000), now)).toBe(true);
    expect(pendingSince(String(now - PENDING_MS), now)).toBe(false);
    expect(pendingSince(String(now + 60_000), now)).toBe(false);
    expect(pendingSince(null, now)).toBe(false);
    expect(pendingSince('soon', now)).toBe(false);
  });
});
