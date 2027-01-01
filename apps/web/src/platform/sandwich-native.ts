// apps/web — Fat Sandwich as the iPhone app runs it (docs/IOS.md §1n). The app has no copy of the rules, the scene or
// the words in Swift: scripts/build-sandwich-app.mjs packs this file and what it imports into one script, and the app
// runs that in JavaScriptCore. There is no page there. Everything drawn goes on a tape of plain numbers that the app
// plays back with Core Graphics (Sandwich.swift), and everything else the screen shows is one `Hud`.
import { runs } from '@quad/core';
import * as sw from '@quad/sandwich';
import { Practice } from './first-play';
import { Solo, dayHere } from './run-client';
import { LESSON } from './sandwich-lesson';
import { BELL, HELD_TICKS, LOOK_MS, attract, badNews, cookName, faint, feltOf, monthOf, saidOf, soundsOf, todays, verdictOf, type Verdict } from './sandwich-round';
import { BUN_SIZE, builtSize, createKitchen, drawBuilt, drawBun, faceOf, type Kitchen } from './sandwich-scene';
import type { ApiResult } from './api';
import type { Note } from './feed-juice';

// ---- The tape --------------------------------------------------------------------------------------

/** What each number at the head of a stroke means, and how many follow it. Sandwich.swift reads the same list. */
export const TAPE = { target: 3, save: 0, restore: 0, clip: 4, move: 2, turn: 1, scale: 2, fill: 7, draw: 9, clear: 4, pixels: 5 } as const;
export type Stroke = keyof typeof TAPE;
const CODE = Object.fromEntries(Object.keys(TAPE).map((name, i) => [name, i])) as Readonly<Record<Stroke, number>>;
/** The pictures with a number of their own. Everything the scene makes for itself comes after. */
export const SURFACE = { stage: 0, food: 1, mine: 2, theirs: 3, built: 4 } as const;

let tape = new Float64Array(1 << 14);
let length = 0;
let on = -1;
let pixels: Uint8ClampedArray[] = [];
function put(stroke: Stroke, ...nums: readonly number[]): void {
  if (length + nums.length + 1 > tape.length) {
    const longer = new Float64Array(tape.length * 2);
    longer.set(tape);
    tape = longer;
  }
  tape[length] = CODE[stroke];
  tape.set(nums, length + 1);
  length += nums.length + 1;
}

class Surface {
  readonly style: Record<string, string> = {};
  parentElement: { clientWidth: number; clientHeight: number } | null = null;
  private pen: Pen | null = null;
  constructor(readonly id: number, public width = 0, public height = 0) {}
  getContext(): CanvasRenderingContext2D {
    return (this.pen ??= new Pen(this)) as unknown as CanvasRenderingContext2D;
  }
}

/** "#rrggbb", "#rgb" or "rgba(r, g, b, a)" as a number and how solid it is. */
export function ink(style: string): readonly [number, number] {
  if (style.startsWith('#')) return [parseInt(style.length === 4 ? [...style.slice(1)].map((c) => c + c).join('') : style.slice(1), 16), 1];
  const [r = 0, g = 0, b = 0, a = 1] = (/\(([^)]+)\)/.exec(style)?.[1] ?? '').split(',').map(Number);
  return [r * 65536 + g * 256 + b, a];
}

/** The part of a 2D canvas the scene uses, written down. Anything else it may one day ask for is missing, and the test says so. */
class Pen {
  fillStyle = '#000000';
  globalCompositeOperation = 'source-over';
  imageSmoothingEnabled = false;
  constructor(readonly canvas: Surface) {}
  private say(stroke: Stroke, ...nums: readonly number[]): void {
    const { id, width, height } = this.canvas;
    if (on !== id) put('target', id, width, height);
    on = id;
    put(stroke, ...nums);
  }
  private path: readonly number[] = [];
  save(): void { this.say('save'); }
  restore(): void { this.say('restore'); }
  beginPath(): void { this.path = []; }
  rect(...at: readonly number[]): void { this.path = at; }
  clip(): void { this.say('clip', ...this.path); }
  translate(x: number, y: number): void { this.say('move', x, y); }
  rotate(a: number): void { this.say('turn', a); }
  scale(x: number, y: number): void { this.say('scale', x, y); }
  fillRect(x: number, y: number, w: number, h: number): void {
    this.say('fill', ...ink(this.fillStyle), this.globalCompositeOperation === 'source-atop' ? 1 : 0, x, y, w, h);
  }
  clearRect(x: number, y: number, w: number, h: number): void { this.say('clear', x, y, w, h); }
  drawImage(from: Surface, ...at: readonly number[]): void {
    const { width, height } = from;
    const [a = 0, b = 0, c = width, d = height] = at;
    if (at.length === 8) this.say('draw', from.id, ...at);
    else this.say('draw', from.id, 0, 0, width, height, a, b, c, d);
  }
  createImageData(width: number, height: number): { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number } {
    return { data: new Uint8ClampedArray(width * height * 4), width, height };
  }
  putImageData(image: { readonly data: Uint8ClampedArray; readonly width: number; readonly height: number }, x: number, y: number): void {
    this.say('pixels', pixels.length, x, y, image.width, image.height);
    pixels.push(image.data);
  }
}

