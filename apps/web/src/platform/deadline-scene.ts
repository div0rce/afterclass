// apps/web — the picture of Drunk Deadline (docs/DEADLINE.md §4): a dorm desk at three to midnight,
// seen over the student's shoulder. Flat color, one ink line, one light: the laptop's. Everything is
// drawn here in the rules' own units (800 by 1420), so what is on the desk is exactly where the rules
// have it. Nothing in it is a drink or a party, and nothing may be added that is.
import { deadline as dl } from '@quad/core';

const INK = '#0b0d1c';
const PAPER = '#f7f4ea';
const SKIN = '#d8935f';
const SKIN_DARK = '#b56f43';
const HOODIE = '#ff6b5e';
const HOODIE_DARK = '#d1443f';
const HAIR = '#3b2346';
const HAIR_LIGHT = '#5b3a6b';
const YES = '#3ddc84';
const NO = '#ff6b6b';
const GOLD = '#ffd635';
const DESK = 640;
const HINGE = 712;

type Ctx = CanvasRenderingContext2D;
export type DeskMode = 'lobby' | 'play';
/** Something that happened, for the page to sound and say. */
export type DeskEvent = dl.Fx;

export interface Desk {
  /** Draw this state. */
  frame(input: { readonly now: number; readonly state: dl.State; readonly mode: DeskMode }): void;
  /** Where a point of the canvas is on the desk. */
  toDesk(px: number, py: number): readonly [number, number];
  /** Where a point of the desk is on the canvas, in CSS pixels. */
  toPage(x: number, y: number): readonly [number, number];
  /** CSS pixels to one unit of the desk. */
  scale(): number;
  dispose(): void;
}

interface Pop {
  readonly t: dl.Fx['t'];
  readonly x: number;
  readonly y: number;
  readonly text: string;
  readonly since: number;
  readonly lean: number;
}

const TAU = Math.PI * 2;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const near = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

/** What the six tabs are. The class page is the first, as it is in the rules. */
export const PAGES = ['HISTORY 101', 'Cat falls off', 'Cart (14)', 'how to essay', 'Chess', 'Map'] as const;

function box(c: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}
/** Fill what is drawn, then go round it in ink. */
function ink(c: Ctx, fill: string, width = 7): void {
  c.fillStyle = fill;
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = width;
  c.stroke();
}
function shape(c: Ctx, points: readonly (readonly [number, number])[]): void {
  c.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
  c.closePath();
}
function disc(c: Ctx, x: number, y: number, rx: number, ry = rx): void {
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, TAU);
}

// ---- The face in the corner of the screen -----------------------------------------------------------

/** How the student is doing, drawn small beside the clock. */
export function drawFace(c: Ctx, size: number, s: dl.State, now: number, reduced: boolean): void {
  c.save();
  c.scale(size / 100, size / 100);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.fillStyle = '#3a2f6b';
  c.fillRect(0, 0, 100, 100);
  const out = s.asleep;
  const done = s.phase === 'sent' || (s.phase === 'over' && s.left !== null);
  const low = out ? 1 : near(s.drop / 100, 0, 1);
  const late = !done && s.phase === 'play' && s.limit - s.t < 300;
  c.translate(50, 56 + low * 12);
  c.rotate(out ? 0.42 : reduced ? 0 : Math.sin(now / 900) * 0.06 + low * 0.12);
  // Neck and hoodie.
  c.beginPath();
  c.moveTo(-58, 70);
  c.quadraticCurveTo(-44, 34, 0, 34);
  c.quadraticCurveTo(44, 34, 58, 70);
  c.closePath();
  ink(c, HOODIE, 4);
  disc(c, -33, 4, 7, 9);
  ink(c, SKIN, 4);
  disc(c, 33, 4, 7, 9);
  ink(c, SKIN, 4);
  box(c, -32, -32, 64, 68, 28);
  ink(c, SKIN, 4);
  // Hair.
  shape(c, [[-35, -4], [-40, -26], [-28, -30], [-30, -44], [-14, -38], [-6, -52], [4, -38], [20, -48], [20, -34], [38, -32], [32, -18], [35, -4], [26, -16], [8, -14], [-4, -20], [-18, -12]]);
  ink(c, HAIR, 4);
  // Cheeks.
  c.fillStyle = '#f0705f';
  c.globalAlpha = 0.55;
  disc(c, -19, 14, 7, 4);
  c.fill();
  disc(c, 19, 14, 7, 4);
  c.fill();
  c.globalAlpha = 1;
  const shut = done ? 1 : out ? 1 : low;
  for (const side of [-1, 1]) {
    const x = side * 13;
    if (shut > 0.96) {
      c.beginPath();
      if (done) c.arc(x, 5, 7, Math.PI, 0);
      else c.arc(x, 0, 7, 0.1, Math.PI - 0.1);
      c.strokeStyle = INK;
      c.lineWidth = 4;
      c.stroke();
      continue;
    }
    const open = late ? 11 : 9;
    disc(c, x, 1, 9, open);
    ink(c, '#fff', 3);
    c.save();
    disc(c, x, 1, 9, open);
    c.clip();
    c.fillStyle = INK;
    disc(c, x + side * -2, 3 - low * 2, late ? 2.6 : 4);
    c.fill();
    c.fillStyle = SKIN_DARK;
    c.fillRect(x - 12, -14, 24, 5 + near(shut + (side > 0 ? 0.16 : 0), 0, 1) * 17);
    c.restore();
  }
  c.beginPath();
  c.strokeStyle = INK;
  c.lineWidth = 4;
  if (done) c.arc(0, 15, 9, 0.15, Math.PI - 0.15);
  else if (out) c.ellipse(2, 22, 6, 5, 0, 0, TAU);
  else if (late) {
    for (let i = 0; i <= 6; i += 1) c.lineTo(-10 + i * 3.4, 21 + (i % 2 === 0 ? -2 : 2));
  } else {
    c.moveTo(-9, 21);
    c.quadraticCurveTo(-2, 23 - low * 3, 9, 19 + low * 4);
  }
  c.stroke();
  if (out) {
    // A key that stayed on the cheek.
    c.rotate(-0.2);
    box(c, 12, 10, 16, 15, 4);
    ink(c, PAPER, 3);
  }
  c.restore();
}

// ---- The desk --------------------------------------------------------------------------------------

