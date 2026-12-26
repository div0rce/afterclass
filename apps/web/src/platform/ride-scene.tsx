// apps/web — the picture behind the ride to a player's room (platform/motion.tsx): a wet street on
// campus and the red bus, close up, under the sky the campus has right now. The art is drawn by
// scripts/ride-art.mjs into platform/ride/: per sky and screen shape, one empty street and the bus
// driving right and left. Only the sign is lit here, because its route changes with the player and the day.
import type { StaticImageData } from 'next/image';
import type { ReactElement } from 'react';
import { room as rules, type tenant } from '@quad/core';
import dayPhone from './ride/day-phone.png';
import dayPhoneLeft from './ride/day-phone-left.png';
import dayPhoneRight from './ride/day-phone-right.png';
import dayWide from './ride/day-wide.png';
import dayWideLeft from './ride/day-wide-left.png';
import dayWideRight from './ride/day-wide-right.png';
import duskPhone from './ride/dusk-phone.png';
import duskPhoneLeft from './ride/dusk-phone-left.png';
import duskPhoneRight from './ride/dusk-phone-right.png';
import duskWide from './ride/dusk-wide.png';
import duskWideLeft from './ride/dusk-wide-left.png';
import duskWideRight from './ride/dusk-wide-right.png';
import nightPhone from './ride/night-phone.png';
import nightPhoneLeft from './ride/night-phone-left.png';
import nightPhoneRight from './ride/night-phone-right.png';
import nightWide from './ride/night-wide.png';
import nightWideLeft from './ride/night-wide-left.png';
import nightWideRight from './ride/night-wide-right.png';

export type RideSky = 'day' | 'dusk' | 'night';
export type RideShape = 'phone' | 'wide';
export type RideSide = 'left' | 'right';
type Art = Readonly<Record<'street' | RideSide, StaticImageData>>;

export const RIDE_ART: Readonly<Record<RideSky, Readonly<Record<RideShape, Art>>>> = {
  day: { phone: { street: dayPhone, left: dayPhoneLeft, right: dayPhoneRight }, wide: { street: dayWide, left: dayWideLeft, right: dayWideRight } },
  dusk: { phone: { street: duskPhone, left: duskPhoneLeft, right: duskPhoneRight }, wide: { street: duskWide, left: duskWideLeft, right: duskWideRight } },
  night: { phone: { street: nightPhone, left: nightPhoneLeft, right: nightPhoneRight }, wide: { street: nightWide, left: nightWideLeft, right: nightWideRight } },
};

/** A campus that does not say where it is gets the same sky the API gives its rooms (streaks.ts). */
export const NOWHERE = { lat: 40, lon: 0 } as const;

/** The sky over campus now, as the room's window has it. Sunrise and sunset share one drawing. */
export function rideSky(now: Date, campus: Pick<tenant.TenantConfig, 'timeZone' | 'place'>): RideSky {
  const { light } = rules.skyAt(now, campus.timeZone ?? 'UTC', campus.place ?? NOWHERE);
  return light === 'dawn' ? 'dusk' : light;
}

/** The size each drawing is made at, and how long its lens is, in the drawing's own pixels (scripts/ride-art.mjs). */
export const RIDE_SIZE: Readonly<Record<RideShape, { readonly w: number; readonly h: number; readonly lens: number }>> = {
  phone: { w: 440, h: 956, lens: 390 },
  wide: { w: 960, h: 600, lens: 430 },
};

/** The phone drawing covers every phone at one drawn pixel to one CSS pixel; anything larger takes the wide one. */
export const rideShape = (width: number, height: number): RideShape => (width <= RIDE_SIZE.phone.w && height <= RIDE_SIZE.phone.h ? 'phone' : 'wide');

// ---- The sign -------------------------------------------------------------------------------------
// Five lamps by seven to a letter, set on the bus's own sign box: each lamp is a corner of the drawing's
// space put through the drawing's camera, so the route leans with the nose of the bus.

export const LETTERS: Readonly<Record<string, string>> = {
  A: '01110 10001 10001 11111 10001 10001 10001',
  B: '11110 10001 10001 11110 10001 10001 11110',
  C: '01111 10000 10000 10000 10000 10000 01111',
  D: '11110 10001 10001 10001 10001 10001 11110',
  E: '11111 10000 10000 11110 10000 10000 11111',
  F: '11111 10000 10000 11110 10000 10000 10000',
  G: '01111 10000 10000 10111 10001 10001 01111',
  H: '10001 10001 10001 11111 10001 10001 10001',
  I: '11111 00100 00100 00100 00100 00100 11111',
  J: '00111 00010 00010 00010 00010 10010 01100',
  K: '10001 10010 10100 11000 10100 10010 10001',
  L: '10000 10000 10000 10000 10000 10000 11111',
  M: '10001 11011 10101 10101 10001 10001 10001',
  N: '10001 11001 10101 10101 10011 10001 10001',
  O: '01110 10001 10001 10001 10001 10001 01110',
  P: '11110 10001 10001 11110 10000 10000 10000',
  Q: '01110 10001 10001 10001 10101 10010 01101',
  R: '11110 10001 10001 11110 10100 10010 10001',
  S: '01111 10000 10000 01110 00001 00001 11110',
  T: '11111 00100 00100 00100 00100 00100 00100',
  U: '10001 10001 10001 10001 10001 10001 01110',
  V: '10001 10001 10001 10001 10001 01010 00100',
  W: '10001 10001 10001 10101 10101 11011 10001',
  X: '10001 10001 01010 00100 01010 10001 10001',
  Y: '10001 10001 01010 00100 00100 00100 00100',
  Z: '11111 00001 00010 00100 01000 10000 11111',
  0: '01110 10001 10011 10101 11001 10001 01110',
  1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00110 01000 10000 11111',
  3: '11110 00001 00001 01110 00001 00001 11110',
  4: '00010 00110 01010 10010 11111 00010 00010',
  5: '11111 10000 11110 00001 00001 10001 01110',
  6: '01110 10000 10000 11110 10001 10001 01110',
  7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00001 01110',
  ' ': '00000 00000 00000 00000 00000 00000 00000',
};
/** Whether the bus can show this sign: every letter of it has lamps. */
export const canShow = (sign: string): boolean => [...sign].every((c) => c in LETTERS);

