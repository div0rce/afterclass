import { describe, expect, it } from 'vitest';
import { CAMPAIGNS, identityKey, parseRef } from './invites.js';

describe('identityKey', () => {
  const key = (email: string, tenant = 'ten_rutgers') => identityKey(tenant, email);

  it('is the same for every address one student has at a university', () => {
    const netid = key('abc123@rutgers.edu');
    for (const same of ['abc123@scarletmail.rutgers.edu', 'ABC123@Rutgers.EDU', '  abc123@rutgers.edu ', 'abc123+quad@rutgers.edu', 'abc123+a+b@scarletmail.rutgers.edu']) {
      expect(key(same), same).toBe(netid);
    }
  });

  it('differs between students, and between universities for the same mailbox name', () => {
    expect(key('abc124@rutgers.edu')).not.toBe(key('abc123@rutgers.edu'));
    expect(key('abc@rutgers.edu')).not.toBe(key('abc123@rutgers.edu'));
    expect(key('abc123@rutgers.edu', 'ten_other')).not.toBe(key('abc123@rutgers.edu'));
  });

  it('is a hash: the address cannot be read back out of it', () => {
    expect(key('abc123@rutgers.edu')).toMatch(/^[0-9a-f]{64}$/);
    expect(key('abc123@rutgers.edu')).not.toContain('abc123');
  });
});

describe('parseRef', () => {
  it('reads a platform link and a game link', () => {
    expect(parseRef('AB12CD34EF')).toEqual({ code: 'AB12CD34EF', gameId: null });
    expect(parseRef('AB12CD34EF.quad')).toEqual({ code: 'AB12CD34EF', gameId: 'quad' });
  });

  it('refuses anything that is not exactly what the proxy writes', () => {
    for (const bad of ['', 'ab12cd34ef', 'AB12', 'AB12CD34EF.', 'AB12CD34EF.Quad', 'AB12CD34EF.quad.rps', 'AB12CD34EF/quad', "AB12CD34EF' OR 1=1", 'A'.repeat(17), undefined, null, 7, { code: 'AB12CD34EF' }]) {
      expect(parseRef(bad), String(bad)).toBeNull();
    }
  });

  it('names no game for text that merely looks like one', () => {
    // "constructor" has the shape of a game id; it must not find anything on a plain object.
    expect(parseRef('AB12CD34EF.constructor')).toEqual({ code: 'AB12CD34EF', gameId: 'constructor' });
    expect(CAMPAIGNS.get('constructor')).toBeUndefined();
    expect(CAMPAIGNS.get('quad')?.reward).toMatchObject({ kind: 'rally', value: 1 });
  });
});