export function createDesk(canvas: HTMLCanvasElement, opts: { readonly reduced: boolean; readonly onEvent?: (e: DeskEvent) => void }): Desk {
  const found = canvas.getContext('2d');
  if (!found) throw new Error('no canvas');
  const c: Ctx = found;
  const face = getComputedStyle(canvas).getPropertyValue('--font-display').trim() || 'Arial Black';
  const text = getComputedStyle(canvas).getPropertyValue('--font-text').trim() || 'system-ui';
  const big = (size: number): string => `400 ${size}px ${face}, "Arial Black", sans-serif`;
  const small = (size: number): string => `800 ${size}px ${text}, system-ui, sans-serif`;
  const { reduced } = opts;

  let k = 1;
  let ox = 0;
  let oy = 0;
  let wide = 0;
  let high = 0;
  let dpr = 1;
  let room: HTMLCanvasElement | null = null;
  let roomFor = '';
  let night: HTMLCanvasElement | null = null;
  let pops: Pop[] = [];
  let heard = 0;
  let of: dl.State | null = null;
  let last = 0;
  /** What is shown, which follows the rules' thirty steps a second smoothly. */
  const show = { x: [170, 630], y: [1330, 1330], drop: 0, sway: 0, lid: 0, boxX: 400, fx: 200, fy: 610, asleep: 0, jolt: 0, cx: 0, cy: 0, tiles: [] as [number, number][] };

  const write = (say: string, x: number, y: number, fill: string, font: string, align: CanvasTextAlign = 'center', room_ = 9_999): void => {
    c.font = font;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillStyle = fill;
    c.fillText(say, x, y, room_);
  };
  const shout = (say: string, x: number, y: number, fill: string, font: string, edge = 12): void => {
    c.font = font;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.strokeStyle = INK;
    c.lineWidth = edge;
    c.strokeText(say, x + 4, y + 5);
    c.strokeText(say, x, y);
    c.fillStyle = fill;
    c.fillText(say, x, y);
  };

  function fit(mode: DeskMode): void {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    if (mode === 'play') {
      k = Math.min(w / dl.WIDE, h / dl.DEEP);
      ox = (w - dl.WIDE * k) / 2;
      // A tall phone leaves room over: most of it goes to the wall, some to the lap.
      oy = (h - dl.DEEP * k) * 0.62;
    } else {
      // The lobby looks through a shorter window, with the name of the game on the wall over the screen.
      k = Math.min((h - 126) / (dl.DEEP - 226), w / 640);
      ox = (w - dl.WIDE * k) / 2;
      oy = h - 1420 * k;
    }
    wide = w;
    high = h;
  }

  /** The wall, the bed and the desk do not move, so they are drawn once for each size. */
  function background(): void {
    const size = `${canvas.width}x${canvas.height}:${k.toFixed(4)}:${oy.toFixed(1)}`;
    if (room && roomFor === size) return;
    roomFor = size;
    room = document.createElement('canvas');
    room.width = canvas.width;
    room.height = canvas.height;
    const g = room.getContext('2d') as Ctx;
    g.setTransform(dpr * k, 0, 0, dpr * k, dpr * ox, dpr * oy);
    g.lineJoin = 'round';
    g.lineCap = 'round';
    const x0 = -ox / k - 10;
    const x1 = (wide - ox) / k + 10;
    const y0 = -oy / k - 10;
    const y1 = (high - oy) / k + 10;
    const wall = g.createLinearGradient(0, -200, 0, DESK);
    wall.addColorStop(0, '#231c4a');
    wall.addColorStop(1, '#43367a');
    g.fillStyle = wall;
    g.fillRect(x0, y0, x1 - x0, DESK - y0);
    // Painted cinder block, as every dorm has.
    g.strokeStyle = '#1d173f';
    g.globalAlpha = 0.35;
    g.lineWidth = 4;
    g.beginPath();
    for (let r = Math.floor(y0 / 92); r * 92 < DESK; r += 1) {
      g.moveTo(x0, r * 92);
      g.lineTo(x1, r * 92);
      for (let q = Math.floor(x0 / 210); q * 210 < x1; q += 1) {
        const x = q * 210 + (r % 2 === 0 ? 0 : 105);
        g.moveTo(x, r * 92);
        g.lineTo(x, r * 92 + 92);
      }
    }
    g.stroke();
    g.globalAlpha = 1;

    // The window, and the moon in it.
    box(g, 470, 60, 268, 330, 10);
    ink(g, '#10163f', 8);
    g.save();
    box(g, 470, 60, 268, 330, 10);
    g.clip();
    disc(g, 668, 138, 40);
    g.fillStyle = '#ffe9a8';
    g.fill();
    disc(g, 650, 128, 34);
    g.fillStyle = '#10163f';
    g.fill();
    g.fillStyle = '#ffffff';
    for (const [x, y, r] of [[510, 110, 4], [560, 168, 3], [600, 98, 3], [700, 226, 4], [530, 232, 3]] as const) {
      disc(g, x, y, r);
      g.fill();
    }
    shape(g, [[460, 400], [460, 300], [520, 300], [520, 268], [580, 268], [580, 322], [640, 322], [640, 286], [690, 262], [750, 286], [750, 400]]);
    g.fillStyle = '#070a22';
    g.fill();
    g.fillStyle = GOLD;
    for (const [x, y] of [[536, 290], [556, 290], [600, 342], [662, 312], [710, 312], [484, 322]] as const) g.fillRect(x, y, 11, 15);
    g.restore();
    g.strokeStyle = '#8f7fd0';
    g.lineWidth = 12;
    g.strokeRect(470, 60, 268, 330);
    g.beginPath();
    g.moveTo(604, 62);
    g.lineTo(604, 388);
    g.stroke();
    g.strokeStyle = INK;
    g.lineWidth = 5;
    g.strokeRect(462, 52, 284, 346);

    // A poster that has lost a corner.
    g.save();
    g.translate(210, 240);
    g.rotate(-0.05);
    shape(g, [[-112, -150], [112, -150], [112, 150], [-70, 150], [-112, 108]]);
    ink(g, '#1fb7a6', 7);
    g.fillStyle = GOLD;
    disc(g, 0, -22, 72);
    g.fill();
    g.strokeStyle = INK;
    g.stroke();
    shape(g, [[-94, 92], [-40, -6], [-8, 42], [26, -22], [94, 92]]);
    ink(g, '#0e7f77', 7);
    shape(g, [[-112, 108], [-70, 108], [-70, 150]]);
    ink(g, '#0e7f77', 6);
    g.restore();

    // Small lights on a string, pinned up in September.
    g.strokeStyle = INK;
    g.lineWidth = 5;
    for (let x = Math.floor(x0 / 260) * 260; x < x1; x += 260) {
      g.beginPath();
      g.moveTo(x, -6);
      g.quadraticCurveTo(x + 130, 66, x + 260, -6);
      g.stroke();
      for (const [t, color] of [[0.2, '#ff8fb1'], [0.5, GOLD], [0.8, '#51e9f4']] as const) {
        const lx = x + 260 * t;
        const ly = -6 + 4 * t * (1 - t) * 36 + 10;
        g.globalAlpha = 0.22;
        g.fillStyle = color;
        disc(g, lx, ly, 26);
        g.fill();
        g.globalAlpha = 1;
        disc(g, lx, ly, 9, 11);
        ink(g, color, 4);
      }
    }

    // The bed across the room, with a roommate who finished on Tuesday.
    box(g, -330, 452, 1120, 260, 16);
    ink(g, '#6b4a8f', 8);
    box(g, 560, 486, 210, 100, 40);
    ink(g, '#efe6ff', 7);
    disc(g, 640, 500, 56, 50);
    ink(g, '#9c6a46', 7);
    shape(g, [[590, 480], [600, 448], [622, 458], [640, 436], [656, 456], [684, 448], [692, 480], [660, 470], [620, 472]]);
    ink(g, '#1c1626', 6);
    box(g, 594, 486, 92, 26, 12);
    ink(g, '#ff8fb1', 6);
    g.beginPath();
    g.moveTo(-340, 720);
    g.lineTo(-340, 560);
    g.quadraticCurveTo(-120, 470, 40, 520);
    g.quadraticCurveTo(180, 452, 330, 500);
    g.quadraticCurveTo(470, 470, 596, 540);
    g.lineTo(600, 720);
    g.closePath();
    ink(g, '#4b6bdc', 8);
    g.strokeStyle = '#3550b5';
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(60, 560);
    g.quadraticCurveTo(200, 520, 300, 590);
    g.moveTo(-180, 590);
    g.quadraticCurveTo(-90, 560, 0, 610);
    g.moveTo(420, 556);
    g.quadraticCurveTo(480, 560, 520, 610);
    g.stroke();
    // One foot out.
    box(g, -92, 462, 46, 66, 22);
    ink(g, '#9c6a46', 7);

    // The desk.
    const wood = g.createLinearGradient(0, DESK, 0, 1420);
    wood.addColorStop(0, '#8b5236');
    wood.addColorStop(1, '#b06a3f');
    g.fillStyle = wood;
    g.fillRect(x0, DESK, x1 - x0, y1 - DESK);
    g.strokeStyle = '#764128';
    g.lineWidth = 5;
    g.beginPath();
    for (const [y, a, b] of [[700, -500, -30], [790, 790, 1500], [905, -900, 20], [1005, 830, 1700], [1180, -700, 330], [1262, 470, 1300], [1372, -300, 700], [1490, 100, 1400]] as const) {
      g.moveTo(a, y);
      g.quadraticCurveTo((a + b) / 2, y + 14, b, y);
    }
    g.stroke();
    g.fillStyle = INK;
    g.fillRect(x0, DESK - 5, x1 - x0, 9);

    // Left: the reading, unread. Right: a lamp, for a screen wide enough to have a right.
    for (const [x, y, w, h, color] of [[-330, 786, 250, 56, '#1fb7a6'], [-316, 730, 232, 58, GOLD], [-338, 672, 244, 60, '#ff8fb1']] as const) {
      box(g, x, y, w, h, 8);
      ink(g, color, 7);
      g.fillStyle = PAPER;
      g.fillRect(x + w - 32, y + 8, 28, h - 16);
      g.fillStyle = INK;
      g.fillRect(x + 26, y + h / 2 - 4, w * 0.4, 8);
    }
    box(g, 880, 760, 190, 40, 18);
    ink(g, '#2b2f66', 7);
    g.strokeStyle = INK;
    g.lineWidth = 26;
    g.beginPath();
    g.moveTo(975, 764);
    g.lineTo(1040, 520);
    g.lineTo(930, 380);
    g.stroke();
    g.strokeStyle = '#4b57b8';
    g.lineWidth = 13;
    g.stroke();
    shape(g, [[960, 330], [1000, 400], [880, 500], [800, 400]]);
    ink(g, '#ff7a1a', 7);

    // Pizza on a napkin, from some earlier day.
    g.save();
    g.translate(66, 1214);
    g.rotate(-0.28);
    shape(g, [[-74, -62], [72, -54], [66, 66], [-68, 62]]);
    ink(g, PAPER, 6);
    g.beginPath();
    g.moveTo(-50, -38);
    g.quadraticCurveTo(0, -62, 54, -34);
    g.lineTo(6, 62);
    g.closePath();
    ink(g, GOLD, 6);
    g.beginPath();
    g.moveTo(-56, -34);
    g.quadraticCurveTo(0, -66, 60, -30);
    g.strokeStyle = INK;
    g.lineWidth = 24;
    g.stroke();
    g.strokeStyle = '#d28a3d';
    g.lineWidth = 13;
    g.stroke();
    for (const [x, y] of [[-12, -14], [20, -4], [4, 26]] as const) {
      disc(g, x, y, 10);
      ink(g, '#e0432f', 4);
    }
    g.restore();
    // Two drafts.
    for (const [x, y, r] of [[744, 1196, 44], [700, 1252, 36]] as const) {
      shape(g, Array.from({ length: 9 }, (_, i) => [x + Math.cos((i / 9) * TAU) * r * (i % 2 === 0 ? 1 : 0.8), y + Math.sin((i / 9) * TAU) * r * (i % 2 === 0 ? 0.86 : 0.98)] as const));
      ink(g, PAPER, 6);
      g.strokeStyle = '#b9b3a2';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(x - r * 0.5, y - 4);
      g.lineTo(x, y + 8);
      g.lineTo(x + r * 0.4, y - 12);
      g.stroke();
    }

    // Night comes in from the corners.
    const dark = g.createRadialGradient(400, 640, 320, 400, 700, 1250);
    dark.addColorStop(0, '#0b0d1c00');
    dark.addColorStop(1, '#0b0d1cb0');
    g.fillStyle = dark;
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
  }

  // ---- The laptop -----------------------------------------------------------------------------------

  function keyboard(s: dl.State, now: number): void {
    // Its shadow, the slab, and the front edge.
    c.fillStyle = '#0b0d1c66';
    box(c, 52, HINGE + 24, 716, 436, 34);
    c.fill();
    box(c, 46, HINGE - 12, 708, 440, 34);
    ink(c, '#8d95b8', 8);
    box(c, 46, HINGE - 12, 708, 420, 34);
    ink(c, '#d5daee', 7);
    box(c, 92, 714, 616, 356, 16);
    c.fillStyle = '#9fa7ca';
    c.fill();
    box(c, 318, 1082, 164, 30, 12);
    c.fillStyle = '#b9c0dc';
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 4;
    c.stroke();
    const { x, y, w, h, cols, gap } = dl.KEYS;
    const hot = new Map<string, number>();
    for (const p of pops) if ((p.t === 'key' || p.t === 'between') && now - p.since < 200) hot.set(p.text || `${p.x}`, 1);
    dl.LETTERS.forEach((letter, i) => {
      const kx = x + (i % cols) * w + gap;
      const ky = y + Math.floor(i / cols) * h + gap;
      const pressed = hot.has(letter);
      const down = pressed ? 7 : 0;
      box(c, kx, ky + 5, w - gap * 2, h - gap * 2 - 3, 15);
      c.fillStyle = INK;
      c.fill();
      box(c, kx, ky + down - 3, w - gap * 2, h - gap * 2 - 5, 15);
      ink(c, pressed ? GOLD : s.step === 'write' && s.phase === 'play' ? '#ffffff' : '#e9ebf6', 5);
      write(letter, kx + (w - gap * 2) / 2, ky + down + 48, INK, big(44));
    });
  }

  /** The glass, in the rules' own places, squeezed as the lid comes up. */
  function screen(s: dl.State, now: number): void {
    c.fillStyle = '#eef1ff';
    c.fillRect(100, 250, 600, 460);
    if (s.phase === 'email') mail(s);
    else if (s.phase === 'reply') reply(s);
    else if (s.phase === 'sent' || (s.phase === 'over' && s.left !== null)) sent(s);
    else if (s.phase === 'missed' || s.phase === 'over') closed();
    else if (s.step === 'lid') {
      c.fillStyle = '#2743ff';
      c.fillRect(100, 250, 600, 460);
      write(dl.clockText(s).slice(0, 5), 400, 470, PAPER, big(120));
    } else if (s.step === 'write') paper(s, now);
    else if (s.step === 'tabs') tabs(s);
    else if (s.step === 'file') classPage(s, true);
    else submit(now);
    // The bar along the top, as wide as the glass.
    if (s.step !== 'lid' || s.phase !== 'play') {
      c.fillStyle = INK;
      c.fillRect(100, 250, 600, 36);
      [NO, GOLD, YES].forEach((color, i) => {
        disc(c, 124 + i * 24, 268, 7);
        c.fillStyle = color;
        c.fill();
      });
      write(dl.clockText(s), 684, 269, PAPER, small(24), 'right');
    }
  }

  function paper(s: dl.State, now: number): void {
    c.fillStyle = '#c9d0ee';
    c.fillRect(100, 286, 600, 424);
    box(c, 140, 306, 520, 460, 6);
    c.fillStyle = '#fff';
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 5;
    c.stroke();
    write('My Essay', 176, 352, INK, big(38), 'left');
    c.fillStyle = '#c8c3b6';
    c.fillRect(176, 380, 190, 10);
    // What has been written, large, wrapped every eleven letters.
    const rows: string[] = [];
    for (let i = 0; i < s.text.length; i += 11) rows.push(s.text.slice(i, i + 11));
    const shown = rows.slice(-4);
    c.font = big(50);
    shown.forEach((row, i) => write(row, 176, 434 + i * 60, INK, big(50), 'left', 450));
    const lastRow = shown.at(-1) ?? '';
    c.font = big(50);
    const caret = 180 + Math.min(450, c.measureText(lastRow).width);
    if (reduced || Math.floor(now / 400) % 2 === 0) {
      c.fillStyle = '#2743ff';
      c.fillRect(caret + 4, 408 + Math.max(0, shown.length - 1) * 60, 7, 50);
    }
    // One dot for each key a sentence takes.
    for (let i = 0; i < dl.keysOf(s); i += 1) {
      disc(c, 424 + i * 30, 354, 10);
      ink(c, i < s.typed ? YES : '#fff', 4);
    }
  }

  function tabs(s: dl.State): void {
    c.fillStyle = '#c9d0ee';
    c.fillRect(100, 286, 600, 424);
    const { x, y, w, h, cols, gap } = dl.TILES;
    s.tabs.forEach((page, i) => {
      const [tx, ty] = show.tiles[page] ?? [x + (i % cols) * w + gap, y + Math.floor(i / cols) * h + gap];
      const tw = w - gap * 2;
      const th = h - gap * 2;
      c.save();
      box(c, tx, ty, tw, th, 14);
      ink(c, '#fff', 6);
      box(c, tx, ty, tw, th, 14);
      c.clip();
      c.translate(tx, ty);
      picture(page, tw, th - 44);
      c.fillStyle = INK;
      c.fillRect(0, th - 44, tw, 44);
      write(PAGES[page] as string, tw / 2, th - 21, PAPER, small(25), 'center', tw - 14);
      c.restore();
      box(c, tx, ty, tw, th, 14);
      c.strokeStyle = INK;
      c.lineWidth = 6;
      c.stroke();
    });
    if (s.wrongFor > 0) {
      c.save();
      c.translate(130, 306);
      box(c, 0, 0, 540, 380, 18);
      ink(c, '#fff', 8);
      box(c, 0, 0, 540, 380, 18);
      c.clip();
      picture(s.wrong, 540, 316);
      c.fillStyle = INK;
      c.fillRect(0, 316, 540, 64);
      write(PAGES[s.wrong] as string, 270, 350, PAPER, small(38), 'center', 500);
      c.restore();
    }
  }

  /** What each page looks like from far away. */
  function picture(page: number, w: number, h: number): void {
    const m = Math.min(w, h * 1.15);
    c.save();
    c.beginPath();
    c.rect(0, 0, w, h);
    c.fillStyle = ['#cc3b4f', '#ffcf40', '#7cf29a', '#ffffff', '#b98ff0', '#a5e06f'][page] as string;
    c.fill();
    c.clip();
    c.translate(w / 2, h / 2);
    c.scale(m / 180, m / 180);
    if (page === 0) {
      // A book and a bell: the class.
      shape(c, [[-64, -36], [0, -22], [64, -36], [64, 40], [0, 54], [-64, 40]]);
      ink(c, PAPER, 7);
      c.beginPath();
      c.moveTo(0, -22);
      c.lineTo(0, 54);
      c.moveTo(-46, -10);
      c.lineTo(-18, -4);
      c.moveTo(-46, 10);
      c.lineTo(-18, 16);
      c.moveTo(18, -4);
      c.lineTo(46, -10);
      c.moveTo(18, 16);
      c.lineTo(46, 10);
      c.stroke();
    } else if (page === 1) {
      // A cat, upside down, on its way to the floor.
      c.rotate(2.6);
      shape(c, [[-46, -16], [-50, -62], [-20, -42], [20, -42], [50, -62], [46, -16]]);
      ink(c, '#4b4f63', 7);
      disc(c, 0, 0, 50, 42);
      ink(c, '#4b4f63', 7);
      for (const x of [-18, 18]) {
        disc(c, x, -4, 12, 14);
        ink(c, PAPER, 4);
        disc(c, x, -4, 4, 8);
        c.fillStyle = INK;
        c.fill();
      }
      disc(c, 0, 20, 7, 9);
      ink(c, '#ff8fb1', 4);
    } else if (page === 2) {
      c.beginPath();
      c.moveTo(-74, -46);
      c.lineTo(-50, -46);
      c.lineTo(-32, 22);
      c.lineTo(46, 22);
      c.strokeStyle = INK;
      c.lineWidth = 10;
      c.stroke();
      shape(c, [[-46, -30], [64, -30], [50, 10], [-36, 10]]);
      ink(c, PAPER, 7);
      for (const x of [-20, 36]) {
        disc(c, x, 44, 11);
        ink(c, GOLD, 6);
      }
    } else if (page === 3) {
      box(c, -76, -22, 152, 42, 21);
      ink(c, '#fff', 7);
      disc(c, 48, -4, 9);
      c.stroke();
      c.beginPath();
      c.moveTo(55, 4);
      c.lineTo(64, 13);
      c.stroke();
      ['#2743ff', NO, GOLD, YES].forEach((color, i) => {
        disc(c, -33 + i * 22, -48, 9);
        c.fillStyle = color;
        c.fill();
      });
    } else if (page === 4) {
      for (let i = 0; i < 24; i += 1) {
        c.fillStyle = (i + Math.floor(i / 6)) % 2 === 0 ? '#efe0c2' : '#8b5a3c';
        c.fillRect(-90 + (i % 6) * 30, -60 + Math.floor(i / 6) * 30, 30, 30);
      }
      box(c, -28, 30, 56, 18, 5);
      ink(c, PAPER, 6);
      shape(c, [[-18, 30], [-10, -10], [10, -10], [18, 30]]);
      ink(c, PAPER, 6);
      disc(c, 0, -24, 18);
      ink(c, PAPER, 6);
    } else {
      c.strokeStyle = '#fff';
      c.lineWidth = 15;
      c.beginPath();
      c.moveTo(-90, 30);
      c.lineTo(90, -20);
      c.moveTo(-30, -80);
      c.lineTo(10, 90);
      c.stroke();
      c.beginPath();
      c.moveTo(0, 30);
      c.bezierCurveTo(-46, -14, -32, -58, 0, -58);
      c.bezierCurveTo(32, -58, 46, -14, 0, 30);
      ink(c, NO, 7);
      disc(c, 0, -24, 11);
      ink(c, PAPER, 5);
    }
    c.restore();
  }

  function classPage(s: dl.State, drop: boolean): void {
    c.fillStyle = '#fff';
    c.fillRect(100, 286, 600, 424);
    c.fillStyle = '#cc3b4f';
    c.fillRect(100, 286, 600, 42);
    write('HISTORY 101', 122, 308, '#fff', small(27), 'left');
    write('Due 11:59', 678, 308, '#fff', small(27), 'right');
    if (!drop) return;
    const x = show.boxX;
    const over = Math.abs(show.fx - x) < dl.BOX.halfW && Math.abs(show.fy - dl.BOX.y) < dl.BOX.halfH;
    box(c, x - dl.BOX.halfW, dl.BOX.y - dl.BOX.halfH, dl.BOX.halfW * 2, dl.BOX.halfH * 2, 18);
    c.fillStyle = over ? '#c9f7db' : '#e3e8ff';
    c.fill();
    c.setLineDash([20, 14]);
    c.strokeStyle = over ? '#0b8f4d' : '#2743ff';
    c.lineWidth = 8;
    c.stroke();
    c.setLineDash([]);
    c.beginPath();
    c.moveTo(x, dl.BOX.y - 44);
    c.lineTo(x, dl.BOX.y + 26);
    c.moveTo(x - 28, dl.BOX.y);
    c.lineTo(x, dl.BOX.y + 28);
    c.lineTo(x + 28, dl.BOX.y);
    c.moveTo(x - 44, dl.BOX.y + 52);
    c.lineTo(x + 44, dl.BOX.y + 52);
    c.stroke();
    file(s);
  }

  function file(s: dl.State): void {
    const held = s.hands.some((h) => h.grip === 'file');
    c.save();
    c.translate(show.fx, show.fy);
    c.rotate(near(s.file.vx * 0.02, -0.3, 0.3) + (held ? -0.06 : 0));
    c.fillStyle = '#0b0d1c55';
    box(c, -42, -48, 96, 116, 8);
    c.fill();
    shape(c, [[-48, -58], [22, -58], [48, -32], [48, 58], [-48, 58]]);
    ink(c, GOLD, 7);
    shape(c, [[22, -58], [22, -32], [48, -32]]);
    ink(c, '#fff3b8', 6);
    write('ESSAY', 0, 4, INK, big(24), 'center', 84);
    write('final FINAL', 0, 34, INK, small(17), 'center', 84);
    c.restore();
  }

  function submit(now: number): void {
    c.fillStyle = '#fff';
    c.fillRect(100, 286, 600, 424);
    c.fillStyle = '#cc3b4f';
    c.fillRect(100, 286, 600, 42);
    write('HISTORY 101', 122, 308, '#fff', small(27), 'left');
    write('Due 11:59', 678, 308, '#fff', small(27), 'right');
    write('essay final FINAL', 400, 380, INK, small(32));
    const grow = reduced ? 0 : Math.sin(now / 160) * 4;
    const { x, y, halfW, halfH } = dl.BUTTON;
    box(c, x - halfW, y - halfH + 12, halfW * 2, halfH * 2, 26);
    c.fillStyle = INK;
    c.fill();
    box(c, x - halfW - grow, y - halfH - grow, (halfW + grow) * 2, (halfH + grow) * 2, 26);
    ink(c, YES, 8);
    write('SUBMIT', x, y + 3, INK, big(54), 'center', halfW * 2 - 44);
  }

  function sent(s: dl.State): void {
    c.fillStyle = YES;
    c.fillRect(100, 286, 600, 424);
    disc(c, 400, 420, 82);
    ink(c, '#fff', 8);
    c.beginPath();
    c.moveTo(360, 420);
    c.lineTo(390, 452);
    c.lineTo(442, 386);
    c.strokeStyle = INK;
    c.lineWidth = 20;
    c.stroke();
    write('Submitted', 400, 560, INK, big(64));
    write(dl.clockText(s), 400, 630, INK, small(46));
  }

  function closed(): void {
    c.fillStyle = '#3a3f5c';
    c.fillRect(100, 286, 600, 424);
    box(c, 318, 400, 164, 130, 22);
    ink(c, GOLD, 9);
    c.beginPath();
    c.arc(400, 400, 50, Math.PI, 0);
    c.strokeStyle = INK;
    c.lineWidth = 34;
    c.stroke();
    c.strokeStyle = '#d5daee';
    c.lineWidth = 16;
    c.stroke();
    box(c, 318, 400, 164, 130, 22);
    ink(c, GOLD, 9);
    disc(c, 400, 458, 15);
    c.fillStyle = INK;
    c.fill();
    write('Closed', 400, 606, PAPER, big(64));
  }

  function mail(s: dl.State): void {
    c.fillStyle = '#dfe5ff';
    c.fillRect(100, 286, 600, 424);
    c.save();
    c.beginPath();
    c.rect(100, 286, 600, 424);
    c.clip();
    c.fillStyle = '#c4cdf7';
    for (const y of [330, 440, 550, 660]) c.fillRect(100, y + 50, 600, 6);
    for (const f of s.words) {
      const say = (dl.WORDS[f.w] as dl.Word).text;
      const half = dl.wordHalf(f.w);
      box(c, f.x - half + 5, f.y - dl.WORD_HIGH + 12, half * 2, dl.WORD_HIGH * 2 - 12, 20);
      c.fillStyle = INK;
      c.fill();
      box(c, f.x - half, f.y - dl.WORD_HIGH + 4, half * 2, dl.WORD_HIGH * 2 - 12, 20);
      ink(c, '#fff', 6);
      write(say, f.x, f.y, INK, small(44), 'center', half * 2 - 22);
    }
    c.restore();
  }

  function reply(s: dl.State): void {
    c.fillStyle = s.extended ? YES : '#3a3f5c';
    c.fillRect(100, 286, 600, 424);
    // The professor, up as late as anyone.
    c.save();
    c.translate(232, 500);
    disc(c, 0, 0, 92);
    ink(c, '#8fa8ff', 8);
    c.save();
    disc(c, 0, 0, 88);
    c.clip();
    box(c, -76, 62, 152, 80, 40);
    ink(c, '#6b4a2f', 7);
    box(c, -42, -48, 84, 112, 38);
    ink(c, '#f0c39a', 7);
    shape(c, [[-48, -18], [-56, -50], [-34, -64], [0, -58], [34, -64], [56, -50], [48, -18], [36, -40], [-36, -40]]);
    ink(c, '#d8d8e2', 6);
    for (const x of [-20, 20]) {
      disc(c, x, 0, 17);
      ink(c, '#fff', 6);
      c.fillStyle = INK;
      disc(c, x, s.extended ? 0 : 3, 5);
      c.fill();
    }
    c.beginPath();
    if (s.extended) c.arc(0, 30, 13, 0.2, Math.PI - 0.2);
    else {
      c.moveTo(-14, 40);
      c.lineTo(14, 40);
    }
    c.strokeStyle = INK;
    c.lineWidth = 6;
    c.stroke();
    c.restore();
    c.restore();
    const bad = s.caught.map((w) => dl.WORDS[w] as dl.Word).find((w) => w.worth < 0)?.text;
    write(s.extended ? 'Fine.' : 'No.', 350, 458, s.extended ? INK : PAPER, big(78), 'left');
    write(s.extended ? '20 more seconds' : s.caught.length === 0 ? 'It was blank.' : bad ? `“${bad}”?` : 'Try full words.', 350, 536, s.extended ? INK : PAPER, small(40), 'left', 330);
  }

  function lid(s: dl.State, now: number): void {
    const open = show.lid;
    const edge = dl.lidY(open);
    if (edge > HINGE) {
      // Coming down towards us: the back of it, which has a sticker.
      const tall = edge - HINGE;
      c.fillStyle = '#0b0d1c55';
      box(c, 58, HINGE + 14, 700, tall + 30, 24);
      c.fill();
      box(c, 50, HINGE - 6, 700, tall + 24, 24);
      ink(c, '#aab2d2', 8);
      box(c, 50, HINGE - 6, 700, Math.max(8, tall), 22);
      ink(c, '#e4e8f8', 7);
      c.save();
      c.translate(400, HINGE + tall * 0.46);
      c.scale(1, near(tall / 348, 0.05, 1));
      shape(c, Array.from({ length: 10 }, (_, i) => [Math.sin((i / 10) * TAU) * (i % 2 === 0 ? 92 : 42), -Math.cos((i / 10) * TAU) * (i % 2 === 0 ? 92 : 42)] as const));
      ink(c, GOLD, 8);
      c.save();
      c.translate(-206, 74);
      c.rotate(-0.2);
      box(c, -72, -34, 144, 68, 14);
      ink(c, '#ff8fb1', 7);
      write('NAPS', 0, 3, INK, big(38), 'center', 112);
      c.restore();
      disc(c, 210, -72, 48);
      ink(c, '#7cf29a', 7);
      for (const x of [-16, 16]) {
        disc(c, 210 + x, -82, 6, 9);
        c.fillStyle = INK;
        c.fill();
      }
      c.beginPath();
      c.arc(210, -70, 22, 0.2, Math.PI - 0.2);
      c.strokeStyle = INK;
      c.lineWidth = 6;
      c.stroke();
      c.restore();
      return;
    }
    const tall = HINGE - edge;
    const part = tall / (HINGE - dl.lidY(100));
    // Its light on the keys and the desk.
    c.save();
    c.globalCompositeOperation = 'screen';
    const glow = c.createRadialGradient(400, 720, 40, 400, 760, 640);
    glow.addColorStop(0, '#5f7bff66');
    glow.addColorStop(1, '#5f7bff00');
    c.globalAlpha = part;
    c.fillStyle = glow;
    c.fillRect(-400, DESK + 4, 1600, 780);
    c.restore();
    c.save();
    c.translate(0, HINGE);
    c.scale(1, Math.max(0.02, part));
    c.translate(0, -HINGE);
    box(c, 72, 226, 656, 490, 26);
    ink(c, '#2a2f4a', 8);
    c.save();
    box(c, 100, 250, 600, 460, 8);
    c.clip();
    screen(s, now);
    c.restore();
    box(c, 100, 250, 600, 460, 8);
    c.strokeStyle = INK;
    c.lineWidth = 6;
    c.stroke();
    c.restore();
  }

  /** Where to put each hand to open it, until it is open. */
  function marks(s: dl.State, now: number): void {
    if (s.phase !== 'play' || s.step !== 'lid') return;
    const beat = reduced ? 0.5 : (Math.sin(now / 260) + 1) / 2;
    const ring = (x: number, y: number): void => {
      disc(c, x, y, 50 + beat * 12);
      c.strokeStyle = INK;
      c.lineWidth = 18;
      c.stroke();
      c.strokeStyle = GOLD;
      c.lineWidth = 9;
      c.stroke();
    };
    const held = s.hands.find((h) => h.grip === 'corner');
    if (!held) ring(...(dl.CORNERS[0] as readonly [number, number]));
    else if (!s.hands.some((h) => h.grip === 'lid')) {
      const y = dl.lidY(show.lid);
      ring(470, y - 4);
      c.beginPath();
      c.moveTo(470, y - 80 - beat * 12);
      c.lineTo(470, y - 170 - beat * 12);
      c.moveTo(436, y - 138 - beat * 12);
      c.lineTo(470, y - 174 - beat * 12);
      c.lineTo(504, y - 138 - beat * 12);
      c.strokeStyle = INK;
      c.lineWidth = 26;
      c.stroke();
      c.strokeStyle = GOLD;
      c.lineWidth = 13;
      c.stroke();
    }
  }

  // ---- Tonight's trouble (docs/DEADLINE.md §3) --------------------------------------------------------

  /** A cat lying on two keys by two, seen from above, who will move when it likes. */
  function cat(now: number): void {
    const fur = '#4b4f63';
    const light = '#6a6f88';
    const breath = reduced ? 0 : Math.sin(now / 620) * 3;
    c.save();
    c.translate(show.cx, show.cy);
    c.fillStyle = '#0b0d1c55';
    disc(c, 8, 20, 124, 96);
    c.fill();
    // Its tail hangs over the keys beside it, and is never quite still.
    const flick = reduced ? 0 : Math.sin(now / 300) * 16;
    const tail = (color: string, w: number): void => {
      c.beginPath();
      c.moveTo(84, 44);
      c.bezierCurveTo(140, 70, 150, 6 + flick, 122, -46 + flick);
      c.strokeStyle = color;
      c.lineWidth = w;
      c.stroke();
    };
    tail(INK, 40);
    tail(fur, 25);
    disc(c, 14, 14, 108 + breath, 82 + breath);
    ink(c, fur, 8);
    c.strokeStyle = light;
    c.lineWidth = 11;
    c.beginPath();
    for (const x of [26, 56, 84]) {
      c.moveTo(x, -50 + Math.abs(x - 40) * 0.4);
      c.quadraticCurveTo(x + 14, -18, x + 2, 12);
    }
    c.stroke();
    for (const [x, y] of [[-62, 76], [-8, 88]] as const) {
      disc(c, x, y, 25, 19);
      ink(c, PAPER, 7);
    }
    c.translate(-46, 2);
    shape(c, [[-58, -14], [-62, -76], [-20, -50], [20, -50], [62, -76], [58, -14]]);
    ink(c, fur, 8);
    disc(c, 0, 0, 62, 51);
    ink(c, fur, 8);
    for (const x of [-24, 24]) {
      // Half shut: it is comfortable.
      disc(c, x, -4, 14, 12);
      ink(c, GOLD, 5);
      disc(c, x, -2, 4, 9);
      c.fillStyle = INK;
      c.fill();
      c.fillStyle = fur;
      c.fillRect(x - 17, -21, 34, 13);
      c.beginPath();
      c.moveTo(x - 15, -8);
      c.lineTo(x + 15, -8);
      c.strokeStyle = INK;
      c.lineWidth = 5;
      c.stroke();
    }
    disc(c, 0, 16, 8, 6);
    ink(c, '#ff8fb1', 4);
    c.beginPath();
    c.moveTo(-15, 27);
    c.quadraticCurveTo(-7, 34, 0, 24);
    c.quadraticCurveTo(7, 34, 15, 27);
    c.stroke();
    c.restore();
  }

  /** The fan behind the laptop, turning, faster when it is this way. */
  function fan(s: dl.State, now: number): void {
    const blows = dl.wind(s);
    const x = 214;
    const y = 150;
    box(c, x - 16, y + 60, 32, 560, 10);
    ink(c, '#4b57b8', 7);
    disc(c, x, y, 84);
    ink(c, '#dfe5ff', 9);
    c.save();
    c.translate(x, y);
    c.rotate(reduced ? 0.4 : now / (blows === 0 ? 420 : 70));
    for (let i = 0; i < 3; i += 1) {
      c.rotate(TAU / 3);
      disc(c, 0, -36, 20, 30);
      ink(c, '#1fb7a6', 6);
    }
    c.restore();
    disc(c, x, y, 15);
    ink(c, GOLD, 6);
  }
  /** What it blows across the desk. */
  function gust(s: dl.State, now: number): void {
    const blows = dl.wind(s);
    if (blows === 0) return;
    c.save();
    for (let i = 0; i < 7; i += 1) {
      const t = reduced ? 0.4 + (i % 3) * 0.1 : (now / 900 + i * 0.37) % 1;
      const wx = blows > 0 ? t * 900 - 80 : 880 - t * 900;
      const wy = 340 + i * 118;
      c.globalAlpha = Math.sin(t * Math.PI) * 0.75;
      c.beginPath();
      c.moveTo(wx, wy);
      c.bezierCurveTo(wx + 40, wy - 22, wx + 80, wy + 22, wx + 130, wy);
      // Seen on white paper and on a dark wall alike.
      c.strokeStyle = INK;
      c.lineWidth = 15;
      c.stroke();
      c.strokeStyle = '#7cd9f2';
      c.lineWidth = 7;
      c.stroke();
    }
    c.restore();
  }

  /** The phone on the desk, face up. Somebody's mom. */
  function phone(s: dl.State, now: number): void {
    const { x, y } = dl.PHONE;
    const rings = s.ring > 0;
    c.save();
    c.translate(x, y);
    c.rotate(0.14 + (rings && !reduced ? Math.sin(now / 28) * 0.05 : 0));
    c.fillStyle = '#0b0d1c66';
    box(c, -50, -82, 116, 182, 20);
    c.fill();
    box(c, -58, -92, 116, 184, 20);
    ink(c, '#2a2f4a', 8);
    box(c, -46, -78, 92, 156, 10);
    c.fillStyle = rings ? '#7cf29a' : '#151a33';
    c.fill();
    if (rings) {
      disc(c, 0, -34, 28);
      ink(c, '#ff8fb1', 6);
      write('MOM', 0, 20, INK, big(32), 'center', 84);
      disc(c, 0, 54, 15);
      ink(c, NO, 5);
    }
    c.restore();
    if (!rings || s.phase !== 'play') return;
    const beat = reduced ? 0.5 : (Math.sin(now / 160) + 1) / 2;
    disc(c, x, y, 118 + beat * 12);
    c.strokeStyle = INK;
    c.lineWidth = 18;
    c.stroke();
    c.strokeStyle = GOLD;
    c.lineWidth = 9;
    c.stroke();
  }

  /** The power is out. Each hand holds a little light, so what is under it can still be seen. */
  function dark(s: dl.State): void {
    const deep = dl.darkness(s);
    if (deep === 0) return;
    const w = Math.ceil(canvas.width / 4);
    const h = Math.ceil(canvas.height / 4);
    night ??= document.createElement('canvas');
    if (night.width !== w || night.height !== h) {
      night.width = w;
      night.height = h;
    }
    const g = night.getContext('2d') as Ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#050611';
    g.fillRect(0, 0, w, h);
    g.setTransform((dpr * k) / 4, 0, 0, (dpr * k) / 4, (dpr * ox) / 4, (dpr * oy) / 4);
    g.globalCompositeOperation = 'destination-out';
    for (const i of [0, 1] as const) {
      const x = show.x[i] as number;
      const y = show.y[i] as number;
      const light = g.createRadialGradient(x, y, 70, x, y, 210);
      light.addColorStop(0, '#000000ff');
      light.addColorStop(1, '#00000000');
      g.fillStyle = light;
      g.fillRect(x - 210, y - 210, 420, 420);
    }
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = deep * 0.93;
    c.drawImage(night, 0, 0, canvas.width, canvas.height);
    c.restore();
  }

  // ---- The student ----------------------------------------------------------------------------------

  function arm(s: dl.State, i: 0 | 1, now: number): void {
    const side = i === 0 ? -1 : 1;
    const h = s.hands[i];
    const hx = show.x[i] as number;
    const hy = show.y[i] as number;
    const lean = show.sway * 0.4;
    const sx = 400 + side * 236 + lean;
    const sy = 1560 - show.drop * 1.1;
    const dx = hx - sx;
    const dy = hy - sy;
    const far = Math.hypot(dx, dy) || 1;
    // Slack goes out at the elbow; a long reach pulls it straight.
    const slack = near(620 - far, 30, 420) * 0.62 + (reduced ? 0 : Math.sin(now / 340 + i * 2) * 12);
    const ex = (sx + hx) / 2 + side * slack;
    const ey = (sy + hy) / 2 + slack * 0.25;
    const ax = hx - ex;
    const ay = hy - ey;
    const al = Math.hypot(ax, ay) || 1;
    // The cuff stops short of the hand.
    const wx = hx - (ax / al) * 74;
    const wy = hy - (ay / al) * 74;
    const along = (w: number, color: string, mx = 0, my = 0): void => {
      c.beginPath();
      c.moveTo(sx + mx, sy + my);
      c.quadraticCurveTo(ex + mx, ey + my, wx + mx, wy + my);
      c.strokeStyle = color;
      c.lineWidth = w;
      c.stroke();
    };
    c.lineCap = 'round';
    const turn = Math.atan2(ay, ax) + Math.PI / 2;
    const flat = h.lie > 0 || h.grip !== 'none';
    // The shadow it throws says how high it hangs.
    const high = flat ? 8 : 26;
    c.save();
    c.globalAlpha = 0.28;
    c.translate(high, high * 1.2);
    along(84, INK);
    c.translate(hx, hy);
    c.rotate(turn);
    disc(c, 0, -14, 46, 54);
    c.fillStyle = INK;
    c.fill();
    c.restore();
    along(104, INK);
    along(88, HOODIE_DARK);
    along(62, HOODIE, -7, -8);
    c.save();
    c.translate(hx, hy);
    c.rotate(turn);
    hand(side, flat, h.grip === 'lid' || h.grip === 'file' || h.grip === 'corner');
    c.restore();
    // The cuff, over the wrist.
    c.save();
    c.translate(wx, wy);
    c.rotate(turn);
    box(c, -50, -12, 100, 40, 15);
    ink(c, HOODIE_DARK, 7);
    c.restore();
  }

  /** A hand from above, its wrist at the back and its fingers pointing away. */
  function hand(side: number, flat: boolean, holding: boolean): void {
    box(c, -24, 8, 48, 74, 16);
    ink(c, SKIN, 7);
    const reach = holding ? 30 : flat ? 62 : 52;
    c.save();
    c.translate(side * -34, 8);
    c.rotate(side * -0.85);
    box(c, -12, -46, 24, 60, 12);
    ink(c, SKIN, 7);
    c.restore();
    [-27, -9, 9, 27].forEach((x, n) => {
      c.save();
      c.translate(x, -20);
      c.rotate((x / 27) * (flat ? 0.3 : 0.14));
      const long = reach + (n === 1 || n === 2 ? 10 : 0);
      box(c, -11, -long, 22, long + 12, 11);
      ink(c, SKIN, 6);
      c.restore();
    });
    box(c, -40, -34, 80, 66, 26);
    ink(c, SKIN, 7);
    // Under the ink of the knuckles the palm and the fingers are one.
    c.fillStyle = SKIN;
    box(c, -35, -36, 70, 40, 14);
    c.fill();
    c.strokeStyle = SKIN_DARK;
    c.lineWidth = 5;
    c.beginPath();
    for (const x of [-25, -8, 9, 26]) {
      c.moveTo(x - 5, -20);
      c.lineTo(x + 4, -20);
    }
    c.stroke();
  }

  function head(s: dl.State, now: number): void {
    const x = 400 + show.sway;
    const y = 1330 - show.drop * 3.2;
    const shoulders = 1500 - show.drop * 1.1;
    const cx = 400 + show.sway * 0.4;
    // The back, and the hood lying on it.
    c.beginPath();
    c.moveTo(cx - 330, 2400);
    c.lineTo(cx - 322, shoulders + 130);
    c.quadraticCurveTo(cx - 300, shoulders - 6, cx - 130, shoulders - 34);
    c.quadraticCurveTo(cx, shoulders - 60, cx + 130, shoulders - 34);
    c.quadraticCurveTo(cx + 300, shoulders - 6, cx + 322, shoulders + 130);
    c.lineTo(cx + 330, 2400);
    c.closePath();
    ink(c, HOODIE, 9);
    // Neck.
    c.lineCap = 'butt';
    c.beginPath();
    c.moveTo(cx, shoulders + 30);
    c.lineTo(x, y + 40);
    c.strokeStyle = INK;
    c.lineWidth = 132;
    c.stroke();
    c.strokeStyle = SKIN_DARK;
    c.lineWidth = 116;
    c.stroke();
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(cx - 176, shoulders - 12);
    c.quadraticCurveTo(cx, shoulders - 76, cx + 176, shoulders - 12);
    c.quadraticCurveTo(cx + 150, shoulders + 190, cx, shoulders + 210);
    c.quadraticCurveTo(cx - 150, shoulders + 190, cx - 176, shoulders - 12);
    c.closePath();
    ink(c, HOODIE_DARK, 8);

    c.save();
    c.translate(x, y);
    const flop = show.asleep;
    c.rotate(show.sway * 0.0022 + flop * 0.34);
    c.scale(1 + flop * 0.08, 1 - flop * 0.08);
    for (const side of [-1, 1]) {
      disc(c, side * 142, 18, 24, 34);
      ink(c, SKIN, 8);
      disc(c, side * 144, 18, 10, 17);
      c.fillStyle = SKIN_DARK;
      c.fill();
    }
    // Hair that has been slept on already.
    const spikes: (readonly [number, number])[] = [];
    for (let i = 0; i < 26; i += 1) {
      const a = (i / 26) * TAU - Math.PI / 2;
      const up = Math.cos(a + Math.PI / 2);
      const wob = reduced ? 0 : Math.sin(now / 420 + i * 1.7) * 3;
      const r = i % 2 === 0 ? 146 : 170 + up * 16 + ((i * 7) % 5) * 5 + wob;
      spikes.push([Math.cos(a) * r, Math.sin(a) * r * 1.02]);
    }
    shape(c, spikes);
    ink(c, HAIR, 9);
    c.strokeStyle = HAIR_LIGHT;
    c.lineWidth = 11;
    c.beginPath();
    for (const [ax, ay, bx, by, px, py] of [[-96, -40, -40, -104, -80, -84], [-60, 6, 10, -66, -42, -52], [30, -96, 92, -42, 72, -80], [-104, 40, -74, 92, -104, 72], [70, 20, 96, 64, 98, 40]] as const) {
      c.moveTo(ax, ay);
      c.quadraticCurveTo(px, py, bx, by);
    }
    c.stroke();
    // A pencil nobody is going to find tonight.
    c.save();
    c.translate(64, 46);
    c.rotate(-0.7);
    box(c, -96, -12, 168, 24, 5);
    ink(c, GOLD, 7);
    box(c, -116, -12, 26, 24, 7);
    ink(c, '#ff8fb1', 6);
    shape(c, [[72, -12], [104, 0], [72, 12]]);
    ink(c, '#f3d7a8', 6);
    c.restore();
    shape(c, [[10, 40], [58, 14], [44, 50], [92, 44], [60, 78], [20, 74]]);
    c.fillStyle = HAIR;
    c.fill();
    c.restore();

    // Something to press, when it has to be.
    if (s.phase !== 'sent' && s.phase !== 'missed' && s.phase !== 'over' && (s.asleep || s.drop > 55)) {
      const beat = reduced ? 0.5 : (Math.sin(now / (s.asleep ? 110 : 190)) + 1) / 2;
      disc(c, x, y, 178 + beat * 16);
      c.strokeStyle = INK;
      c.lineWidth = 20;
      c.stroke();
      c.strokeStyle = s.asleep ? NO : GOLD;
      c.lineWidth = 10;
      c.stroke();
    }
  }

  // ---- What just happened ---------------------------------------------------------------------------

  function listen(s: dl.State, now: number): void {
    if (of !== s) {
      of = s;
      heard = s.at;
      pops = [];
    }
    for (const f of s.fx) {
      if (f.at < heard) continue;
      pops.push({ t: f.t, x: f.x, y: f.y, text: f.text, since: now, lean: ((f.x * 7 + f.y * 13) % 100) / 100 - 0.5 });
      if (f.t === 'face') show.jolt = 1;
      opts.onEvent?.(f);
    }
    heard = s.at + 1;
    pops = pops.filter((p) => now - p.since < 900).slice(-24);
  }

  function burst(now: number): void {
    for (const p of pops) {
      const t = (now - p.since) / 900;
      const fade = near((1 - t) * 2, 0, 1);
      const rise = reduced ? 40 : 30 + t * 110;
      c.save();
      c.globalAlpha = fade;
      if (p.t === 'slap') {
        const r = 50 + Math.min(1, t * 3) * 44;
        c.globalAlpha = near(1 - t * 3, 0, 1);
        c.strokeStyle = PAPER;
        c.lineWidth = 9;
        c.beginPath();
        for (let i = 0; i < 9; i += 1) {
          const a = (i / 9) * TAU + p.lean;
          c.moveTo(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
          c.lineTo(p.x + Math.cos(a) * (r + 24), p.y + Math.sin(a) * (r + 24));
        }
        c.stroke();
      } else if (p.t === 'key') shout(p.text, p.x + p.lean * 40, p.y - rise - 46, PAPER, big(70));
      else if (p.t === 'between') shout('Both', p.x, p.y - rise - 46, GOLD, big(54));
      else if (p.t === 'cat') shout('Meow', p.x, p.y - rise - 60, PAPER, big(64));
      else if (p.t === 'hush') shout('Later', near(p.x, 170, 620), p.y - rise - 60, YES, big(56));
      else if (p.t === 'slip') shout('Slipped', near(p.x, 170, 630), p.y - rise - 40, GOLD, big(54));
      else if (p.t === 'catch') shout(p.text, p.x, p.y - rise, PAPER, big(56));
      else if (p.t === 'wrong') shout('Nope', near(p.x, 180, 620), p.y - rise, NO, big(70));
      else if (p.t === 'step') shout('Nice', 400, 900 - rise, YES, big(84));
      else if (p.t === 'face' && p.text) {
        [...p.text].forEach((letter, i) => {
          const a = -Math.PI / 2 + (i - (p.text.length - 1) / 2) * 0.42;
          const r = 150 + (reduced ? 60 : t * 260);
          shout(letter, p.x + Math.cos(a) * r, p.y + Math.sin(a) * r + (reduced ? 0 : t * t * 160), PAPER, big(64));
        });
      }
      c.restore();
    }
  }

  function snore(now: number, x: number, y: number): void {
    for (let i = 0; i < 3; i += 1) {
      const t = reduced ? 0.3 + i * 0.25 : (now / 1800 + i / 3) % 1;
      c.save();
      c.globalAlpha = near(Math.sin(t * Math.PI) * 1.6, 0, 1);
      shout('Z', x + 120 + t * 170, y - 90 - t * 250, PAPER, big(40 + t * 44), 10);
      c.restore();
    }
  }

  return {
    frame({ now, state: s, mode }) {
      fit(mode);
      if (wide === 0 || high === 0) return;
      const fresh = of !== s;
      listen(s, now);
      const passed = near((now - last) / 1000, 0, 0.1);
      last = now;
      const ease = fresh ? 1 : 1 - Math.exp(-passed * 30);
      const slow = fresh ? 1 : 1 - Math.exp(-passed * 12);
      const over = s.phase === 'sent' || (s.phase === 'over' && s.left !== null);
      for (const i of [0, 1] as const) {
        // When it is settled the hands come back to the desk, and what the screen says can be read.
        const rest = s.phase === 'sent' || s.phase === 'missed' || s.phase === 'over';
        show.x[i] = mix(show.x[i] as number, rest ? (i === 0 ? 170 : 630) : s.hands[i].x, rest ? slow * 0.5 : ease);
        show.y[i] = mix(show.y[i] as number, rest ? 1330 : s.hands[i].y, rest ? slow * 0.5 : ease);
      }
      // It is in: the head goes down for the night.
      show.drop = mix(show.drop, over ? 96 : s.drop, over ? slow * 0.4 : ease);
      show.sway = mix(show.sway, s.sway, ease);
      show.asleep = mix(show.asleep, s.asleep || over ? 1 : 0, slow);
      // Whatever happens after midnight happens on the screen.
      const lidTo = s.phase === 'play' ? s.lid : 100;
      show.lid = mix(show.lid, lidTo, lidTo === 100 ? slow : ease);
      show.boxX = mix(show.boxX, s.boxX, ease);
      show.fx = mix(show.fx, s.file.x, ease);
      show.fy = mix(show.fy, s.file.y, ease);
      // The cat and the tabs walk to where the rules already have them.
      const ease2 = reduced ? 1 : slow;
      const on = [dl.KEYS.x + ((s.cat % dl.KEYS.cols) + 1) * dl.KEYS.w, dl.KEYS.y + (Math.floor(s.cat / dl.KEYS.cols) + 1) * dl.KEYS.h] as const;
      show.cx = mix(show.cx, on[0], ease2);
      show.cy = mix(show.cy, on[1], ease2);
      const tile = dl.TILES;
      s.tabs.forEach((page, i) => {
        const to = [tile.x + (i % tile.cols) * tile.w + tile.gap, tile.y + Math.floor(i / tile.cols) * tile.h + tile.gap] as const;
        const was = show.tiles[page] ?? to;
        show.tiles[page] = [mix(was[0], to[0], ease2), mix(was[1], to[1], ease2)];
      });
      show.jolt = reduced ? 0 : Math.max(0, show.jolt - passed * 3.2);

      background();
      c.setTransform(1, 0, 0, 1, 0, 0);
      if (room) c.drawImage(room, 0, 0);
      const shakeX = show.jolt > 0 ? Math.sin(now / 16) * 16 * show.jolt : 0;
      const shakeY = show.jolt > 0 ? Math.cos(now / 19) * 20 * show.jolt : 0;
      c.setTransform(dpr * k, 0, 0, dpr * k, dpr * (ox + shakeX * k), dpr * (oy + shakeY * k));
      c.lineJoin = 'round';
      c.lineCap = 'round';
      const live = s.phase === 'play';
      if (s.trouble === 'fan') fan(s, now);
      keyboard(s, now);
      if (s.trouble === 'phone') phone(s, now);
      lid(s, now);
      // It lies on the keys once they can be seen, and gets off them when they are done with.
      if (s.trouble === 'cat' && live && s.step === 'write') cat(now);
      marks(s, now);
      arm(s, 0, now);
      arm(s, 1, now);
      head(s, now);
      gust(s, now);
      dark(s);
      // Eyes closing: the room goes dark from the edges, and never red.
      const shut = near((show.drop - 30) / 70, 0, 1) * (over ? 0.5 : 1);
      if (shut > 0) {
        const lidsIn = c.createRadialGradient(400, 700, 320, 400, 700, 980);
        lidsIn.addColorStop(0, '#05061100');
        lidsIn.addColorStop(1, '#050611');
        c.globalAlpha = shut * 0.8;
        c.fillStyle = lidsIn;
        c.fillRect(-ox / k - 40, -oy / k - 40, wide / k + 80, high / k + 80);
        c.globalAlpha = 1;
      }
      burst(now);
      if (show.asleep > 0.5) snore(now, 400 + show.sway, 1330 - show.drop * 3.2);
    },
    toDesk: (px, py) => [(px - ox) / k, (py - oy) / k],
    toPage: (x, y) => [ox + x * k, oy + y * k],
    scale: () => k,
    dispose() {
      room = null;
      night = null;
      pops = [];
    },
  };
}
