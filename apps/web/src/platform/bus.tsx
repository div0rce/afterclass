'use client';

// apps/web — the Last Bus room (docs/LAST_BUS.md): the lobby, a run and its result, on one page. The
// stop is drawn by `bus-scene` and the run is kept by `run-client`; this file is the screen around
// them. While a run is on, the clock and the points are written straight to the page every frame.
//
// There are two runs (docs/RUNS.md §8): along the line with what the player has earned, and the campus's one
// plain run of the day, which is the one that is ranked. A visitor's runs are practice.
// A signed-in student's are scored by the server. What a run earned is spent where the run ended, and only on
// this game: nothing here costs money. Keyboard: the arrows or WASD shove, Space squeezes through the doors, taps, and holds a breath.
import './bus.css';
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { bus, runs } from '@quad/core';
import { api, useApi } from './api';
import { GEAR, LineStrip, Shelf } from './bus-gear';
import type { SceneEvent, StopScene } from './bus-scene';
import { feel, play } from './feed-juice';
import { LESSON, LESSON_RULES } from './bus-lesson';
import { Practice } from './first-play';
import { CoachMark, ReplayKey, useFirstPlay } from './first-play-ui';
import { QuitKey, useInPlay } from './in-play';
import { Avatar } from './pixels';
import { NextGame } from './next-game';
import { usePlayer } from './player';
import { Solo, type RunPhase } from './run-client';
import { ordinal } from './social';
import { Notice, SignInLink, roomStyle } from './ui';

/** A campus with no color on file, and a visitor with no campus. */
const ANY_CAMPUS = '#2743ff';
/** A drag this long shoves as hard as a shove goes, and goes at once: nobody has to let go first. */
const FULL_PX = 84;
/** A press that moved less than this was a tap. */
const TAP_PX = 12;
/** A shove asked for a moment too soon is kept this long and goes as soon as it can. */
const KEEP_MS = 260;
/** Where the lobby's stop is held for a player who asked for less motion. */
const HELD_TICKS = 150;

const many = (n: number): string => n.toLocaleString('en-US');
const KEYS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
};

/** A drag in screen pixels as the rules take it: which way, and how hard up to 99. */
export function shoveOf(dx: number, dy: number): readonly [number, number] {
  const len = Math.hypot(dx, dy) || 1;
  const k = Math.max(bus.SWIPE_MIN + 2, Math.min(1, len / FULL_PX) * 99) / len;
  return [Math.round(dx * k), Math.round(dy * k)];
}

interface Shown {
  readonly kind: runs.RunKind;
  /** Stops in the run, and the one it ended at. */
  readonly stops: number;
  readonly at: string;
  /** What a run along the line brought in. */
  readonly earned: number;
  readonly worst: number;
  readonly phase: RunPhase;
  readonly practice: boolean;
  readonly done: runs.RunDone | null;
  readonly problem: string;
  readonly unsent: boolean;
  readonly score: number;
  readonly caught: number;
  readonly floored: number;
  readonly chain: number;
  /** Points that were on the bus that left without them. */
  readonly lost: number;
}

/** What the computer in the lobby wears. */
const SHOWN: runs.Kit = { arms: 2, bag: 2, shoes: 1 };
const still = () => (): void => undefined;
const wantsToday = (): boolean => new URLSearchParams(window.location.search).get('run') === 'today';
/** Nothing earned yet. */
const NEW: runs.Gear = { coins: 0, kit: {}, reach: 0 };

/** The computer going for the bus, for the stop behind the lobby. It starts over when it is done. */
function attract(onFresh: () => void): (now: number) => bus.State {
  let seed = 5;
  let state = bus.start(seed, SHOWN);
  let last: number | null = null;
  let owed = 0;
  return (now) => {
    // A tab left in the background comes back to where it was, not to a minute of catching up.
    const passed = last === null ? 0 : Math.min(100, Math.max(0, now - last));
    last = now;
    owed += passed;
    while (owed >= runs.TICK_MS) {
      owed -= runs.TICK_MS;
      if (state.phase === 'over' || state.bus > 3) {
        seed += 1;
        state = bus.start(seed, SHOWN);
        onFresh();
      }
      const did = bus.bot(state, 18);
      if (did) bus.touch(state, did);
      bus.step(state);
    }
    return state;
  };
}