// The iPhone app lights its bus with these same numbers (native-ride.test.ts writes them out for it).
const EYE = [2.66, 3.5, 1.3] as const;
const FORWARD = [-0.7795192942832173, -0.6135105556858654, 0.12631099675885465] as const;
const RIGHT = [-0.6184640248334864, 0.7858131139060769, 0] as const;
const UP = [0.09925683768365597, 0.0781188074362107, 0.9919906915378716] as const;
const dot = (a: readonly [number, number, number], b: readonly [number, number, number]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** How far forward the nose stands at a height and a distance from its middle: the curve the drawing uses. */
const nose = (y: number, z: number): number => {
  const a = Math.abs(y) / 1.3;
  return -0.09 * a * a - 0.2 * a ** 9 - 0.11 * (z - 1.2) - 0.12 * Math.max(0, z - 2.3) ** 2;
};
/** The lamps' box: its top, a lamp's height, the widest a lamp gets and the widest the lit row may be, in metres. */
const TOP = 2.848;
const LAMP_H = 0.047;
const LAMP_W = 0.082;
const ROW_W = 2.1;
export const SIGN = { eye: EYE, forward: FORWARD, right: RIGHT, up: UP, top: TOP, lampH: LAMP_H, lampW: LAMP_W, rowW: ROW_W } as const;

/** The point the street runs to, in the drawing of a bus driving right: motion.css brings the bus out of it. */
export function farRoad(shape: RideShape): readonly [number, number] {
  const { w, h, lens } = RIDE_SIZE[shape];
  return [w / 2 - (RIGHT[0] / FORWARD[0]) * lens, h / 2 - (UP[0] / FORWARD[0]) * lens];
}

/** Where a point of the nose lands in the drawing. */
function place(y: number, z: number, shape: RideShape, side: RideSide): readonly [number, number] {
  const { w, h, lens } = RIDE_SIZE[shape];
  const d = [nose(y, z) - EYE[0], y - EYE[1], z - EYE[2]] as const;
  const deep = dot(d, FORWARD);
  const x = w / 2 - (dot(d, RIGHT) / deep) * lens;
  return [side === 'left' ? w - x : x, h / 2 - (dot(d, UP) / deep) * lens];
}

/** The lit lamps of a sign, as one SVG path over the drawing. */
export function signPath(sign: string, shape: RideShape, side: RideSide): string {
  const columns = sign.length * 6 - 1;
  const lampW = Math.min(LAMP_W, ROW_W / columns);
  const at = (column: number, row: number): string => {
    const along = column * lampW - (columns * lampW) / 2;
    const [x, y] = place(side === 'left' ? along : -along, TOP - row * LAMP_H, shape, side);
    return `${x.toFixed(1)} ${y.toFixed(1)}`;
  };
  let path = '';
  [...sign].forEach((letter, i) => {
    (LETTERS[letter] ?? '').split(' ').forEach((row, v) => {
      // Lamps side by side are drawn as one run, so no seam shows between them.
      for (const run of row.matchAll(/1+/g)) {
        const from = i * 6 + run.index;
        const to = from + run[0].length;
        path += `M${at(from, v)}L${at(to, v)}L${at(to, v + 1)}L${at(from, v + 1)}Z`;
      }
    });
  });
  return path;
}

/** The street and the bus. `side` is the way the bus drives. */
export function RideScene({ sky, shape, side, sign }: { readonly sky: RideSky; readonly shape: RideShape; readonly side: RideSide; readonly sign: string }): ReactElement {
  const art = RIDE_ART[sky][shape];
  const { w, h } = RIDE_SIZE[shape];
  return (
    <div className="mo-stage" data-shape={shape}>
      <img className="mo-street" src={art.street.src} alt="" width={w} height={h} draggable={false} />
      <div className="mo-bus">
        <img src={art[side].src} alt="" width={w} height={h} draggable={false} />
        <svg className="mo-sign" data-sign={sign} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false">
          <path d={signPath(sign, shape, side)} fill="#ffc23d" />
        </svg>
      </div>
    </div>
  );
}

const kept = new Map<string, HTMLImageElement>();
/** Fetch the three pictures the next ride needs, so the bus is there on the tap. */
export function readyRide(sky: RideSky, shape: RideShape): void {
  for (const { src } of Object.values(RIDE_ART[sky][shape])) {
    if (kept.has(src)) continue;
    const image = new Image();
    image.fetchPriority = 'low';
    image.src = src;
    kept.set(src, image);
  }
}
