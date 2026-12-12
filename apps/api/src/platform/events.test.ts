import { describe, expect, it } from 'vitest';
import { CASH_PRIZES_CLEARED } from '@quad/config';
import { PAID_EVENTS_ENABLED, codeCheck, entryRefusal, eventState } from './events.js';
import { hashAccessCode, newAccessCode, normalizeAccessCode } from '../security/access-codes.js';

const times = {
  registrationOpensAt: new Date('2026-12-01T00:00:00Z'),
  registrationClosesAt: new Date('2026-12-05T00:00:00Z'),
  startsAt: new Date('2026-12-06T00:00:00Z'),
  endsAt: new Date('2026-12-08T00:00:00Z'),
};
const at = (iso: string): Date => new Date(iso);

describe('eventState', () => {
  it('follows the clock while an event is published', () => {
    const event = { ...times, status: 'published' };
    expect(eventState(event, at('2026-11-30T23:59:59Z'))).toBe('upcoming');
    expect(eventState(event, at('2026-12-01T00:00:00Z'))).toBe('registration');
    expect(eventState(event, at('2026-12-04T23:59:59Z'))).toBe('registration');
    expect(eventState(event, at('2026-12-05T00:00:00Z'))).toBe('closed');
    expect(eventState(event, at('2026-12-06T00:00:00Z'))).toBe('live');
    expect(eventState(event, at('2026-12-07T23:59:59Z'))).toBe('live');
    expect(eventState(event, at('2026-12-08T00:00:00Z'))).toBe('ended');
  });

  it('goes straight from registration to live when the two meet', () => {
    const event = { ...times, registrationClosesAt: times.startsAt, status: 'published' };
    expect(eventState(event, at('2026-12-05T23:59:59Z'))).toBe('registration');
    expect(eventState(event, times.startsAt)).toBe('live');
  });

  it('takes draft, cancelled and completed from the stored status whatever the time', () => {
    for (const now of [at('2026-11-01T00:00:00Z'), at('2026-12-06T12:00:00Z'), at('2027-01-01T00:00:00Z')]) {
      expect(eventState({ ...times, status: 'draft' }, now)).toBe('draft');
      expect(eventState({ ...times, status: 'cancelled' }, now)).toBe('cancelled');
      expect(eventState({ ...times, status: 'completed' }, now)).toBe('completed');
    }
    // A status nobody wrote is not an open event.
    expect(eventState({ ...times, status: 'whatever' }, at('2026-12-02T00:00:00Z'))).toBe('draft');
  });
});

