// The sky over a campus (docs/ROOM.md §2b): the sun, the moon and the light at real moments, checked
// against published times, and what a weather station's report is read as.
import { describe, expect, it, vi } from 'vitest';
import { room } from '@quad/core';
import { fixedWeather, liveWeather, readReport, weatherFromEnv } from './weather.js';

const zone = 'America/New_York';
const place = { lat: 40.5, lon: -74.45 };
const sky = (at: string, air?: room.Air) => room.skyAt(new Date(at), zone, place, air);
/** The first minute after `from` that `is` holds. */
function minuteOf(from: string, is: (s: room.Sky) => boolean): number {
  for (let t = Date.parse(from), end = t + 86_400_000; t < end; t += 60_000) if (is(sky(new Date(t).toISOString()))) return t;
  throw new Error('never');
}
const within = (got: number, iso: string, minutes: number): void => expect(Math.abs(got - Date.parse(iso)) / 60_000, `${new Date(got).toISOString()} for ${iso}`).toBeLessThanOrEqual(minutes);

describe('the sun over a campus', () => {
  it('rises and sets when it does there, winter and summer', () => {
    // New Brunswick: 7:19 AM and 4:35 PM on Christmas, 5:28 AM and 8:32 PM at midsummer.
    within(minuteOf('2026-12-25T05:00:00Z', (s) => s.sun !== undefined), '2026-12-25T12:19:00Z', 4);
    within(minuteOf('2026-12-25T17:00:00Z', (s) => s.sun === undefined), '2026-12-25T21:35:00Z', 4);
    within(minuteOf('2027-06-21T05:00:00Z', (s) => s.sun !== undefined), '2027-06-21T09:28:00Z', 4);
    within(minuteOf('2027-06-21T17:00:00Z', (s) => s.sun === undefined), '2027-06-22T00:32:00Z', 4);
  });

  it('is low by its rising, highest in the middle, and gone at night', () => {
    expect(sky('2026-12-25T12:30:00Z').sun).toBeLessThan(0.05);
    expect(sky('2026-12-25T16:57:00Z').sun).toBeCloseTo(0.5, 1);
    expect(sky('2026-12-25T21:20:00Z').sun).toBeGreaterThan(0.95);
    expect(sky('2026-12-26T03:00:00Z')).not.toHaveProperty('sun');
  });

  it('has a dawn and a dusk round its rising and setting, once a day each, in order', () => {
    const seen: string[] = [];
    for (let m = 0; m < 24 * 60; m += 5) {
      const { light } = sky(new Date(Date.parse('2027-04-10T05:00:00Z') + m * 60_000).toISOString());
      if (seen.at(-1) !== light) seen.push(light);
    }
    expect(seen).toEqual(['night', 'dawn', 'day', 'dusk', 'night']);
  });
});

describe('the moon over a campus', () => {
  it('is full and new when it is', () => {
    // Full on 24 December 2026 at 01:28 UTC, new on 7 January 2027 at 20:24 UTC.
    expect(sky('2026-12-24T01:28:00Z').moon?.phase).toBeCloseTo(0.5, 1);
    const thin = sky('2027-01-09T23:00:00Z').moon;
    expect(thin?.phase).toBeGreaterThan(0.03);
    expect(thin?.phase).toBeLessThan(0.13);
  });

  it('is out all night when it is full, and never drawn by day', () => {
    const moons = ['2026-12-23T23:00:00Z', '2026-12-24T03:00:00Z', '2026-12-24T09:00:00Z'].map((t) => sky(t).moon?.at ?? -1);
    expect(moons).toEqual([...moons].sort((a, b) => a - b));
    expect(moons[0]).toBeGreaterThan(0);
    for (let h = 13; h < 21; h++) expect(sky(`2026-12-24T${h}:00:00Z`)).not.toHaveProperty('moon');
  });
});

