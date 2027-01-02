// @quad/core — Drunk Deadline (docs/DEADLINE.md): open the laptop, write a sentence, find the class
// page, drop the file in the box and press Submit, with two arms that do not listen and a head that
// will not stay up. Pure rules, one tick at a time, played the same by the phone and the server
// (docs/RUNS.md). Every number that decides a round is in this file.
//
// The desk is 800 wide and 1420 deep, seen over the student's shoulder: the screen at the top, the
// keys under it, the head coming up from the bottom edge.
import { roll, TPS, type Dice, type Log, type RunRules, type Touch } from '../runs/index.js';

export const WIDE = 800;
export const DEEP = 1420;

/** The round: from 11:57:00 to midnight, which passes twice as fast as it does anywhere else. */
export const ROUND = 90 * TPS;
export const CLOCK_SPEED = 2;
/** What a kind professor adds. */
export const EXTRA = 20 * TPS;
/** The email: this long to catch this many words. */
export const EMAIL = 15 * TPS;
export const CATCH = 5;
/** The words have to come to this much for a yes. */
export const YES_AT = 5;
/** How long the professor's answer is read, and how long the end is watched. */
export const REPLY = 2.5 * TPS;
export const END = 1.5 * TPS;

/** Keys a sentence takes. */
export const KEYS_NEEDED = 8;
/** And how many the practice round asks for. */
export const KEYS_PRACTICE = 4;

/** What a submitted assignment is worth. */
export const PTS = { submit: 100, second: 10, clean: 150, awake: 150 } as const;

export type Step = 'lid' | 'write' | 'tabs' | 'file' | 'submit';
export const STEPS: readonly Step[] = ['lid', 'write', 'tabs', 'file', 'submit'];
/** play: the five steps. email: after midnight, once. reply: the professor's answer. sent, missed: the end, watched. */
export type Phase = 'play' | 'email' | 'reply' | 'sent' | 'missed' | 'over';

// ---- What is wrong tonight --------------------------------------------------------------------------

/**
 * One thing is wrong at the desk each night, the same for the whole campus (ADR-0062). It is read off the seed the
 * server deals (`nights` in RUNS.md §1), so a round played again needs nothing but its seed.
 */
export const TROUBLES = ['cat', 'dark', 'fan', 'tabs', 'phone'] as const;
export type Trouble = (typeof TROUBLES)[number];
/** What is wrong, in a few words that stand after "Tonight:". */
export const NIGHT_WORDS: Readonly<Record<Trouble, string>> = {
  cat: 'the cat is on the keys',
  dark: 'the power keeps going out',
  fan: 'the fan is on high',
  tabs: 'the tabs won’t sit still',
  phone: 'your mom keeps calling',
};
export const troubleOf = (seed: number): Trouble => TROUBLES[seed % TROUBLES.length] as Trouble;

/** The cat lies on two keys by two, and moves when it is touched or when it has had enough. */
export const CAT_STAYS = 5 * TPS;
/** The power goes for this much of every round of that many ticks. */
export const DARK = { every: 7 * TPS, off: 3 * TPS, fade: 12 } as const;
/** The fan turns this way and that: it blows for part of every turn. */
export const FAN = { every: 4 * TPS, on: 2 * TPS, hand: 2.4, file: 0.45 } as const;
/** Two tabs trade places this often. */
export const SWAP_EVERY = 2.5 * TPS;
/** The phone on the desk: how near a hand has to come down, how long it rings, and how long it is quiet. */
export const PHONE = { x: 690, y: 1196, r: 100, rings: 5 * TPS, quiet: 12 * TPS, first: 3 * TPS, shake: 1.6 } as const;

/** How dark the room is, 0 to 1. It fades, and never flashes. */
export function darkness(s: Pick<State, 'trouble' | 'phase' | 't'>): number {
  if (s.trouble !== 'dark' || s.phase !== 'play') return 0;
  const into = (s.t % DARK.every) - (DARK.every - DARK.off);
  return into < 0 ? 0 : Math.min(1, into / DARK.fade, (DARK.off - into) / DARK.fade);
}
/** Which way the fan blows now: -1, 0 or 1. */
export function wind(s: Pick<State, 'trouble' | 'phase' | 't'>): number {
  if (s.trouble !== 'fan' || s.phase !== 'play' || s.t % FAN.every < FAN.every - FAN.on) return 0;
  return Math.floor(s.t / FAN.every) % 2 === 0 ? 1 : -1;
}
/** Whether the cat is on this key. */
export const underCat = (s: Pick<State, 'trouble' | 'cat'>, key: number): boolean => {
  if (s.trouble !== 'cat') return false;
  const across = (key % KEYS.cols) - (s.cat % KEYS.cols);
  const down = Math.floor(key / KEYS.cols) - Math.floor(s.cat / KEYS.cols);
  return across >= 0 && across < 2 && down >= 0 && down < 2;
};