/** What happened, in the fewest words, where it happened. One shove of one student says nothing: it can be seen. */
function said({ fx }: SceneEvent, s: bus.State): { readonly text: string; readonly tone: 'good' | 'bad' | 'plain' } | null {
  if (fx.t === 'fall') {
    if (s.rage || (fx.link < 2 && Math.abs(fx.points) < bus.PTS.athlete) || fx.points === 0) return null;
    return fx.points < 0 ? { text: String(fx.points), tone: 'bad' } : { text: fx.link > 2 ? `×${fx.link}` : `+${fx.points}`, tone: fx.link > 2 || fx.points >= bus.PTS.prof ? 'good' : 'plain' };
  }
  if (fx.t === 'gasp') return { text: 'That was your professor', tone: 'good' };
  if (fx.t === 'back') return { text: 'Nope', tone: 'bad' };
  if (fx.t === 'slip') return { text: bus.stopOf(s).quirks.includes('rain') ? 'Splash' : 'Coffee', tone: 'bad' };
  if (fx.t === 'hit') return { text: 'Scooter', tone: 'bad' };
  return null;
}

/** What to do, by the name the stage carries in `data-cue`. One at a time. */
const CUES: Readonly<Record<string, string>> = {
  shove: 'Swipe to shove', tap: 'Tap to squeeze in', full: 'Swipe to let it out', hold: 'Hold', wait: 'Keep holding', go: 'Let go', swing: 'Swipe left and right', charge: 'Tap tap tap',
};
/** What the run wants now, or null. */
export function cueOf(s: bus.State, shoved: boolean): string | null {
  const r = s.rage;
  if (r) {
    if (r.done) return null;
    return r.move !== 'scream' ? r.move : r.n < 0 ? 'hold' : r.n < bus.BREATH ? 'wait' : 'go';
  }
  if (s.phase !== 'board') return null;
  if (bus.atDoor(s) && bus.tapsLeft(s) > 0) return 'tap';
  return bus.canLetOut(s) ? 'full' : s.bus === 1 && !shoved ? 'shove' : null;
}