describe('entryRefusal', () => {
  const ok = {
    state: 'registration' as const, entryKind: 'solo', capacity: null, eligibility: {}, registered: 0, mine: null, guildRole: null, accountAgeDays: 0, played: false,
  };

  it('lets an eligible player into an open event', () => {
    expect(entryRefusal(ok)).toBeNull();
    expect(entryRefusal({ ...ok, capacity: 2, registered: 1 })).toBeNull();
  });

  it('refuses outside the registration window', () => {
    for (const state of ['draft', 'upcoming', 'closed', 'live', 'ended', 'completed', 'cancelled'] as const) {
      expect(entryRefusal({ ...ok, state })).toBe('not_open');
    }
  });

  it('refuses a second entry, lets a withdrawn one back and keeps a removed one out', () => {
    expect(entryRefusal({ ...ok, mine: 'registered' })).toBe('entered');
    expect(entryRefusal({ ...ok, mine: 'withdrawn' })).toBeNull();
    expect(entryRefusal({ ...ok, mine: 'disqualified' })).toBe('entered');
    expect(entryRefusal({ ...ok, mine: 'forfeit' })).toBe('entered');
  });

  it('lets only an owner or an officer enter a guild', () => {
    const guild = { ...ok, entryKind: 'guild' };
    expect(entryRefusal(guild)).toBe('no_guild');
    expect(entryRefusal({ ...guild, guildRole: 'member' })).toBe('not_officer');
    expect(entryRefusal({ ...guild, guildRole: 'officer' })).toBeNull();
    expect(entryRefusal({ ...guild, guildRole: 'owner' })).toBeNull();
    // A solo event does not care about guilds.
    expect(entryRefusal({ ...ok, guildRole: 'member' })).toBeNull();
  });

  it('checks account age and having played', () => {
    expect(entryRefusal({ ...ok, eligibility: { minAccountAgeDays: 7 }, accountAgeDays: 6 })).toBe('too_new');
    expect(entryRefusal({ ...ok, eligibility: { minAccountAgeDays: 7 }, accountAgeDays: 7 })).toBeNull();
    expect(entryRefusal({ ...ok, eligibility: { mustHavePlayed: true } })).toBe('not_played');
    expect(entryRefusal({ ...ok, eligibility: { mustHavePlayed: true }, played: true })).toBeNull();
  });

  it('refuses a full event, and says so last', () => {
    expect(entryRefusal({ ...ok, capacity: 2, registered: 2 })).toBe('full');
    expect(entryRefusal({ ...ok, capacity: 2, registered: 2, mine: 'registered' })).toBe('entered');
    expect(entryRefusal({ ...ok, capacity: 2, registered: 2, eligibility: { mustHavePlayed: true } })).toBe('not_played');
  });

  it('asks an invite-only event for a code that opens it, after every other rule', () => {
    const invite = { ...ok, inviteOnly: true };
    expect(entryRefusal(invite)).toBe('code_required');
    expect(entryRefusal({ ...invite, code: 'ok' })).toBeNull();
    expect(entryRefusal({ ...invite, code: 'redeemed' })).toBeNull();
    expect(entryRefusal({ ...invite, code: 'invalid' })).toBe('code_invalid');
    expect(entryRefusal({ ...invite, code: 'expired' })).toBe('code_expired');
    expect(entryRefusal({ ...invite, code: 'used_up' })).toBe('code_used_up');
    // A code is never spent on an entry another rule refuses.
    expect(entryRefusal({ ...invite, code: 'ok', capacity: 1, registered: 1 })).toBe('full');
    expect(entryRefusal({ ...invite, code: 'invalid', state: 'closed' })).toBe('not_open');
    expect(entryRefusal({ ...ok, code: 'invalid' })).toBeNull();
  });
});

describe('access codes', () => {
  const now = at('2026-12-06T12:00:00Z');
  const code = { uses: 0, maxUses: 2, expiresAt: at('2026-12-07T00:00:00Z'), revokedAt: null };

  it('opens while it has uses left and has not expired or been revoked', () => {
    expect(codeCheck(code, now)).toBe('ok');
    expect(codeCheck({ ...code, uses: 1 }, now)).toBe('ok');
    expect(codeCheck({ ...code, uses: 2 }, now)).toBe('used_up');
    expect(codeCheck({ ...code, expiresAt: now }, now)).toBe('expired');
    expect(codeCheck({ ...code, revokedAt: now }, now)).toBe('invalid');
    expect(codeCheck(null, now)).toBe('invalid');
  });

  it('are random, readable, and typed back loosely', () => {
    const made = newAccessCode();
    expect(made).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(new Set(Array.from({ length: 200 }, newAccessCode)).size).toBe(200);
    const normalized = normalizeAccessCode(made);
    expect(normalized).toBe(made.replace(/-/g, ''));
    expect(normalizeAccessCode(` ${made.toLowerCase().replace(/-/g, ' ')} `)).toBe(normalized);
    expect(normalizeAccessCode('O1IL-0000-0000')).toBe('011100000000');
    expect(normalizeAccessCode('ABCD-EFGH-JKL')).toBeNull();
    expect(normalizeAccessCode('ABCD-EFGH-JKLU')).toBeNull();
    expect(hashAccessCode(normalized!)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashAccessCode(normalized!)).not.toContain(normalized!.toLowerCase());
  });
});

describe('paid events', () => {
  it('are off', () => {
    expect(PAID_EVENTS_ENABLED).toBe(false);
  });

  it('cannot turn on before the cash prize legal gate clears', () => {
    expect(PAID_EVENTS_ENABLED && !CASH_PRIZES_CLEARED).toBe(false);
  });
});
