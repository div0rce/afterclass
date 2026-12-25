// @quad/core — the sky over a campus (docs/ROOM.md §2b): the season, the hour's light, where the sun or
// the moon stands and what the weather is. Pure: the moment, the campus's place and the last weather
// report go in. The sun and moon follow the short formulas of the Astronomical Almanac, which are right
// to about a minute, far finer than a drawing shows.
export type Season = 'winter' | 'spring' | 'summer' | 'fall';
export type Light = 'dawn' | 'day' | 'dusk' | 'night';
export type Weather = 'clear' | 'cloud' | 'rain' | 'snow';
export const WEATHERS: readonly Weather[] = ['clear', 'cloud', 'rain', 'snow'];

/** Where a campus is, in degrees: north and east are positive. */
export interface Place {
  readonly lat: number;
  readonly lon: number;
}

/** What the weather is doing: `white` when snow is lying. */
export interface Air {
  readonly weather: Weather;
  readonly white: boolean;
}
export const CLEAR: Air = { weather: 'clear', white: false };

export interface Sky extends Partial<Air> {
  readonly season: Season;
  readonly light: Light;
  /** How far along its way across the sky the sun is, 0 at sunrise and 1 at sunset. Absent when it is down. */
  readonly sun?: number;
  /** The same for the moon, and how much of its month has gone: 0 is new, 0.5 full. Absent when it is down, or by day. */
  readonly moon?: { readonly at: number; readonly phase: number };
}

const DAY_MS = 86_400_000;
const rad = (deg: number): number => (deg * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;
const turn = (d: number): number => ((d % 360) + 360) % 360;
/** Days since noon on 1 January 2000, in Greenwich. */
const daysSince2000 = (now: Date): number => now.getTime() / DAY_MS - 10_957.5;

interface Spot {
  /** Where it is along the sky's year, and how far north of the equator. */
  readonly ra: number;
  readonly dec: number;
}

function along(longitude: number, latitude: number, days: number): Spot {
  const tilt = rad(23.439 - 0.0000004 * days);
  const l = rad(longitude);
  const b = rad(latitude);
  const dec = Math.asin(Math.sin(b) * Math.cos(tilt) + Math.cos(b) * Math.sin(tilt) * Math.sin(l));
  const ra = Math.atan2(Math.sin(l) * Math.cos(tilt) - Math.tan(b) * Math.sin(tilt), Math.cos(l));
  return { ra: turn(deg(ra)), dec: deg(dec) };
}

function sunLongitude(days: number): number {
  const g = rad(357.528 + 0.9856003 * days);
  return turn(280.46 + 0.9856474 * days + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
}

function moonLongitude(days: number): { readonly longitude: number; readonly latitude: number } {
  const m = rad(134.963 + 13.064993 * days);
  return { longitude: turn(218.316 + 13.176396 * days + 6.289 * Math.sin(m)), latitude: 5.128 * Math.sin(rad(93.272 + 13.22935 * days)) };
}

/** How far a body is past its highest point, in degrees of the sky's turn (-180 to 180), and how many of those it is up on each side of it. */
function pass(spot: Spot, days: number, place: Place, low: number): { readonly hour: number; readonly half: number } {
  const here = turn(280.46062 + 360.98564737 * days + place.lon);
  const hour = turn(here - spot.ra + 180) - 180;
  const cos = (Math.sin(rad(low)) - Math.sin(rad(place.lat)) * Math.sin(rad(spot.dec))) / (Math.cos(rad(place.lat)) * Math.cos(rad(spot.dec)));
  return { hour, half: deg(Math.acos(Math.max(-1, Math.min(1, cos)))) };
}

/** A body is seen to rise and set a little under the level line: the air bends its light. */
const EDGE = -0.833;
/** Degrees of turn round sunrise and sunset that are dawn and dusk: half an hour before the one to 45 minutes after, and the other way about. */
const OUTSIDE = 7.5;
const INSIDE = 11.25;

/** The sky at `now` where the campus is. The season goes by the campus's own calendar month. */
export function skyAt(now: Date, timeZone: string, place: Place, air: Air = CLEAR): Sky {
  const month = Number(new Intl.DateTimeFormat('en-US', { timeZone, month: 'numeric' }).format(now));
  const season: Season = month === 12 || month <= 2 ? 'winter' : month <= 5 ? 'spring' : month <= 8 ? 'summer' : 'fall';
  const days = daysSince2000(now);
  const sunAt = sunLongitude(days);
  const sun = pass(along(sunAt, 0, days), days, place, EDGE);
  const toEdge = sun.half - Math.abs(sun.hour);
  const light: Light = toEdge > INSIDE ? 'day' : toEdge < -OUTSIDE ? 'night' : sun.hour < 0 ? 'dawn' : 'dusk';
  const round = (v: number): number => Math.round(v * 1000) / 1000;
  const m = moonLongitude(days);
  const moon = pass(along(m.longitude, m.latitude, days), days, place, EDGE);
  const moonUp = moon.half > Math.abs(moon.hour);
  return {
    season,
    light,
    weather: air.weather,
    white: air.white,
    ...(toEdge >= 0 ? { sun: round((sun.hour + sun.half) / (2 * sun.half)) } : {}),
    ...(moonUp && toEdge < 0 ? { moon: { at: round((moon.hour + moon.half) / (2 * moon.half)), phase: round(turn(m.longitude - sunAt) / 360) } } : {}),
  };
}