// ---- Where things are ------------------------------------------------------------------------------

/** The lid's front edge, from shut on the keys to standing open. */
const LID_SHUT = 1060;
const LID_RISE = 8.1;
export const lidY = (lid: number): number => LID_SHUT - lid * LID_RISE;
/** Past this it stays up by itself. */
export const LID_OPEN = 92;
/** As far as it comes up when nobody holds the laptop down. */
export const LID_LOOSE = 22;
/** The two corners of the laptop a hand can hold it down by. */
export const CORNERS: readonly (readonly [number, number])[] = [[90, 1085], [710, 1085]];

export const KEYS = { x: 100, y: 722, w: 120, h: 113, cols: 5, rows: 3, gap: 7 } as const;
export const LETTERS = ['Q', 'W', 'E', 'R', 'T', 'A', 'S', 'D', 'F', 'G', 'Z', 'X', 'C', 'V', 'B'] as const;
export const TILES = { x: 110, y: 296, w: 193, h: 198, cols: 3, rows: 2, gap: 8 } as const;
/** The class page is tab 0 wherever it is on the screen. */
export const TAB_COUNT = TILES.cols * TILES.rows;
export const BOX = { y: 420, halfW: 105, halfH: 88 } as const;
export const BUTTON = { x: 400, y: 500, halfW: 160, halfH: 62 } as const;
/** What the file stays inside of. */
const SCREEN = { left: 150, right: 650, top: 330, bottom: 660 } as const;
/** How near a hand has to be to take hold of something. */
const GRAB = 84;

export const HEAD_R = 150;
export const headX = (s: Pick<State, 'sway'>): number => 400 + s.sway;
export const headY = (s: Pick<State, 'drop'>): number => 1330 - s.drop * 3.2;

// ---- The words of the email ------------------------------------------------------------------------

export interface Word {
  readonly text: string;
  readonly worth: number;
}
export const WORDS: readonly Word[] = [
  { text: 'sorry', worth: 3 }, { text: 'please', worth: 2 }, { text: 'professor', worth: 2 }, { text: 'extension', worth: 2 }, { text: 'laptop', worth: 1 }, { text: 'tomorrow', worth: 1 },
  { text: 'bro', worth: -3 }, { text: 'lol', worth: -2 }, { text: 'dude', worth: -2 }, { text: 'whatever', worth: -2 }, { text: 'bestie', worth: -2 }, { text: 'vibes', worth: -1 }, { text: 'pizza', worth: -1 }, { text: 'yo', worth: -1 },
];
export const WORD_HIGH = 44;
export const wordHalf = (w: number): number => 34 + (WORDS[w] as Word).text.length * 13;
const LANES = [330, 440, 550, 660] as const;
const WORD_EVERY = 11;

// ---- The state -------------------------------------------------------------------------------------

export type Grip = 'none' | 'corner' | 'lid' | 'file';

export interface Hand {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Where the thumb wants it. */
  tx: number;
  ty: number;
  /** The thumb is down. */
  held: boolean;
  /** When the thumb last moved it. */
  movedAt: number;
  /** Ticks left to get where it was let go, before it comes down wherever it is. */
  slap: number;
  /** Ticks it lies where it came down before it goes home. */
  lie: number;
  grip: Grip;
  /** Which corner it holds. */
  corner: number;
  /** How far off it is from where it thinks it is, and where that is heading. */
  wx: number;
  wy: number;
  gx: number;
  gy: number;
}

export interface Floating {
  readonly w: number;
  x: number;
  readonly y: number;
  readonly v: number;
}

/** Something to show and hear. The last few are kept so a page can draw them; they decide nothing. */
export interface Fx {
  readonly at: number;
  readonly t: 'slap' | 'key' | 'between' | 'face' | 'wake' | 'lift' | 'grab' | 'slip' | 'fall' | 'wrong' | 'step' | 'catch' | 'midnight' | 'sent' | 'missed' | 'cat' | 'swap' | 'ring' | 'hush';
  readonly x: number;
  readonly y: number;
  readonly text: string;
}