// ---- The round -------------------------------------------------------------------------------------

/** Everything on the screen that is not the counter. The app is handed a new one only when something in it changed. */
export interface Hud {
  readonly stage: 'lobby' | 'dealing' | 'teach' | 'run' | 'over';
  readonly counts: readonly [number, number];
  readonly cook: string;
  /** What each sandwich last said, and a number that goes up each time it says something. */
  readonly says: ReadonlyArray<{ readonly n: number; readonly text: string; readonly bad: boolean }>;
  readonly big: { readonly n: number; readonly text: string };
  readonly left: number;
  readonly late: boolean;
  readonly grease: number;
  readonly has: number;
  readonly need: number;
  readonly prize: boolean;
  /** Which keys do something now: throw, press, giant, rush. */
  readonly keys: readonly [boolean, boolean, boolean, boolean];
  /** The bell has gone and the two sandwiches are being looked at. */
  readonly ringing: boolean;
  readonly coach: { readonly say: string; readonly at: string; readonly waits: boolean } | null;
  readonly month: { readonly title: string; readonly line: string; readonly built: readonly [number, number] };
  /** The rule of the day. */
  readonly special: { readonly name: string; readonly line: string } | null;
  readonly problem: string;
  readonly end: (Verdict & { /** Where the run stands today, and among how many. */ readonly place: readonly [number, number] | null; readonly run: string; readonly practice: boolean; readonly sending: boolean; readonly unsent: boolean; readonly built: readonly [number, number] }) | null;
}
/** What one frame hands over, as JSON: the screen if it changed, and what to play and feel. Nothing at all is an empty text. */
export interface Frame {
  readonly hud?: Hud;
  readonly notes?: readonly Note[];
  readonly feel?: readonly string[];
  /** The run was finished, so the lobby's numbers are old. */
  readonly stale?: boolean;
}

/** The app's line to the server: a path, a body as JSON, and a function to hand the answer to. */
export type Ask = (path: string, body: string, answer: (status: number, body: string, message: string) => void) => void;