export function BusRoom({ open }: { readonly open: boolean }): ReactElement {
  const { player } = usePlayer();
  const home = useApi<runs.RunHome>(open && player ? '/api/v1/runs/bus' : null);
  // Who can play what: nobody (not open), a visitor (practice), or a student (for the board).
  const mode: 'wait' | 'shut' | 'practice' | 'scored' =
    !open ? 'shut' : player === undefined ? 'wait' : player === null ? 'practice' : home.data === undefined ? 'wait' : home.data ? (home.data.open ? 'scored' : 'shut') : 'practice';
  const campus = mode === 'wait' ? null : (home.data?.color ?? ANY_CAMPUS);
  const route = home.data?.words?.buses.find((b) => b === 'LX') ?? home.data?.words?.buses[0] ?? null;

  const [d, setD] = useState<Shown | null>(null);
  /** The practice round that teaches the game, while it is on. Its coach says when to draw again. */
  const [lesson, setLesson] = useState<Practice<bus.State> | null>(null);
  const [, redraw] = useState(0);
  const first = useFirstPlay(LESSON, mode === 'practice' || mode === 'scored');
  const [drawn, setDrawn] = useState(true);
  /** What the player has, newer than what the page loaded with. A visitor's lives only here. */
  const [mine, setMine] = useState<runs.Gear | null>(null);
  const [buying, setBuying] = useState<string | null>(null);
  const [oops, setOops] = useState('');
  /** Here from somebody's score in the feed: that was a plain run, so that is the one offered first. */
  const beat = useSyncExternalStore(still, wantsToday, () => false);
  const [news, setNews] = useState('');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const hud = useRef<Partial<Record<'clock' | 'points' | 'bus' | 'big' | 'taps' | 'cue' | 'stress' | 'breath' | 'stop' | 'says', HTMLElement | null>>>({});
  const sceneRef = useRef<StopScene | null>(null);
  const soloRef = useRef<Solo<bus.State> | null>(null);
  const lessonRef = useRef<Practice<bus.State> | null>(null);
  /** The run a first play was opened on the way to. */
  const asked = useRef<runs.RunKind | null>(null);
  const counts = useRef(false);
  const reload = useRef(home.reload);
  const aim = useRef<{ x: number; y: number } | null>(null);
  const pull = useRef<{ id: number; x: number; y: number; spent: boolean } | null>(null);
  const wanted = useRef<{ nums: readonly number[]; until: number } | null>(null);
  const shoved = useRef(false);
  /** The quit question is up: the run stands still under it, whatever the tab does. */
  const asking = useRef(false);
  /** The keys that are down. Their release is not heard while the quit question is up. */
  const keys = useRef(new Set<string>());

  const gear: runs.Gear = mine ?? home.data?.gear ?? NEW;
  useEffect(() => {
    counts.current = mode === 'scored';
    reload.current = home.reload;
  });

  const phase: RunPhase = d?.phase ?? 'idle';
  const live = lesson !== null || phase === 'playing' || phase === 'sending' || phase === 'over';
  // A run on the clock is not left by accident (docs/FRONTEND.md §9h). Back out of a first play skips it.
  useInPlay(lesson !== null || phase === 'playing', lesson ? () => taught(null) : undefined);

  /** A word that rises off the stop and is gone. */
  function float(x: number, y: number, text: string, tone: string): void {
    const layer = fxRef.current;
    if (!layer) return;
    if (layer.childElementCount > 14) layer.firstElementChild?.remove();
    const el = document.createElement('span');
    el.className = 'lb-pop';
    el.dataset['tone'] = tone;
    el.textContent = text;
    // Kept off the edges, where a long word would be cut.
    const half = Math.min(layer.clientWidth / 2, text.length * 8 + 12);
    el.style.left = `${Math.max(half, Math.min(layer.clientWidth - half, x))}px`;
    el.style.top = `${y}px`;
    layer.append(el);
    window.setTimeout(() => el.remove(), 900);
  }

  /** The one big line over the stop: a bus caught, a bus missed. */
  function big(text: string, tone: string): void {
    const el = hud.current.big;
    if (!el) return;
    el.textContent = text;
    el.dataset['tone'] = tone;
    el.getAnimations().forEach((a) => a.cancel());
    el.animate([{ opacity: 0, transform: 'scale(1.5)' }, { opacity: 1, transform: 'scale(1)', offset: 0.14 }, { opacity: 1, transform: 'scale(1)', offset: 0.8 }, { opacity: 0, transform: 'scale(1)' }], { duration: 1500, easing: 'ease-out' });
  }

  /** Where this is, said as the bus pulls in. */
  function pullUp(at: bus.Stop): void {
    const { stop, says } = hud.current;
    if (!stop || !says) return;
    stop.textContent = at.name;
    says.textContent = at.says;
    const el = stop.parentElement;
    el?.getAnimations().forEach((a) => a.cancel());
    el?.animate([{ opacity: 0, transform: 'translateX(-24px)' }, { opacity: 1, transform: 'none', offset: 0.12 }, { opacity: 1, transform: 'none', offset: 0.8 }, { opacity: 0, transform: 'translateX(24px)' }], { duration: 1900, easing: 'ease-out' });
  }

  const onEvent = useRef<(e: SceneEvent) => void>(() => undefined);
  useEffect(() => {
    onEvent.current = (e) => {
      // The lobby's stop is the computer: it makes no noise and says nothing.
      const run = (lessonRef.current ?? soloRef.current)?.state;
      if (!run) return;
      const { fx } = e;
      const word = said(e, run);
      if (word) float(e.x, e.y - (fx.t === 'gasp' ? 34 : 0), word.text, word.tone);
      if (fx.t === 'shove') play('turn');
      else if (fx.t === 'fall') feel(fx.points < 0 ? 'wrong' : fx.link > 2 ? 'right' : 'tap');
      else if (fx.t === 'squeeze') feel('tap');
      else if (fx.t === 'back' || fx.t === 'slip' || fx.t === 'hit') feel('wrong');
      else if (fx.t === 'bump' || fx.t === 'step') feel('tap');
      else if (fx.t === 'full') {
        feel('right');
        setNews('Stress is full. Your next shove lets it out.');
      } else if (fx.t === 'blast') feel('mark');
      else if (fx.t === 'swing') feel('right');
      else if (fx.t === 'honk') {
        feel('tap');
        big('Moving', 'bad');
      } else if (fx.t === 'bus') pullUp(bus.stopOf(run));
      else if (fx.t === 'on') {
        feel('mark');
        big(`+${many(fx.points)}`, 'good');
        setNews(`On the bus. ${many(fx.points)} points.`);
      } else if (fx.t === 'missed') {
        feel('wrong');
        big('It left', 'bad');
        setNews('The bus left without you.');
      }
    };
  });

  // The stop. It is built once the campus's color is known, and again only if that changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || campus === null) return undefined;
    let gone = false;
    let scene: StopScene | null = null;
    void import('./bus-scene')
      .then(({ createStop }) => {
        if (gone) return;
        scene = createStop(canvas, { campus, route, reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches, onEvent: (e) => onEvent.current(e) });
        sceneRef.current = scene;
      })
      .catch(() => {
        if (!gone) setDrawn(false);
      });
    return () => {
      gone = true;
      sceneRef.current = null;
      scene?.dispose();
    };
  }, [campus, route]);

  useEffect(() => {
    const solo: Solo<bus.State> = new Solo(bus.RULES, {
      counts: () => counts.current,
      onChange: () => {
        const s = solo.state;
        if (solo.phase === 'over') {
          if (solo.done?.gear) setMine(solo.done.gear);
          // A visitor's coins are as real as their run: they last as long as the page does.
          else if (solo.practice && solo.kind === 'kit' && s) setMine((g) => ({ coins: (g ?? NEW).coins + bus.earned(s), kit: (g ?? NEW).kit, reach: Math.max((g ?? NEW).reach, s.caught) }));
          reload.current();
        }
        setD({ kind: solo.kind, stops: s?.route.length ?? 0, at: s ? bus.stopOf(s).name : '', earned: solo.done?.earned ?? (s && solo.kind === 'kit' ? bus.earned(s) : 0), worst: s?.worst ?? 0, phase: solo.phase, practice: solo.practice, done: solo.done, problem: solo.problem, unsent: solo.unsent, score: solo.score, caught: s?.caught ?? 0, floored: s?.floored ?? 0, chain: s?.chain ?? 0, lost: s && solo.kind === 'plain' && s.caught < s.route.length ? Math.max(0, s.points) : 0 });
      },
    });
    soloRef.current = solo;
    const away = (): void => {
      solo.hold(document.hidden || asking.current);
      pull.current = null;
      aim.current = null;
    };
    document.addEventListener('visibilitychange', away);
    return () => {
      document.removeEventListener('visibilitychange', away);
      solo.close();
      soloRef.current = null;
    };
  }, []);

  // Every frame: step the run, draw the stop, write the numbers.
  useEffect(() => {
    let raf = 0;
    const demo = attract(() => sceneRef.current?.reset());
    // Asked for less motion, the stop behind the lobby is one moment of that run, held.
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let held: bus.State | null = null;
    if (still) for (let t = 0; t <= HELD_TICKS; t += 1) held = demo(t * runs.TICK_MS);
    let was: bus.State | null = null;
    let busWas = 0;
    /** What the last outburst came to has been said. */
    let told = false;
    let count = 0;
    let drawnBy: StopScene | null = null;
    let drawnSize = '';
    const written = new Map<HTMLElement, string>();
    const write = (el: HTMLElement | null | undefined, text: string): boolean => {
      if (!el || written.get(el) === text) return false;
      written.set(el, text);
      el.textContent = text;
      return true;
    };
    const mark = (name: string, value: string | null): void => {
      const el = stageRef.current;
      if (!el) return;
      if (value === null) delete el.dataset[name];
      else if (el.dataset[name] !== value) el.dataset[name] = value;
    };
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const solo = soloRef.current;
      const scene = sceneRef.current;
      const want = wanted.current;
      const round = lessonRef.current;
      if (want) {
        if (now > want.until) wanted.current = null;
        else if ((round ?? solo)?.act(want.nums)) {
          wanted.current = null;
          shoved.current = true;
        }
      }
      const run = round ? round.frame(now) : solo?.state ? solo.frame(now) : null;
      if (run !== was) {
        scene?.reset();
        written.clear();
        busWas = 0;
      }
      was = run;
      const state = run ?? held ?? demo(now);
      const size = `${canvasRef.current?.clientWidth}x${canvasRef.current?.clientHeight}`;
      // A held moment is drawn while it settles and then once a second, not sixty times.
      if (run || !held || scene !== drawnBy || size !== drawnSize) count = 0;
      drawnBy = scene;
      drawnSize = size;
      count += 1;
      if (count <= 30 || count % 60 === 0) scene?.frame({ now, state, top: run ? (topRef.current?.offsetHeight ?? 0) : 0, bottom: 0, aim: run ? aim.current : null, still: !run && held !== null });
      if (!run) return;
      const { clock, points, bus: no, taps, cue, stress, breath } = hud.current;
      const here = bus.stopOf(run);
      const left = Math.max(0, bus.shutsAt(here) - run.t);
      write(clock, run.phase === 'board' || run.phase === 'rage' ? String(Math.ceil(left / runs.TPS)) : run.phase === 'ride' ? 'On' : '0');
      if (write(points, many(run.banked + (run.phase === 'board' || run.phase === 'rage' ? Math.max(0, run.points) : 0)))) points?.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 140, easing: 'ease-out' });
      write(no, `${run.bus}/${run.route.length}`);
      if (run.bus !== busWas) {
        busWas = run.bus;
        setNews(`${here.name}, stop ${run.bus} of ${run.route.length}. ${here.says}. ${Math.round(bus.shutsAt(here) / runs.TPS)} seconds.`);
      }
      // What to do. The first two are said until they have been done once.
      const ask = cueOf(run, round !== null || shoved.current);
      const r = run.rage;
      write(taps, ask === 'tap' ? String(bus.tapsLeft(run)) : '');
      write(cue, ask ? (CUES[ask] ?? '') : '');
      mark('cue', ask);
      if (stress) stress.style.scale = `${Math.min(1, run.stress / bus.FULL)} 1`;
      mark('full', run.stress >= bus.FULL ? '' : null);
      if (breath) breath.style.scale = String(r?.move === 'scream' && r.n > 0 ? 0.3 + 0.7 * (bus.breath(r.n) / 100) : 0.3);
      mark('rage', r ? r.move : null);
      if (r?.done && !told) {
        told = true;
        if (r.hit) big(`${r.hit} down`, 'good');
      } else if (!r) told = false;
      mark('tempo', run.phase === 'board' && run.t >= bus.closesAt(here) ? 'closing' : null);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  function want(nums: readonly number[]): void {
    wanted.current = { nums, until: performance.now() + (nums.length ? KEEP_MS : 60) };
  }
  const shove = (dx: number, dy: number): void => want(shoveOf(dx, dy));

  const playing = (): boolean => lessonRef.current !== null || soloRef.current?.phase === 'playing';
  const act = (nums: readonly number[]): boolean => (lessonRef.current ?? soloRef.current)?.act(nums) ?? false;
  /** A breath is held for as long as the thumb, or the key, is down. */
  const screaming = (): boolean => {
    const r = (lessonRef.current ?? soloRef.current)?.state?.rage;
    return r?.move === 'scream' && !r.done;
  };
  /** The quit question came up or went. Whatever was held is let go first: its release goes to the question, not to the run. */
  function ask(open: boolean): void {
    asking.current = open;
    if (open) {
      if (screaming()) act([2]);
      keys.current.clear();
      pull.current = null;
      aim.current = null;
      wanted.current = null;
    }
    soloRef.current?.hold(open || document.hidden);
  }
  function down(e: ReactPointerEvent<HTMLCanvasElement>): void {
    if (!playing() || pull.current) return;
    e.preventDefault();
    if (screaming()) act([1]);
    // A synthetic press has no pointer to hold on to.
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The drag still works while it stays over the stop.
    }
    pull.current = { id: e.pointerId, x: e.clientX, y: e.clientY, spent: false };
  }
  function move(e: ReactPointerEvent<HTMLCanvasElement>): void {
    const p = pull.current;
    if (!p || p.id !== e.pointerId || !playing() || screaming()) return;
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    const len = Math.hypot(dx, dy);
    if (len >= FULL_PX) {
      shove(dx, dy);
      // The thumb can stay down: the next shove is measured from here.
      pull.current = { id: p.id, x: e.clientX, y: e.clientY, spent: true };
      aim.current = null;
    } else aim.current = len > TAP_PX ? { x: dx / FULL_PX, y: dy / FULL_PX } : null;
  }
  function up(e: ReactPointerEvent<HTMLCanvasElement>): void {
    const p = pull.current;
    if (!p || p.id !== e.pointerId) return;
    pull.current = null;
    aim.current = null;
    if (screaming()) {
      if (playing()) act([2]);
      return;
    }
    if (!playing() || e.type === 'pointercancel') return;
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    if (Math.hypot(dx, dy) > TAP_PX) {
      // What is left of a drag that already shoved is the thumb slowing down, unless it is a shove of its own.
      if (!p.spent || Math.hypot(dx, dy) > FULL_PX / 2) shove(dx, dy);
    } else if (!p.spent) want([]);
  }

  // On a phone a drag in from the screen's edge goes back a page. Not from the stop, mid-run.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const hold = (e: TouchEvent): void => {
      if (lessonRef.current || soloRef.current?.state) e.preventDefault();
    };
    canvas.addEventListener('touchstart', hold, { passive: false });
    return () => canvas.removeEventListener('touchstart', hold);
  }, []);

  useEffect(() => {
    const held = keys.current;
    const name = (e: KeyboardEvent): string => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
    const onDown = (e: KeyboardEvent): void => {
      const on = lessonRef.current ?? (soloRef.current?.phase === 'playing' ? soloRef.current : null);
      if (!on || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = name(e);
      if (key === ' ') {
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        const r = on.state?.rage;
        if (e.repeat) return;
        if (r?.move === 'scream' && !r.done) on.act([1]);
        else wanted.current = { nums: [], until: performance.now() + 60 };
        return;
      }
      if (!KEYS[key]) return;
      e.preventDefault();
      held.add(key);
      let dx = 0;
      let dy = 0;
      for (const k of held) {
        dx += KEYS[k]?.[0] ?? 0;
        dy += KEYS[k]?.[1] ?? 0;
      }
      if (dx || dy) wanted.current = { nums: shoveOf(dx * FULL_PX, dy * FULL_PX), until: performance.now() + KEEP_MS };
    };
    const onUp = (e: KeyboardEvent): void => {
      const on = lessonRef.current ?? soloRef.current;
      const r = on?.state?.rage;
      if (name(e) === ' ' && r?.move === 'scream' && !r.done) on?.act([2]);
      held.delete(name(e));
    };
    const clear = (): void => held.clear();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', clear);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', clear);
    };
  }, []);

  function calm(): void {
    wanted.current = null;
    aim.current = null;
    pull.current = null;
    setNews('');
  }
  /** The practice round that teaches the game, and the run it is on the way to, if there is one. */
  function teach(then: runs.RunKind | null): void {
    calm();
    asked.current = then;
    const round = new Practice(LESSON_RULES, LESSON, () => redraw((n) => n + 1));
    lessonRef.current = round;
    setLesson(round);
  }
  /** The practice round is over or skipped: on to the run it was opened for, or back to the lobby. */
  function taught(then: runs.RunKind | null): void {
    first.seen();
    calm();
    lessonRef.current = null;
    setLesson(null);
    if (then) go(then);
  }
  const start = (kind: runs.RunKind): void => (first.due ? teach(kind) : go(kind));
  function go(kind: runs.RunKind): void {
    calm();
    setOops('');
    void soloRef.current?.play(kind, gear.kit);
  }

  async function buy(id: bus.Gear): Promise<void> {
    if (buying) return;
    setOops('');
    if (mode === 'practice') {
      const shop = bus.RULES.shop as runs.Shop<bus.State>;
      const kit = runs.upgrade(shop, gear.coins + runs.kitCost(shop, gear.kit), gear.kit, id);
      if (typeof kit !== 'string') setMine({ ...gear, kit, coins: gear.coins - (runs.nextCost(shop, gear.kit, id) ?? 0) });
    } else {
      setBuying(id);
      const { data, message } = await api<runs.GearResponse>('POST', '/api/v1/runs/bus/gear', { item: id });
      setBuying(null);
      if (!data) return setOops(message);
      setMine(data.gear);
    }
    feel('right');
    setNews(`${GEAR[id].name} is better.`);
  }

  const standing = home.data ?? null;
  const all = d !== null && d.stops > 0 && d.caught === d.stops;
  const line = d?.kind === 'kit';
  const best = d?.done && d.done.score > 0 && (d.done.before === null || d.done.score > d.done.before);
  const result = phase === 'over' || phase === 'sending';

  return (
    <div className="lb" style={{ ...roomStyle('bus'), ['--lb-campus' as string]: campus ?? ANY_CAMPUS }} {...(live ? { 'data-live': '' } : {})}>
      <title>Last Bus · Afterclass</title>
      <p className="ac-sr" role="status">
        {result ? `${all ? 'You caught every bus.' : `You caught ${d?.caught ?? 0} of ${d?.stops ?? 0} buses.`} ${line ? `${many(d?.earned ?? 0)} coins.` : `${many(d?.score ?? 0)} points.`}` : news}
      </p>
      <div className="lb-stage" ref={stageRef} {...(lesson ? { 'data-lesson': '' } : {})}>
        <canvas className="lb-canvas" ref={canvasRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-hidden="true" />
        {drawn ? null : <p className="lb-blank">This device can&apos;t draw the bus stop.</p>}
        <div className="lb-fx" ref={fxRef} aria-hidden="true" />

        {live ? null : (
          <>
            <div className="lb-title">
              <h1>Last Bus</h1>
              <p>Shove your way home.</p>
            </div>
            {mode === 'practice' || mode === 'scored' ? <ReplayKey title="How to play" onReplay={() => teach(null)} /> : null}
          </>
        )}

        {live ? (
          <>
            <div className="lb-top" ref={topRef}>
              <p className="lb-plate">
                <small>Points</small>
                <b
                  ref={(el) => {
                    hud.current.points = el;
                  }}
                />
              </p>
              <p className="lb-plate lb-clock" role="timer">
                <small>Doors</small>
                <b
                  ref={(el) => {
                    hud.current.clock = el;
                  }}
                />
              </p>
              <p className="lb-plate lb-plate--end">
                <small>Stop</small>
                <b
                  ref={(el) => {
                    hud.current.bus = el;
                  }}
                />
              </p>
            </div>
            <p
              className="lb-big"
              aria-hidden="true"
              ref={(el) => {
                hud.current.big = el;
              }}
            />
            {lesson || phase === 'playing' ? (
              <>
                <div className="lb-here" aria-hidden="true">
                  <b
                    ref={(el) => {
                      hud.current.stop = el;
                    }}
                  />
                  <span
                    ref={(el) => {
                      hud.current.says = el;
                    }}
                  />
                </div>
                <i
                  className="lb-breath"
                  aria-hidden="true"
                  ref={(el) => {
                    hud.current.breath = el;
                  }}
                />
                <p className="lb-cue">
                  <i aria-hidden="true" />
                  <b
                    ref={(el) => {
                      hud.current.taps = el;
                    }}
                  />
                  <span
                    ref={(el) => {
                      hud.current.cue = el;
                    }}
                  />
                </p>
                <p className="lb-stress">
                  <small>Stress</small>
                  <span>
                    <i
                      ref={(el) => {
                        hud.current.stress = el;
                      }}
                    />
                  </span>
                </p>
                {/* A first play's way out is its Skip. */}
                {lesson ? null : <QuitKey
                  className="lb-quit"
                  cost={d?.practice ? 'Practice. It counts nowhere.' : line ? 'You lose the coins from this run.' : 'This run is not scored.'}
                  onQuit={() => soloRef.current?.leave()}
                  onAsk={ask}
                />}
              </>
            ) : null}
          </>
        ) : null}

        {lesson ? <CoachMark coach={lesson.coach} state={lesson.state} stage={stageRef} onPlay={() => taught(asked.current ?? 'kit')} onSkip={() => taught(asked.current)} /> : null}

        {result && d ? (
          <div className="lb-over" data-result={all ? 'all' : 'some'} data-kind={d.kind}>
            <p className="lb-verdict">{all ? (line ? 'Home' : 'All five') : d.caught === 0 ? 'It left' : 'Stranded'}</p>
            {line ? (
              <>
                <p className="lb-place">{all ? 'You rode the whole line.' : `${d.at}, stop ${d.caught + 1} of ${d.stops}`}</p>
                <LineStrip at={d.caught} best={Math.max(gear.reach, d.caught)} />
                <p className="lb-score lb-score--coins">
                  <span className="lb-coin" aria-hidden="true" />
                  {`+${many(d.earned)}`}
                  <span className="ac-sr"> coins</span>
                </p>
                {phase === 'over' && !d.unsent && !d.problem ? <Shelf gear={gear} busy={buying} onBuy={(id) => void buy(id)} /> : <p className="lb-place">{phase === 'sending' ? 'Counting it up…' : d.problem}</p>}
                {oops ? <p className="lb-place" role="alert">{oops}</p> : null}
              </>
            ) : (
              <>
                <p className="lb-score">
                  {many(d.done?.score ?? d.score)}
                  {best ? <em>{d.done?.before === null ? 'First score' : 'New best'}</em> : null}
                  {d.lost ? <small>{many(d.lost)} left without you</small> : null}
                </p>
                {/* One line, always there, so nothing under it moves when the answer lands. */}
                <p className="lb-place">
                  {d.practice ? 'Practice. It counts nowhere.' : d.done?.place ? `${ordinal(d.done.place)} of ${many(d.done.of)} today` : phase === 'sending' ? 'Counting it up…' : d.problem || (d.done && d.done.score === 0 ? 'Catch one bus to get on the board.' : 'Counted.')}
                </p>
                <dl className="lb-stats">
                  <div>
                    <dt>Buses</dt>
                    <dd>{d.caught}</dd>
                  </div>
                  <div>
                    <dt>Floored</dt>
                    <dd>{d.floored}</dd>
                  </div>
                  <div>
                    <dt>Best outburst</dt>
                    <dd>{d.worst}</dd>
                  </div>
                </dl>
              </>
            )}
            {d.unsent ? (
              <button type="button" className="ac-btn" onClick={() => void soloRef.current?.finish()}>
                Send it again
              </button>
            ) : null}
            <div className="lb-keys">
              <button type="button" className={d.unsent ? 'ac-btn ac-btn--quiet' : 'ac-btn'} disabled={phase === 'sending' || buying !== null} onClick={() => start(d.kind)}>
                Again
              </button>
              <button type="button" className="ac-btn ac-btn--quiet" disabled={phase === 'sending'} onClick={() => soloRef.current?.leave()}>
                Done
              </button>
            </div>
            <NextGame after="bus" />
            {d.practice ? (
              <p className="lb-foot">
                <SignInLink className="ac-link" /> {line ? 'to keep what you earn.' : "to get on today's board."}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {live ? null : (
        <div className="lb-lobby">
          {mode === 'shut' ? (
            <>
              <Notice>Last Bus isn&apos;t open here yet.</Notice>
              <Link className="ac-btn ac-btn--quiet" href="/arcade">
                Back to the arcade
              </Link>
            </>
          ) : (
            <>
              {d?.problem ? <Notice tone="bad">{d.problem}</Notice> : null}
              {home.error ? <Notice tone="bad">{home.error}</Notice> : null}
              <button type="button" className="ac-btn lb-play" disabled={mode === 'wait' || phase === 'dealing' || !drawn} onClick={() => start(beat ? 'plain' : 'kit')}>
                {phase === 'dealing' ? 'Here it comes…' : beat ? "Play today's run" : 'Play'}
              </button>
              {mode === 'scored' || mode === 'practice' ? (
                <div className="lb-far">
                  <LineStrip at={gear.reach} best={gear.reach} />
                  <p>{gear.reach === 0 ? 'Twelve stops to get home.' : gear.reach >= bus.LINE.length ? 'You made it home.' : `Furthest: ${(bus.LINE[gear.reach - 1] as bus.Stop).name}`}</p>
                </div>
              ) : null}
              {mode === 'scored' || (mode === 'practice' && mine) ? <Shelf gear={gear} busy={buying} onBuy={(id) => void buy(id)} /> : null}
              {oops ? <Notice tone="bad">{oops}</Notice> : null}
              {mode === 'scored' && standing ? (
                <section className="lb-board" aria-label="Today's best">
                  <h2>
                    {"Today's run"}
                    {standing.best !== null ? <span>Your best {many(standing.best)}</span> : null}
                  </h2>
                  <p>Five stops, no upgrades. The whole campus gets the same one.</p>
                  {standing.top.length ? (
                    <ol>
                      {standing.top.map((r) => (
                        <li key={r.player.handle} {...(r.you ? { 'data-you': '' } : {})}>
                          <b>{r.place}</b>
                          <Avatar card={r.player} size={32} />
                          <span>{r.you ? 'You' : `@${r.player.handle}`}</span>
                          <strong>{many(r.score)}</strong>
                        </li>
                      ))}
                    </ol>
                  ) : null}
                  <button type="button" className="ac-btn ac-btn--quiet" disabled={phase === 'dealing' || !drawn} onClick={() => start(beat ? 'kit' : 'plain')}>
                    {beat ? 'Play the line' : standing.today === null ? "Play today's run" : `Beat your ${many(standing.today)}`}
                  </button>
                </section>
              ) : null}
              {mode === 'practice' && !player ? (
                <p className="lb-foot">
                  This is practice. <SignInLink className="ac-link" /> to keep what you earn.
                </p>
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  );
}
