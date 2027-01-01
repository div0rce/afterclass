// apps/web — the sky of Space Bus, painted on a canvas (docs/SPACEBUS.md §5). Flat shapes with an ink line,
// one hard shadow down and to the right, like the rest of Afterclass. It draws the sky it is given and
// decides nothing. Everything still in it (stars, planets, bus stops) is placed by where it is in the whole
// sky, so what one phone cuts off at its edge the next phone goes on with.
import { party } from '@quad/core';

const { WIDE, TALL, HEADINGS, BUS_SIZE, SHOT_STEP, corner } = party.space;
type Sky = party.space.Sky;

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';
/** The two teams: the front row and the back row. */
export const TEAM_INK = ['#b9ff3d', '#ff8f6b'] as const;
const TEAM_SHADE = ['#78b316', '#c2553a'] as const;
const GLASS = '#8fd3ff';
const PLANETS = ['#5f7cff', '#c08bff', '#ffd635', '#37b38a', '#ff9fb8'] as const;

/** A name as it fits beside a bus. */
export const short = (handle: string): string => (handle.length > 12 ? `${handle.slice(0, 11)}…` : handle);

/** A number in [0, 1) that is always the same for the same thing. */
export function fixed(n: number): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

interface Painting {
  readonly sky: Sky;
  /** Where each bus is drawn: its place, eased. */
  readonly places: ReadonlyArray<{ readonly x: number; readonly y: number }>;
  /** How far into the next step it is, for the shots. */
  readonly part: number;
  readonly now: number;
  /** Less motion: nothing twinkles or flickers. */
  readonly still: boolean;
  readonly width: number;
  readonly height: number;
  readonly names: readonly (string | null)[];
  readonly signs: readonly string[];
  readonly you: number | null;
  /** The window being looked through. */
  readonly pane: number;
}

