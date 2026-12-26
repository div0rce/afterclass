// apps/api — the weather over a campus (docs/ROOM.md §2b), for the sky round a room. It is the latest
// report of the public weather station the campus names, from the US National Weather Service, which is
// free to read and needs no key. One small answer is kept per station and asked for again at most every
// 15 minutes. Nothing about any player is sent, a room never waits for it, and with no answer the sky
// is clear.
import { room as rules } from '@quad/core';

export interface WeatherSource {
  /** The weather at a station as last heard. Never waits: an old report starts a new one on its way. */
  readonly at: (station: string | undefined, now: Date) => rules.Air;
}

const KEEP_MS = 15 * 60_000;
/** A report older than this says nothing about now. */
const STALE_MS = 3 * 3_600_000;
const TIMEOUT_MS = 5000;
/** Snow that fell this recently is still lying if it has stayed about freezing since. */
const LIES_MS = 24 * 3_600_000;
const MELTS_C = 3;
/** A station is four letters and digits. It is ours, from the tenant's settings; this keeps the address whole all the same. */
const STATION = /^[A-Z0-9]{4}$/;

export interface Report {
  readonly weather: rules.Weather;
  readonly tempC: number | null;
  readonly at: number;
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** What a station's report says in the four weathers the drawing knows. Null when it is not a report. */
export function readReport(body: unknown): Report | null {
  const properties = record(record(body)['properties']);
  const at = Date.parse(String(properties['timestamp'] ?? ''));
  if (!Number.isFinite(at)) return null;
  const falling = list(properties['presentWeather'])
    .map(record)
    // "VC" is weather in sight of the station, not at it.
    .filter((w) => w['inVicinity'] !== true)
    .map((w) => String(w['weather'] ?? ''));
  const text = String(properties['textDescription'] ?? '').toLowerCase();
  const clouds = list(properties['cloudLayers']).map((layer) => String(record(layer)['amount'] ?? ''));
  const has = (words: readonly string[]): boolean => falling.some((w) => words.includes(w));
  const says = (words: RegExp): boolean => falling.length === 0 && !/vicinity/.test(text) && words.test(text);
  const weather: rules.Weather =
    has(['snow', 'snow_grains', 'snow_pellets', 'ice_pellets', 'ice_crystals']) || says(/snow|sleet|flurr|ice pellets|wintry/)
      ? 'snow'
      : has(['rain', 'drizzle', 'thunderstorms', 'hail', 'unknown']) || says(/rain|drizzle|shower|thunder|storm/)
        ? 'rain'
        : clouds.some((c) => ['BKN', 'OVC', 'VV'].includes(c)) || has(['fog', 'fog_mist']) || /overcast|mostly cloudy|^cloudy|fog|mist/.test(text)
          ? 'cloud'
          : 'clear';
  const temp = record(properties['temperature'])['value'];
  return { weather, tempC: typeof temp === 'number' ? temp : null, at };
}

/** Asks one station. Rejects when there is no usable answer. */
export type Ask = (station: string) => Promise<unknown>;

const askService: Ask = async (station) => {
  const res = await fetch(`https://api.weather.gov/stations/${station}/observations/latest`, {
    headers: { accept: 'application/geo+json', 'user-agent': 'campus-arcade-sky/1.0' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: 'error',
  });
  if (!res.ok) throw new Error(`the weather service answered ${res.status}`);
  return res.json();
};

interface Kept {
  report: Report | null;
  askedAt: number;
  snowedAt: number | null;
}

/** The live weather. `warn` hears of a station that did not answer, once per ask. */
export function liveWeather(warn: (message: string, err: unknown) => void, ask: Ask = askService): WeatherSource {
  const kept = new Map<string, Kept>();
  return {
    at: (station, now) => {
      if (!station || !STATION.test(station)) return rules.CLEAR;
      const ms = now.getTime();
      const was = kept.get(station) ?? { report: null, askedAt: -Infinity, snowedAt: null };
      kept.set(station, was);
      if (ms - was.askedAt >= KEEP_MS) {
        was.askedAt = ms;
        ask(station)
          .then((body) => {
            const next = readReport(body);
            if (!next) throw new Error('that was not a weather report');
            was.report = next;
            if (next.weather === 'snow') was.snowedAt = next.at;
            else if (next.tempC !== null && next.tempC > MELTS_C) was.snowedAt = null;
          })
          .catch((err: unknown) => warn('the weather was not read; the last report stands', err));
      }
      if (!was.report || ms - was.report.at > STALE_MS) return rules.CLEAR;
      return { weather: was.report.weather, white: was.snowedAt !== null && ms - was.snowedAt < LIES_MS };
    },
  };
}

/** One weather all the time: for tests, and for a picture that has to come out the same twice. */
export const fixedWeather = (weather: rules.Weather): WeatherSource => ({ at: () => ({ weather, white: weather === 'snow' }) });

/** `WEATHER`: unset or `live` reads the station; `clear`, `cloud`, `rain` or `snow` holds that one. */
export function weatherFromEnv(env: Record<string, string | undefined>, warn: (message: string, err: unknown) => void): WeatherSource {
  const value = env['WEATHER']?.trim().toLowerCase();
  const held = rules.WEATHERS.find((w) => w === value);
  if (held) return fixedWeather(held);
  if (value && value !== 'live') warn(`WEATHER is not one of: live, ${rules.WEATHERS.join(', ')}. The sky stays clear.`, value);
  return value && value !== 'live' ? fixedWeather('clear') : liveWeather(warn);
}