describe('the weather over a campus', () => {
  const report = (over: Record<string, unknown>, at = '2026-12-25T17:00:00+00:00') => ({ properties: { timestamp: at, textDescription: '', presentWeather: [], cloudLayers: [], temperature: { value: 5 }, ...over } });

  it('is put on the sky as it was reported, and clear when nothing is known', () => {
    expect(sky('2026-12-25T17:00:00Z', { weather: 'snow', white: true })).toMatchObject({ weather: 'snow', white: true });
    expect(sky('2026-12-25T17:00:00Z')).toMatchObject({ weather: 'clear', white: false });
  });

  it('is read from what is falling, then the words, then the clouds', () => {
    const read = (over: Record<string, unknown>) => readReport(report(over))?.weather;
    expect(read({ presentWeather: [{ weather: 'snow', intensity: 'light' }], textDescription: 'Light Snow' })).toBe('snow');
    expect(read({ presentWeather: [{ weather: 'drizzle' }] })).toBe('rain');
    expect(read({ presentWeather: [{ weather: 'rain' }, { weather: 'snow' }] })).toBe('snow');
    expect(read({ textDescription: 'Thunderstorm' })).toBe('rain');
    expect(read({ presentWeather: [{ weather: 'thunderstorms', inVicinity: true }], textDescription: 'Thunderstorms in Vicinity' })).toBe('clear');
    expect(read({ presentWeather: [{ weather: 'fog_mist' }] })).toBe('cloud');
    expect(read({ cloudLayers: [{ amount: 'FEW' }, { amount: 'OVC' }] })).toBe('cloud');
    expect(read({ cloudLayers: [{ amount: 'SCT' }], textDescription: 'Partly Cloudy' })).toBe('clear');
    expect(read({})).toBe('clear');
  });

  it('is not read from anything that is not a report', () => {
    for (const junk of [null, 'sunny', [], {}, { properties: null }, { properties: { timestamp: 'soon' } }]) expect(readReport(junk)).toBeNull();
    expect(readReport({ properties: { timestamp: '2026-12-25T17:00:00Z', presentWeather: 'snow', cloudLayers: 4, temperature: null } })).toMatchObject({ weather: 'clear', tempC: null });
  });

  const settle = () => new Promise((done) => setTimeout(done, 0));
  const t0 = Date.parse('2026-12-25T17:10:00Z');
  const at = (minutes: number): Date => new Date(t0 + minutes * 60_000);

  it('never makes a room wait: clear at first, then as reported, asking again at most every 15 minutes', async () => {
    const ask = vi.fn(async () => report({ presentWeather: [{ weather: 'rain' }] }));
    const source = liveWeather(() => undefined, ask);
    expect(source.at('KSMQ', at(0))).toEqual({ weather: 'clear', white: false });
    await settle();
    for (let m = 0; m < 15; m++) expect(source.at('KSMQ', at(m)).weather).toBe('rain');
    expect(ask).toHaveBeenCalledTimes(1);
    source.at('KSMQ', at(15));
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('keeps the last report when the station does not answer, and goes clear once it is hours old', async () => {
    let up = true;
    const warn = vi.fn();
    const source = liveWeather(warn, async () => {
      if (!up) throw new Error('down');
      return report({ presentWeather: [{ weather: 'rain' }] });
    });
    source.at('KSMQ', at(0));
    await settle();
    up = false;
    expect(source.at('KSMQ', at(60)).weather).toBe('rain');
    await settle();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(source.at('KSMQ', at(90)).weather).toBe('rain');
    expect(source.at('KSMQ', at(200)).weather).toBe('clear');
  });

  it('leaves the ground white after snow, until it thaws or a day has gone', async () => {
    let body = report({ presentWeather: [{ weather: 'snow' }], temperature: { value: -2 } });
    const source = liveWeather(() => undefined, async () => body);
    const hear = async (minutes: number): Promise<room.Air> => {
      source.at('KSMQ', at(minutes));
      await settle();
      return source.at('KSMQ', at(minutes));
    };
    expect(await hear(0)).toEqual({ weather: 'snow', white: true });
    body = report({ temperature: { value: 0 } }, at(120).toISOString());
    expect(await hear(121)).toEqual({ weather: 'clear', white: true });
    body = report({ temperature: { value: 8 } }, at(240).toISOString());
    expect(await hear(241)).toEqual({ weather: 'clear', white: false });
  });

  it('asks nothing for a campus with no station, or a name that is not one', () => {
    const ask = vi.fn(async () => report({}));
    const source = liveWeather(() => undefined, ask);
    for (const bad of [undefined, '', '../x', 'KSMQ/../..', 'ksmq']) expect(source.at(bad, at(0))).toEqual(room.CLEAR);
    expect(ask).not.toHaveBeenCalled();
  });

  it('is held still by WEATHER, and a word it does not know is said and stays clear', () => {
    const warn = vi.fn();
    expect(weatherFromEnv({ WEATHER: ' Snow ' }, warn).at('KSMQ', at(0))).toEqual({ weather: 'snow', white: true });
    expect(weatherFromEnv({ WEATHER: 'clear' }, warn).at('KSMQ', at(0))).toEqual({ weather: 'clear', white: false });
    expect(warn).not.toHaveBeenCalled();
    expect(weatherFromEnv({ WEATHER: 'sunny' }, warn).at('KSMQ', at(0))).toEqual({ weather: 'clear', white: false });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(fixedWeather('rain').at(undefined, at(0))).toEqual({ weather: 'rain', white: false });
  });
});