function round(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function planets(ctx: CanvasRenderingContext2D, windows: number): void {
  for (let seat = 0; seat < windows; seat += 1) {
    const at = corner(windows, seat);
    // One planet near a corner of each window, big enough to run onto the next phone.
    const x = at.x + (fixed(seat * 7 + 1) < 0.5 ? 130 : WIDE - 130);
    const y = at.y + 260 + fixed(seat * 7 + 2) * (TALL - 520);
    const r = 110 + fixed(seat * 7 + 3) * 90;
    const color = PLANETS[seat % PLANETS.length] as string;
    ctx.fillStyle = 'rgb(11 13 28 / 45%)';
    ctx.beginPath();
    ctx.arc(x + 16, y + 16, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.clip();
    ctx.fillStyle = INK;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.arc(x - r * 0.35, y - r * 0.35, r * 1.15, 0, Math.PI * 2);
    ctx.rect(x + r * 2, y - r * 2, -r * 4, r * 4);
    ctx.fill('evenodd');
    // Craters, the same on every phone that can see this planet.
    ctx.globalAlpha = 0.25;
    for (let k = 0; k < 4; k += 1) {
      const turn = fixed(seat * 31 + k) * Math.PI * 2;
      const far = r * (0.25 + 0.5 * fixed(seat * 37 + k));
      ctx.beginPath();
      ctx.arc(x + Math.cos(turn) * far, y + Math.sin(turn) * far, r * (0.1 + 0.08 * (k % 2)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    // And its bus stop, because of course it has one.
    const sx = x - 8;
    const sy = y - r - 8;
    ctx.strokeStyle = '#8d97c9';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(sx, sy + 20);
    ctx.lineTo(sx, sy - 76);
    ctx.stroke();
    ctx.fillStyle = '#8d97c9';
    round(ctx, sx - 38, sy - 140, 76, 76, 14);
    ctx.fill();
    ctx.fillStyle = '#141838';
    ctx.font = '400 30px sans-serif';
    round(ctx, sx - 22, sy - 122, 44, 32, 6);
    ctx.fill();
    ctx.fillRect(sx - 18, sy - 88, 10, 10);
    ctx.fillRect(sx + 8, sy - 88, 10, 10);
  }
}

function bus(ctx: CanvasRenderingContext2D, b: party.space.Bus, at: { readonly x: number; readonly y: number }, sign: string, name: string, yours: boolean, p: Painting): void {
  const safe = p.now < b.safe;
  ctx.save();
  ctx.translate(at.x, at.y);
  // Just back: a dashed ring, so a shot that goes through is no surprise.
  if (b.shield || safe) {
    ctx.strokeStyle = safe ? PAPER : GLASS;
    ctx.lineWidth = b.shield > 1 ? 16 : 9;
    ctx.setLineDash(safe ? [22, 18] : []);
    ctx.beginPath();
    ctx.arc(0, 0, BUS_SIZE + 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.save();
  ctx.rotate((b.h * 2 * Math.PI) / HEADINGS);
  if (b.go && !b.tow) {
    const puff = p.still ? 46 : 36 + 22 * fixed(Math.floor(p.now / 60) + b.h);
    for (const y of [-24, 24]) {
      ctx.fillStyle = '#ffd635';
      ctx.strokeStyle = INK;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(-86, y - 15);
      ctx.lineTo(-88 - puff, y);
      ctx.lineTo(-86, y + 15);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
    }
  }
  const color = TEAM_INK[b.team];
  ctx.strokeStyle = INK;
  ctx.lineWidth = 9;
  ctx.fillStyle = TEAM_SHADE[b.team];
  for (const x of [-56, 36]) {
    round(ctx, x, -54, 30, 108, 8);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = color;
  round(ctx, -90, -44, 180, 88, 20);
  ctx.fill();
  ctx.stroke();
  // The windshield, the lamps and the door side.
  ctx.fillStyle = GLASS;
  round(ctx, 56, -34, 22, 68, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = PAPER;
  for (const y of [-38, 24]) ctx.fillRect(84, y, 12, 14);
  if (p.now < b.triple) {
    ctx.fillStyle = '#ffd635';
    for (const y of [-34, 0, 34]) {
      round(ctx, 84, y - 9, 30, 18, 6);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
  // The sign on the roof reads the same whichever way the bus points.
  ctx.fillStyle = INK;
  const wide = Math.max(52, sign.length * 27 + 18);
  round(ctx, -wide / 2, -25, wide, 50, 10);
  ctx.fill();
  ctx.fillStyle = PAPER;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 38px sans-serif';
  ctx.fillText(sign, 0, 2);
  // What is left of it, and whose it is.
  for (let i = 0; i < party.space.HITS; i += 1) {
    ctx.fillStyle = i < party.space.HITS - b.hits ? color : 'rgb(247 244 234 / 25%)';
    ctx.fillRect(-45 + i * 32, 108, 26, 10);
  }
  ctx.font = `700 ${yours ? 42 : 36}px sans-serif`;
  ctx.lineWidth = 10;
  ctx.strokeStyle = INK;
  ctx.fillStyle = yours ? color : PAPER;
  ctx.strokeText(name, 0, 148);
  ctx.fillText(name, 0, 148);
  ctx.restore();
}

function crate(ctx: CanvasRenderingContext2D, box: party.space.Box, x: number, p: Painting): void {
  ctx.save();
  ctx.translate(x, box.y);
  if (!p.still) ctx.rotate(Math.sin(p.now / 500 + box.id) * 0.12);
  ctx.fillStyle = 'rgb(11 13 28 / 45%)';
  round(ctx, -48, -48, 120, 120, 18);
  ctx.fill();
  ctx.fillStyle = '#ffd635';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 9;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  round(ctx, -60, -60, 120, 120, 18);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.beginPath();
  if (box.kind === 'shield') {
    ctx.moveTo(0, -38);
    ctx.lineTo(34, -24);
    ctx.quadraticCurveTo(34, 22, 0, 40);
    ctx.quadraticCurveTo(-34, 22, -34, -24);
    ctx.closePath();
    ctx.fill();
  } else if (box.kind === 'triple') {
    for (const k of [-26, 0, 26]) round2(ctx, k - 7, k ? -18 : -34, 14, 52);
    ctx.fill();
  } else {
    // A hook on a cable.
    ctx.moveTo(0, -42);
    ctx.lineTo(0, 4);
    ctx.arc(-14, 12, 20, -0.4, Math.PI, false);
    ctx.lineWidth = 12;
    ctx.stroke();
  }
  ctx.restore();
}
/** Adds a rounded bar to the path being drawn. */
function round2(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.roundRect(x, y, w, h, 7);
}

export function paintSky(ctx: CanvasRenderingContext2D, p: Painting): void {
  const { sky } = p;
  const from = corner(sky.windows, p.pane);
  ctx.setTransform(p.width / WIDE, 0, 0, p.height / TALL, 0, 0);
  ctx.fillStyle = '#1b1f5c';
  ctx.fillRect(0, 0, WIDE, TALL);
  ctx.translate(-from.x, -from.y);
  for (let i = 0; i < 46; i += 1) {
    const n = p.pane * 100 + i;
    const size = 3 + fixed(n + 5_000) * 6;
    ctx.globalAlpha = p.still ? 0.6 : 0.35 + 0.45 * Math.abs(Math.sin(p.now / 900 + i * 2));
    ctx.fillStyle = PAPER;
    const [x, y] = [from.x + fixed(n) * WIDE, from.y + fixed(n + 9_000) * TALL];
    ctx.fillRect(x, y, size, size);
    // Every ninth star is a big one, with four points.
    if (i % 9 === 0) {
      ctx.fillRect(x - 12, y, 24 + size, size);
      ctx.fillRect(x, y - 12, size, 24 + size);
    }
  }
  ctx.globalAlpha = 1;
  planets(ctx, sky.windows);
  for (const box of sky.boxes) crate(ctx, box, box.x + box.dx * p.part, p);
  for (const s of sky.shots) {
    const turn = (s.h * 2 * Math.PI) / HEADINGS;
    ctx.save();
    ctx.translate(s.x + Math.cos(turn) * SHOT_STEP * p.part, s.y + Math.sin(turn) * SHOT_STEP * p.part);
    ctx.rotate(turn);
    ctx.fillStyle = TEAM_INK[sky.buses[s.by]?.team ?? 0];
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    round(ctx, -26, -9, 52, 18, 9);
    ctx.stroke();
    ctx.fill();
    ctx.restore();
  }
  sky.buses.forEach((b, i) => {
    const at = p.places[i];
    if (!at) return;
    if (b.tow) {
      ctx.strokeStyle = PAPER;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(at.x, at.y);
      ctx.lineTo(b.tow.x, b.tow.y);
      ctx.stroke();
    }
    if (b.out) {
      // Knocked out: a burst where it was, gone within half a second.
      const age = (p.now - (b.out - party.space.WAIT_MS)) / 500;
      if (age < 0 || age > 1) return;
      ctx.fillStyle = TEAM_INK[b.team];
      ctx.strokeStyle = INK;
      ctx.lineWidth = 8;
      ctx.beginPath();
      for (let k = 0; k < 18; k += 1) {
        const r = (k % 2 ? 60 : 130) * (p.still ? 1 : 0.5 + age * 0.9);
        ctx.lineTo(at.x + Math.cos((k * Math.PI) / 9) * r, at.y + Math.sin((k * Math.PI) / 9) * r);
      }
      ctx.closePath();
      ctx.globalAlpha = 1 - age * 0.8;
      ctx.stroke();
      ctx.fill();
      ctx.globalAlpha = 1;
      return;
    }
    const name = p.names[i];
    bus(ctx, b, at, p.signs[i] ?? '', i === p.you ? 'you' : name ? `@${short(name)}` : 'Computer', i === p.you, p);
  });
}