export interface State extends Dice {
  /** What is wrong tonight. Null in the practice round. */
  trouble: Trouble | null;
  /** The practice round: nothing in it can be lost, and it is never sent. */
  practice: boolean;
  /** The key under the cat's left ear, and how long it stays there. */
  cat: number;
  catFor: number;
  /** Ticks the phone still rings, 0 while it is quiet, and how long until it rings again. */
  ring: number;
  ringIn: number;
  /** Ticks since the run began. */
  at: number;
  /** Ticks of the round played: it stands still during the email. */
  t: number;
  /** When `t` runs out. */
  limit: number;
  phase: Phase;
  /** Ticks left of an email, a reply or an end. */
  wait: number;
  step: Step;
  hands: [Hand, Hand];
  /** How far the head has sunk: 0 up, 100 on the keys. */
  drop: number;
  asleep: boolean;
  /** Taps it has had since it went down. */
  nudges: number;
  liftAt: number;
  sway: number;
  swayTo: number;
  /** Times the face met the keyboard. */
  faces: number;
  lid: number;
  /** What the sentence says so far, and how many of its letters were meant. */
  text: string;
  typed: number;
  clean: boolean;
  /** Which page each tile of the screen is. */
  tabs: number[];
  /** The wrong page that is open, and for how long. */
  wrong: number;
  wrongFor: number;
  file: { x: number; y: number; vx: number; vy: number };
  boxX: number;
  boxV: number;
  words: Floating[];
  caught: number[];
  /** The professor said yes. */
  extended: boolean;
  /** Ticks to spare when it went in. Null until it has. */
  left: number | null;
  fx: Fx[];
}

const clamp = (n: number, lo: number, hi: number): number => (n < lo ? lo : n > hi ? hi : n);
const HOME = [170, 630] as const;
const HOME_Y = 1330;

const hand = (i: 0 | 1): Hand => ({ x: HOME[i], y: HOME_Y, vx: 0, vy: 0, tx: HOME[i], ty: HOME_Y, held: false, movedAt: -9, slap: 0, lie: 0, grip: 'none', corner: 0, wx: 0, wy: 0, gx: 0, gy: 0 });

function say(s: State, t: Fx['t'], x: number, y: number, text = ''): void {
  s.fx.push({ at: s.at, t, x, y, text });
  if (s.fx.length > 40) s.fx.shift();
}

export function start(seed: number): State {
  const s: State = {
    dice: seed, trouble: troubleOf(seed), practice: false, cat: 1, catFor: CAT_STAYS, ring: 0, ringIn: PHONE.first, at: 0, t: 0, limit: ROUND, phase: 'play', wait: 0, step: 'lid', hands: [hand(0), hand(1)],
    drop: 0, asleep: false, nudges: 0, liftAt: -9, sway: 0, swayTo: 0, faces: 0,
    lid: 0, text: '', typed: 0, clean: true, tabs: [], wrong: 0, wrongFor: 0,
    file: { x: 200, y: 610, vx: 0, vy: 0 }, boxX: 480, boxV: 4, words: [], caught: [], extended: false, left: null, fx: [],
  };
  const pages = [0, 1, 2, 3, 4, 5];
  while (pages.length > 0) s.tabs.push(pages.splice(roll(s, pages.length), 1)[0] as number);
  return s;
}

/** The practice round: nothing is wrong, the clock waits at every step, and a short sentence will do. */
export function lesson(seed: number): State {
  return { ...start(seed), trouble: null, practice: true };
}
/** Keys this round's sentence takes. */
export const keysOf = (s: Pick<State, 'practice'>): number => (s.practice ? KEYS_PRACTICE : KEYS_NEEDED);

