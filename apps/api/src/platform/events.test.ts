import { describe, expect, it } from 'vitest';
import { PAID_EVENTS_ENABLED, entryRefusal, eventState } from './events.js';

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
});

describe('paid events', () => {
  it('are off', () => {
    expect(PAID_EVENTS_ENABLED).toBe(false);
  });
});