export function makeCounter(ask: Ask) {
  const stage = new Surface(SURFACE.stage);
  const frameOf = { clientWidth: 0, clientHeight: 0 };
  stage.parentElement = frameOf;
  const food = new Surface(SURFACE.food, 0, 0);
  const buns = [new Surface(SURFACE.mine, ...BUN_SIZE), new Surface(SURFACE.theirs, ...BUN_SIZE)] as const;
  const built = new Surface(SURFACE.built);
  let ratio = 3;
  let reduced = false;
  let kitchen: Kitchen | null = null;
  let demo = attract();
  let held: sw.State | null = null;

  let mine: { signed: boolean; best: number | null; rung: number; day: string } = { signed: false, best: null, rung: 0, day: '' };
  /** How far a visitor has climbed while the app is open. */
  let climbed = 0;
  let lesson: Practice<sw.State> | null = null;
  let was: sw.State | null = null;
  let best: number | null = null;
  let passed = false;
  let bell: number | null = null;
  let told = '';
  let heard: Note[] = [];
  let felt: string[] = [];
  let stale = false;
  let says = [0, 1].map(() => ({ n: 0, text: '', bad: false }));
  let big = { n: 0, text: '' };

  const send = <T>(path: string, body: unknown): Promise<ApiResult<T>> =>
    new Promise((done) => {
      ask(path, JSON.stringify(body), (status, text, message) => {
        const ok = status >= 200 && status < 300;
        done({ ok, status, data: ok ? (JSON.parse(text) as T) : null, message } as ApiResult<T>);
      });
    });
  let ended = false;
  /** Set for a picture of a run or a check of one (`skip to`): the same run every time. */
  let fixed: number | null = null;
  const solo: Solo<sw.State> = new Solo(sw.RULES, {
    counts: () => mine.signed && fixed === null,
    day: () => (fixed === null ? mine.day || dayHere() : ''),
    seed: () => fixed ?? 1 + Math.floor(Math.random() * (runs.SEED_MAX - 1)),
    rung: () => Math.min(sw.RUNGS - 1, climbed),
    send,
    old: 'The game was updated. Update the app to play.',
    onChange: () => {
      const over = solo.phase === 'over';
      if (over && !ended) {
        stale = true;
        if (solo.practice && solo.state && sw.beaten(solo.state)) climbed = Math.max(climbed, solo.rung + 1);
      }
      ended = over;
    },
  });
  const beaten = (): number => (mine.signed ? mine.rung : climbed);

  function happened(f: sw.Fx): void {
    if (!was) return; // the lobby's counter makes no noise and says nothing
    const text = saidOf(f);
    if (text) says = says.map((one, i) => (i === f.seat ? { n: one.n + 1, text, bad: badNews(f) } : one));
    heard.push(...(f.seat === 0 ? soundsOf(f) : faint(soundsOf(f))));
    const feel = f.seat === 0 ? feltOf(f) : null;
    if (feel) felt.push(feel);
  }
  function shout(text: string): void {
    big = { n: big.n + 1, text };
  }

  function hud(run: sw.State | null, now: number): Hud {
    const seat = run?.sides[0];
    const over = !lesson && (solo.phase === 'over' || solo.phase === 'sending');
    const counts: readonly [number, number] = run ? [sw.count(run.sides[0]), sw.count(run.sides[1])] : [0, 0];
    const left = run ? Math.max(0, Math.ceil(run.left)) : 0;
    const { has, need } = seat ? sw.toPrize(seat) : { has: 0, need: sw.T.prizeEvery };
    const step = lesson?.coach.step;
    const sending = solo.phase === 'sending';
    const verdict = over ? verdictOf({ counts, rung: solo.rung, practice: solo.practice, done: solo.done, sending, problem: solo.problem }) : null;
    const can = (what: sw.Prize): boolean => (run ? sw.canUse(run, 0, what) : false);
    return {
      stage: lesson ? 'teach' : over ? 'over' : solo.phase === 'playing' ? 'run' : solo.phase === 'dealing' ? 'dealing' : 'lobby',
      counts, left, says, big, has, need,
      cook: cookName(lesson ? 0 : solo.rung),
      late: left > 0 && left <= 10,
      grease: seat?.grease ?? 0,
      prize: (seat?.prizes ?? 0) > 0,
      keys: [Boolean(run && seat && seat.grease > 0 && !sw.over(run)), can('press'), can('giant'), can('rush')],
      ringing: over && now - (bell ?? now) < LOOK_MS,
      coach: lesson ? { say: step?.say ?? '', at: typeof step?.point === 'string' ? step.point : 'counter', waits: lesson.coach.holding } : null,
      month: { ...monthOf(beaten()), built: builtSize(beaten()) },
      special: todays(mine.day || dayHere()),
      problem: over ? '' : solo.problem,
      end: verdict && {
        ...verdict, sending, practice: solo.practice, unsent: solo.unsent,
        place: solo.done?.place ? [solo.done.place, solo.done.of] : null,
        run: `Best run: ${seat?.best ?? 0} clean`,
        built: builtSize(shown(verdict.how === 'won')),
      },
    };
  }
  /** The layers of the month's sandwich as the end of a run shows it: the cook just beaten is on it already. */
  const shown = (won: boolean): number => (won ? Math.max(beaten(), solo.rung + 1) : beaten());

  const counter = {
    /** The size of the counter in points, and how many pixels a point is. */
    size(width: number, height: number, pixelsToAPoint: number): void {
      Object.assign(frameOf, { clientWidth: width, clientHeight: height });
      ratio = pixelsToAPoint;
    },
    /** The food's picture is loaded, `width` by `height`. `still`: the player asked for less motion. */
    open(width: number, height: number, still: boolean): void {
      Object.assign(food, { width, height });
      reduced = still;
      demo = attract();
      held = null;
      if (still) for (let t = 0; t <= HELD_TICKS; t += 1) held = demo((t * 1000) / sw.TPS);
      kitchen = createKitchen(stage as unknown as HTMLCanvasElement, food as unknown as HTMLImageElement, { reduced: still, onEvent: happened });
    },
    /** Who is playing, as the server said it. */
    know(signed: boolean, top: number, rung: number, day: string): void {
      mine = { signed, best: top < 0 ? null : top, rung, day };
    },
    /** One frame of the screen. What is drawn is on the tape until the next. */
    frame(now: number): string {
      length = 0;
      on = -1;
      pixels = [];
      [heard, felt] = [[], []];
      const run = lesson ? lesson.frame(now) : solo.state ? solo.frame(now) : null;
      if (run !== was) {
        was = run;
        passed = false;
        bell = null;
        says = says.map(({ n }) => ({ n, text: '', bad: false }));
        big = { n: big.n, text: '' };
        if (run?.special) shout(sw.SPECIALS[run.special].name);
      }
      kitchen?.frame(run ?? held ?? demo(now), now);
      if (run) {
        for (const i of [0, 1] as const) drawBun(buns[i].getContext(), faceOf(run, i), now, reduced);
        if (!lesson && !passed && best !== null && sw.count(run.sides[0]) > best && !sw.over(run)) {
          passed = true;
          felt.push('mark');
          shout('New best');
        }
        if (sw.over(run) && bell === null) {
          bell = now;
          shout('Time');
          heard.push(...BELL);
        }
      }
      const next = hud(run, now);
      const text = JSON.stringify(next);
      const out: Frame = { ...(text === told ? {} : { hud: next }), ...(heard.length ? { notes: heard } : {}), ...(felt.length ? { feel: felt } : {}), ...(stale ? { stale } : {}) };
      told = text;
      stale = false;
      return Object.keys(out).length ? JSON.stringify(out) : '';
    },
    /** Say everything again with the next frame: the screen is a new one. */
    again(): void { told = ''; },
    /** Draw the month's sandwich: as the lobby shows it, or as the end of a won run does. */
    built(won: boolean): void {
      length = 0;
      on = -1;
      pixels = [];
      const layers = won ? shown(true) : beaten();
      const [width, height] = builtSize(layers);
      Object.assign(built, { width, height });
      drawBuilt(built.getContext(), food as unknown as HTMLImageElement, layers);
    },
    /** How big the counter comes out in points: whole cells, so a little past its frame. */
    wide: (): number => parseFloat(stage.style['width'] ?? '0'),
    high: (): number => parseFloat(stage.style['height'] ?? '0'),
    tape: (): Float64Array => tape,
    length: (): number => length,
    pixels: (at: number): Uint8ClampedArray | undefined => pixels[at],

    teach(): void { lesson = new Practice(sw.RULES, LESSON); },
    skip(): void { lesson = null; },
    play(): void {
      lesson = null;
      best = mine.best;
      void solo.play();
    },
    leave(): void { solo.leave(); },
    hold(still: boolean): void { solo.hold(still); },
    resend(): void { void solo.finish(); },
    /** For pictures and checks: a practice run from this seed, already `ticks` old, played by the rules' own player. */
    skipTo(seed: number, ticks: number): void {
      [fixed, lesson] = [seed, null];
      solo.leave();
      void solo.play();
      for (let t = 0; t <= ticks && solo.phase === 'playing'; t += 1) {
        const state = solo.frame((t * 1000) / sw.TPS);
        const nums = state && sw.bot(state);
        if (nums) solo.act(nums);
      }
      fixed = null;
    },
    drop: (): boolean => (lesson ?? solo).act(sw.DROP),
    toss: (): boolean => (lesson ?? solo).act(sw.TOSS),
    /** 0 press, 1 giant, 2 rush. */
    use: (n: number): boolean => (lesson ?? solo).act(sw.useOf(sw.PRIZES[n] as sw.Prize)),
  };

  // The scene asks a page for canvases and for how fine its screen is. These two are the only page it gets here.
  let made = 10;
  Object.assign(globalThis, {
    document: { createElement: () => new Surface((made += 1)) },
    window: { get devicePixelRatio() { return ratio; } },
  });
  return counter;
}
export type Counter = ReturnType<typeof makeCounter>;
export const lessonMark = `ac.how.${LESSON.game}.${LESSON.version}`;