/** Seconds past 11:57:00 on the laptop's clock. */
export const clockAt = (s: Pick<State, 't'>): number => Math.floor((s.t * CLOCK_SPEED) / TPS);
/** That clock, as it reads. */
export function clockText(s: Pick<State, 't'>): string {
  const all = 57 * 60 + clockAt(s);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${all >= 3600 ? 12 : 11}:${two(Math.floor(all / 60) % 60)}:${two(all % 60)}`;
}
/** What the caught words come to. */
export const mood = (s: Pick<State, 'caught'>): number => s.caught.reduce((n, w) => n + (WORDS[w] as Word).worth, 0);

// ---- What the player does --------------------------------------------------------------------------

/** A held hand follows a thumb this often. */
export const MOVE_EVERY = 3;
const LIFT = 46;
const LIFT_EVERY = 5;
/** Taps it takes to get up again. */
export const NUDGES = 3;
/** Under this there is no head in the way to tap. */
export const HEAD_LOW = 15;
/** Ticks a hand lies where it came down. */
const LIE = 14;
const SLAP = 24;
const NEAR = 42;
const OVER = 70;
/** Faster than this a hand flies past what it was meant for. */
const WILD = 9;

const live = (s: State): boolean => s.phase === 'play' || s.phase === 'email' || s.phase === 'reply';

/** [0, hand, x, y] hold a hand there · [1, hand] let it go · [2] tap the head. */
export function isTouch(nums: readonly number[]): boolean {
  const [what, h, x, y] = nums;
  if (what === 2) return nums.length === 1;
  if (h !== 0 && h !== 1) return false;
  if (what === 1) return nums.length === 2;
  return what === 0 && nums.length === 4 && x !== undefined && y !== undefined && x >= 0 && x <= WIDE && y >= 0 && y <= DEEP;
}

export function touch(s: State, nums: readonly number[]): boolean {
  if (!live(s)) return false;
  const [what, which, x, y] = nums;
  if (what === 2) {
    if (s.drop <= HEAD_LOW || s.at - s.liftAt < LIFT_EVERY) return false;
    s.liftAt = s.at;
    say(s, 'lift', headX(s), headY(s));
    if (!s.asleep) s.drop = Math.max(0, s.drop - LIFT);
    else if ((s.nudges += 1) >= NUDGES) {
      s.asleep = false;
      s.drop = 30;
      say(s, 'wake', headX(s), headY(s));
    }
    return true;
  }
  const h = s.hands[which as 0 | 1];
  if (what === 1) {
    if (!h.held) return false;
    h.held = false;
    if (h.grip === 'none') {
      if (h.lie > 0) return true;
      h.slap = SLAP;
      // Already over it: down it comes, however it was swinging.
      const dx = h.x - h.tx;
      const dy = h.y - h.ty;
      if (!s.asleep && dx * dx + dy * dy < OVER * OVER) land(s, h);
    }
    else if (h.grip === 'corner') h.lie = REST;
    else drop(s, h);
    return true;
  }
  if (x === undefined || y === undefined) return false;
  if (h.held && (s.at - h.movedAt < MOVE_EVERY || (h.tx === x && h.ty === y))) return false;
  if (!h.held && h.grip === 'corner') {
    h.grip = 'none';
    h.lie = 0;
  }
  h.held = true;
  h.movedAt = s.at;
  // Called away before it came down: it never does. A hand that did come down takes its time to get up.
  h.slap = 0;
  h.tx = x;
  h.ty = y;
  return true;
}

/** A hand left on a corner stays this long before it slides off: long enough for one thumb to go and open the lid. */
export const REST = 6 * TPS;

function drop(s: State, h: Hand): void {
  if (h.grip === 'file') {
    s.file.vx = h.vx;
    s.file.vy = h.vy;
  }
  h.grip = 'none';
}

const grid = (g: { x: number; y: number; w: number; h: number; cols: number; rows: number; gap: number }, x: number, y: number): { i: number; inside: boolean } | null => {
  const col = Math.floor((x - g.x) / g.w);
  const row = Math.floor((y - g.y) / g.h);
  if (col < 0 || row < 0 || col >= g.cols || row >= g.rows) return null;
  const px = x - g.x - col * g.w;
  const py = y - g.y - row * g.h;
  return { i: row * g.cols + col, inside: px >= g.gap && px <= g.w - g.gap && py >= g.gap && py <= g.h - g.gap };
};
export const keyAt = (x: number, y: number): { i: number; inside: boolean } | null => grid(KEYS, x, y);
export const tileAt = (x: number, y: number): { i: number; inside: boolean } | null => grid(TILES, x, y);

function next(s: State): void {
  const i = STEPS.indexOf(s.step);
  const to = STEPS[i + 1];
  if (to === undefined) return;
  s.step = to;
  for (const h of s.hands) drop(s, h);
  say(s, 'step', 400, 500, to);
}

/** A hand comes down, flat, wherever it is. */
function land(s: State, h: Hand): void {
  h.slap = 0;
  h.lie = LIE;
  h.vx *= 0.2;
  h.vy *= 0.2;
  const { x, y } = h;
  say(s, 'slap', x, y);
  if (s.asleep) return;
  if (s.phase === 'email') {
    const hit = s.words.findIndex((f) => Math.abs(f.x - x) <= wordHalf(f.w) && Math.abs(f.y - y) <= WORD_HIGH);
    if (hit < 0) return;
    const [f] = s.words.splice(hit, 1) as [Floating];
    s.caught.push(f.w);
    say(s, 'catch', f.x, f.y, (WORDS[f.w] as Word).text);
    return;
  }
  if (s.phase !== 'play') return;
  if (s.ring > 0 && (x - PHONE.x) * (x - PHONE.x) + (y - PHONE.y) * (y - PHONE.y) < PHONE.r * PHONE.r) {
    hush(s);
    say(s, 'hush', PHONE.x, PHONE.y);
    return;
  }
  if (s.step === 'write') {
    const key = keyAt(x, y);
    if (!key) return;
    if (underCat(s, key.i)) {
      say(s, 'cat', x, y);
      shoo(s);
      return;
    }
    s.typed += 1;
    s.text += LETTERS[key.i] as string;
    if (key.inside) say(s, 'key', x, y, LETTERS[key.i] as string);
    else {
      // Between two keys is both of them.
      s.clean = false;
      s.text += LETTERS[(key.i + 1) % LETTERS.length] as string;
      say(s, 'between', x, y);
    }
    if (s.typed >= keysOf(s)) next(s);
  } else if (s.step === 'tabs') {
    const tile = s.wrongFor > 0 ? null : tileAt(x, y);
    if (!tile?.inside) return;
    const page = s.tabs[tile.i] as number;
    if (page === 0) next(s);
    else {
      s.wrong = page;
      s.wrongFor = WRONG;
      say(s, 'wrong', x, y);
    }
  } else if (s.step === 'submit' && Math.abs(x - BUTTON.x) <= BUTTON.halfW && Math.abs(y - BUTTON.y) <= BUTTON.halfH) {
    s.left = s.limit - s.t;
    s.phase = 'sent';
    s.wait = END;
    say(s, 'sent', BUTTON.x, BUTTON.y);
  }
}
/** How long a wrong page stays open. */
export const WRONG = 1.5 * TPS;

// ---- Tonight's trouble -----------------------------------------------------------------------------

/** The cat gets up and lies down somewhere else. */
function shoo(s: State): void {
  const spots = (KEYS.cols - 1) * (KEYS.rows - 1);
  const at = Math.floor(s.cat / KEYS.cols) * (KEYS.cols - 1) + (s.cat % KEYS.cols);
  const to = (at + 1 + roll(s, spots - 1)) % spots;
  s.cat = Math.floor(to / (KEYS.cols - 1)) * KEYS.cols + (to % (KEYS.cols - 1));
  s.catFor = CAT_STAYS;
}
function hush(s: State): void {
  s.ring = 0;
  s.ringIn = PHONE.quiet + roll(s, 2 * TPS);
}

function trouble(s: State): void {
  if (s.trouble === 'cat' && s.step === 'write') {
    if ((s.catFor -= 1) <= 0) shoo(s);
  } else if (s.trouble === 'tabs' && s.step === 'tabs' && s.wrongFor === 0 && s.t % SWAP_EVERY === 0) {
    const a = roll(s, TAB_COUNT);
    const b = (a + 1 + roll(s, TAB_COUNT - 1)) % TAB_COUNT;
    [s.tabs[a], s.tabs[b]] = [s.tabs[b] as number, s.tabs[a] as number];
    say(s, 'swap', 400, 500);
  } else if (s.trouble === 'phone') {
    if (s.ring > 0) {
      if ((s.ring -= 1) === 0) hush(s);
    } else if ((s.ringIn -= 1) <= 0) {
      s.ring = PHONE.rings;
      say(s, 'ring', PHONE.x, PHONE.y);
    }
  }
}

// ---- One tick --------------------------------------------------------------------------------------

function wander(s: State, h: Hand): void {
  if (roll(s, 16) === 0) {
    const far = Math.trunc((70 + Math.trunc(s.drop * 0.7)) * (s.practice ? 0.5 : s.ring > 0 && s.phase === 'play' ? PHONE.shake : 1));
    h.gx = roll(s, 2 * far + 1) - far;
    h.gy = roll(s, 2 * far + 1) - far;
  }
  h.wx += (h.gx - h.wx) * 0.1;
  h.wy += (h.gy - h.wy) * 0.1;
}

function grab(s: State, h: Hand): void {
  if (!h.held || h.grip !== 'none' || s.phase !== 'play') return;
  if (s.step === 'lid') {
    const corner = CORNERS.findIndex(([x, y]) => (h.x - x) * (h.x - x) + (h.y - y) * (h.y - y) < GRAB * GRAB);
    if (corner >= 0) {
      h.grip = 'corner';
      h.corner = corner;
    } else if (Math.abs(h.y - lidY(s.lid)) < 60 && Math.abs(h.x - 400) < 220 && !s.hands.some((o) => o.grip === 'lid')) h.grip = 'lid';
  } else if (s.step === 'file') {
    const dx = h.x - s.file.x;
    const dy = h.y - s.file.y;
    if (dx * dx + dy * dy < GRAB * GRAB && !s.hands.some((o) => o.grip === 'file')) h.grip = 'file';
  }
  if (h.grip !== 'none') say(s, 'grab', h.x, h.y);
}

function move(s: State, h: Hand, i: 0 | 1): void {
  wander(s, h);
  const going = (h.held || h.slap > 0) && h.lie === 0 && !s.asleep;
  if (h.grip === 'corner') {
    const [x, y] = CORNERS[h.corner] as readonly [number, number];
    h.x += (x - h.x) * 0.4;
    h.y += (y - h.y) * 0.4;
    h.vx = 0;
    h.vy = 0;
    if (h.held) {
      if ((h.tx - x) * (h.tx - x) + (h.ty - y) * (h.ty - y) > 160 * 160) h.grip = 'none';
    } else if ((h.lie -= 1) <= 0) {
      h.grip = 'none';
      say(s, 'slip', h.x, h.y);
    }
    return;
  }
  const [tx, ty, k, c] = going ? [h.tx + h.wx, h.ty + h.wy, 0.04, 0.12] : h.lie > 0 ? [h.x, h.y, 0, 0.5] : [HOME[i] + h.wx, HOME_Y, 0.03, 0.2];
  if (h.lie > 0) h.lie -= 1;
  h.vx += (tx - h.x) * k - h.vx * c + (going ? wind(s) * FAN.hand : 0);
  h.vy += (ty - h.y) * k - h.vy * c;
  h.x = clamp(h.x + h.vx, 0, WIDE);
  h.y = clamp(h.y + h.vy, 0, DEEP);
  grab(s, h);
  if (h.slap > 0) {
    h.slap -= 1;
    const dx = h.x - h.tx;
    const dy = h.y - h.ty;
    if (h.slap === 0 || (dx * dx + dy * dy < NEAR * NEAR && h.vx * h.vx + h.vy * h.vy < WILD * WILD)) land(s, h);
  }
}

function laptop(s: State): void {
  const lifting = s.hands.find((h) => h.grip === 'lid');
  const steady = s.hands.some((h) => h.grip === 'corner');
  if (!lifting) {
    if (s.lid > 0) {
      s.lid = Math.max(0, s.lid - 2);
      if (s.lid === 0) say(s, 'fall', 400, LID_SHUT);
    }
    return;
  }
  const want = clamp((LID_SHUT - lifting.y) / LID_RISE, 0, steady ? 100 : LID_LOOSE);
  s.lid += clamp(want - s.lid, -2, 1);
  // The hand is on the edge, so it goes where the edge goes.
  lifting.y += (lidY(s.lid) - lifting.y) * 0.5;
  if (Math.abs(lifting.x - 400) > 320) lifting.grip = 'none';
  if (s.lid >= LID_OPEN) {
    s.lid = 100;
    next(s);
  }
}

function paper(s: State): void {
  s.boxX += s.boxV;
  if (s.boxX < 260 || s.boxX > 540) s.boxV = -s.boxV;
  const f = s.file;
  const by = s.hands.find((h) => h.grip === 'file');
  if (by) {
    f.x = by.x;
    f.y = by.y;
  } else {
    f.vy += 0.12;
    f.vx += wind(s) * FAN.file;
    f.vx *= 0.95;
    f.vy *= 0.95;
    f.x += f.vx;
    f.y += f.vy;
    if (Math.abs(f.x - s.boxX) < BOX.halfW && Math.abs(f.y - BOX.y) < BOX.halfH) {
      next(s);
      return;
    }
  }
  if (f.x < SCREEN.left || f.x > SCREEN.right) f.vx *= -0.6;
  if (f.y < SCREEN.top || f.y > SCREEN.bottom) f.vy *= -0.6;
  f.x = clamp(f.x, SCREEN.left, SCREEN.right);
  f.y = clamp(f.y, SCREEN.top, SCREEN.bottom);
}

const JUNK = ['GHJKL', 'FFFFFF', 'BNMBNM', 'HJHJ', 'ZZZZZ'] as const;

function nod(s: State): void {
  if (roll(s, 45) === 0) s.swayTo = roll(s, 121) - 60;
  s.sway += (s.swayTo - s.sway) * 0.04;
  if (s.asleep) return;
  // In practice it sinks once, after the first key, so there is one thing to learn at a time.
  if (s.practice) {
    if (s.typed > 0 && s.liftAt < 0) s.drop = Math.min(95, s.drop + 3);
    return;
  }
  // Slowly at first, and sooner every time.
  s.drop += 0.42 + s.t * 0.00016;
  if (s.drop < 100) return;
  s.drop = 100;
  s.asleep = true;
  s.nudges = 0;
  s.faces += 1;
  for (const h of s.hands) {
    drop(s, h);
    h.slap = 0;
  }
  const said = JUNK[roll(s, JUNK.length)] as string;
  if (s.phase === 'play' && s.step === 'write') {
    s.text += said;
    s.clean = false;
  }
  say(s, 'face', headX(s), 1010, s.step === 'lid' ? '' : said);
}

function drift(s: State): void {
  for (const f of s.words) f.x += f.v;
  s.words = s.words.filter((f) => f.x > -180 && f.x < WIDE + 180);
  if (s.wait % WORD_EVERY !== 0) return;
  const free = WORDS.map((_, i) => i).filter((i) => !s.caught.includes(i) && !s.words.some((f) => f.w === i));
  const w = free[roll(s, free.length)] as number;
  const lane = roll(s, LANES.length);
  const v = 4 + roll(s, 3);
  const right = lane % 2 === 0;
  // Two words never run over each other.
  if (s.words.some((f) => f.y === LANES[lane] && (right ? f.x < 220 : f.x > WIDE - 220))) return;
  s.words.push({ w, x: right ? -150 : WIDE + 150, y: LANES[lane] as number, v: right ? v : -v });
}

/** A fresh start for the head and the hands: after midnight, and after a yes. */
function shake(s: State): void {
  s.drop = 0;
  s.asleep = false;
  for (const h of s.hands) drop(s, h);
}

function miss(s: State): void {
  s.phase = 'missed';
  s.wait = END;
  say(s, 'missed', 400, 500);
}

export function step(s: State): void {
  s.at += 1;
  if (s.phase === 'over') return;
  if (s.phase === 'sent' || s.phase === 'missed') {
    s.wait -= 1;
    if (s.wait <= 0) s.phase = 'over';
    return;
  }
  nod(s);
  move(s, s.hands[0], 0);
  move(s, s.hands[1], 1);
  // A hand coming down may have been the one that pressed Submit.
  if (!live(s)) return;
  if (s.phase === 'play') {
    // In practice the clock waits for the step to be done.
    if (!s.practice || s.t < ((STEPS.indexOf(s.step) + 1) * ROUND) / (STEPS.length + 1)) s.t += 1;
    trouble(s);
    if (s.step === 'lid') laptop(s);
    else if (s.step === 'file') paper(s);
    if (s.wrongFor > 0) s.wrongFor -= 1;
    if (s.t < s.limit) return;
    if (s.extended) miss(s);
    else {
      shake(s);
      s.phase = 'email';
      s.wait = EMAIL;
      say(s, 'midnight', 400, 500);
    }
  } else if (s.phase === 'email') {
    drift(s);
    s.wait -= 1;
    if (s.wait > 0 && s.caught.length < CATCH) return;
    s.extended = mood(s) >= YES_AT;
    s.phase = 'reply';
    s.wait = REPLY;
  } else {
    s.wait -= 1;
    if (s.wait > 0) return;
    if (!s.extended) return miss(s);
    shake(s);
    // The email was written on it, so by now it is open.
    if (s.step === 'lid') {
      s.lid = 100;
      next(s);
    }
    s.phase = 'play';
    s.limit = s.t + EXTRA;
  }
}

/** What each part of a score is. All zero until it is submitted. */
export function points(s: State): { readonly submit: number; readonly time: number; readonly clean: number; readonly awake: number } {
  if (s.left === null) return { submit: 0, time: 0, clean: 0, awake: 0 };
  return { submit: PTS.submit, time: Math.floor((s.left * PTS.second) / TPS), clean: s.clean ? PTS.clean : 0, awake: s.faces === 0 ? PTS.awake : 0 };
}
export function score(s: State): number {
  const p = points(s);
  return p.submit + p.time + p.clean + p.awake;
}

const LONGEST = ROUND + EMAIL + REPLY + EXTRA + END + 2;

export const RULES: RunRules<State> = {
  id: 'deadline',
  version: 2,
  nights: TROUBLES.length,
  maxTicks: LONGEST,
  // Both hands following a thumb for the whole run, and letting go and tapping as fast as a person can.
  maxTouches: Math.ceil((2 * LONGEST) / MOVE_EVERY) + 1_500,
  start, isTouch, touch, step,
  over: (s) => s.phase === 'over',
  score,
};

/** The practice round, for the page alone: the server deals no such run and would score none. */
export const PRACTICE: RunRules<State> = { ...RULES, maxTouches: Infinity, start: lesson };

// ---- A player made of rules, for the lobby's picture and the tests ----------------------------------

/** What a passable player would do now. `every`: ticks between two thoughts, so a slower one plays worse. */
export function bot(s: State, every = 6): readonly Touch[] {
  if (!live(s) || s.at % every !== 0) return [];
  if (s.asleep || s.drop > 62) return [[2]];
  const [left, right] = s.hands;
  if (s.phase === 'play' && s.step === 'lid') {
    const out: Touch[] = [];
    if (left.grip !== 'corner' || !left.held) out.push([0, 0, ...(CORNERS[0] as readonly [number, number])]);
    if (left.grip === 'corner') out.push(right.grip === 'lid' ? [0, 1, 400, 200] : [0, 1, 400, Math.round(lidY(s.lid))]);
    return out;
  }
  const aim = target(s);
  if (!aim) return [];
  const [x, y] = aim;
  const i = x < 400 ? 0 : 1;
  const h = s.hands[i];
  const o = s.hands[i === 0 ? 1 : 0];
  const out: Touch[] = [];
  if (o.held && o.grip === 'none') out.push([1, 1 - i]);
  if (s.step === 'file' && s.phase === 'play' && s.ring === 0) {
    const by = s.hands.findIndex((q) => q.grip === 'file');
    if (by >= 0) {
      const q = s.hands[by] as Hand;
      const over = Math.abs(q.x - s.boxX) < BOX.halfW - 25 && Math.abs(q.y - BOX.y) < BOX.halfH - 15;
      return over ? [[1, by]] : [[0, by, Math.round(s.boxX), BOX.y]];
    }
    return [...out, [0, i, x, y]];
  }
  const close = (h.x - x) * (h.x - x) + (h.y - y) * (h.y - y) < 30 * 30 && h.vx * h.vx + h.vy * h.vy < 12 * 12;
  if (h.held && close) out.push([1, i]);
  else if (h.lie === 0) out.push([0, i, x, y]);
  return out;
}

/** Where the next thing to hit is. */
function target(s: State): readonly [number, number] | null {
  if (s.phase === 'email') {
    const f = s.words.find((q) => (WORDS[q.w] as Word).worth > 0 && q.x > 120 && q.x < 680);
    return f ? [Math.round(clamp(f.x + f.v * 5, 0, WIDE)), f.y] : null;
  }
  if (s.phase !== 'play') return null;
  if (s.ring > 0) return [PHONE.x, PHONE.y];
  const middle = (g: typeof KEYS | typeof TILES, i: number): readonly [number, number] => [Math.round(g.x + (i % g.cols) * g.w + g.w / 2), Math.round(g.y + Math.floor(i / g.cols) * g.h + g.h / 2)];
  if (s.step === 'write') {
    const want = [0, 9, 1, 8, 6, 3, 5, 4];
    const free = [...want.slice(s.typed % 8), ...want].find((i) => !underCat(s, i));
    return middle(KEYS, free as number);
  }
  if (s.step === 'tabs') return middle(TILES, s.tabs.indexOf(0));
  if (s.step === 'file') return [Math.round(s.file.x), Math.round(s.file.y)];
  return [BUTTON.x, BUTTON.y];
}

/** A whole run by that player, as the log it would send. */
export function botRun(seed: number, every = 6): { readonly log: Log; readonly state: State } {
  const s = start(seed);
  const log: Touch[] = [];
  for (let tick = 0; s.phase !== 'over' && tick < LONGEST; tick += 1) {
    for (const did of bot(s, every)) if (touch(s, did)) log.push([tick, ...did]);
    step(s);
  }
  return { log, state: s };
}
