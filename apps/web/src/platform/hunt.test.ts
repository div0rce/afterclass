import { describe, expect, it } from 'vitest';
import type { drops } from '@quad/core';
import { foundStamp, resultLines, seasonLine, span } from './hunt';
import { PLATFORM_PATHS } from './routes';
import { ROOMS, roomOfPath } from './rooms';

const spot = (found: boolean): drops.SeasonSpot => ({ name: 'Spot', place: 'A counter', state: 'live', found, item: { id: 'i', kind: 'collectible', name: 'Pin', rarity: 'rare', art: { type: 'pixels', palette: ['#fff'], rows: ['0'] } } });
const season = (over: Partial<drops.SeasonSet & { state: drops.DropState }> = {}) => ({ spots: [spot(true), spot(false)], bonus: { item: spot(false).item, earned: false }, startsAt: '2027-02-15T17:00:00.000Z', hunt: true, state: 'live' as drops.DropState, ...over });

describe('The Hunt: what it says', () => {
  it('stamps the days it runs, reading a close at midnight as the day before', () => {
    expect(span('2027-02-15T12:00:00.000Z', '2027-02-19T12:00:00.000Z')).toBe('FEB 15 \u2013 FEB 19');
    const midnight = new Date(2027, 1, 20, 0, 0, 0).toISOString();
    expect(span(new Date(2027, 1, 15, 0, 0, 0).toISOString(), midnight)).toBe('FEB 15 \u2013 FEB 19');
  });

  it("counts the viewer's own finds, and counts nothing for a visitor", () => {
    expect(foundStamp(season(), true)).toBe('1 of 2');
    expect(foundStamp(season(), false)).toBe('');
    expect(foundStamp(season({ spots: [] }), true)).toBe('');
  });

  it('has one line for every state of the week', () => {
    expect(seasonLine(season(), true, 'Rutgers')).toBe('Go to a spot and tap its tag.');
    expect(seasonLine(season(), false, 'Rutgers')).toBe('Sign in with your Rutgers email, then go find them.');
    expect(seasonLine(season({ spots: [] }), true, 'Rutgers')).toBe('The spots go up soon.');
    expect(seasonLine(season({ state: 'upcoming' }), true, 'Rutgers')).toMatch(/^Opens Monday, Feb 15\.$/);
    expect(seasonLine(season({ state: 'ended' }), true, 'Rutgers')).toBe('This hunt is over.');
    expect(seasonLine(season({ state: 'ended', hunt: false }), true, 'Rutgers')).toBe('This season is over.');
    expect(seasonLine(season({ state: 'ended', bonus: { item: spot(true).item, earned: true } }), true, 'Rutgers')).toBe('You found them all. The set is in your locker.');
  });

  it('writes the settled week from its stored counts and nothing else', () => {
    const settledAt = '2027-02-20T04:00:00.000Z';
    expect(resultLines({ settledAt, finders: 0, finds: 0, fullSets: 0, topCrew: null })).toEqual(['Nobody found one this week.']);
    expect(resultLines({ settledAt, finders: 1, finds: 1, fullSets: 0, topCrew: null })).toEqual(['1 player found a spot.']);
    expect(resultLines({ settledAt, finders: 1234, finds: 4000, fullSets: 56, topCrew: { id: 'g', name: 'Owls', tag: 'OWL', finds: 78 } })).toEqual(['1,234 players found a spot.', '56 found them all.', 'Owls found the most: 78.']);
  });
});

describe('The Hunt: where it lives', () => {
  it('is a platform page with a room of its own, beside the season page', () => {
    expect(PLATFORM_PATHS).toContain('/hunt');
    expect(PLATFORM_PATHS).toContain('/drops');
    expect(roomOfPath('/hunt')).toBe('hunt');
    expect(ROOMS.hunt.href).toBe('/hunt');
    // The season page is not a drop's page: a code is never read out of /drops.
    expect(roomOfPath('/drops')).toBeNull();
  });
});
