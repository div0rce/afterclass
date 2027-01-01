'use client';

// apps/web — the Fat Sandwich room (docs/SANDWICH.md): the lobby, a run and its result, on one page. The
// counter is drawn by `sandwich-scene` and the run is kept by `run-client`; this file is the screen around
// them. While a run is on, the clock and the counts are written straight to the page every frame.
//
// One thumb: a tap on the counter drops the food, and the keys under it throw grease and use a prize.
// Keyboard: Space drops, G throws, 1 2 3 use a prize. A visitor's runs are practice; a signed-in student's
// are scored by the server, and climb the month's ladder of cooks.
import './sandwich.css';
import { useEffect, useRef, useState, type MouseEvent, type PointerEvent as ReactPointerEvent, type ReactElement, type SyntheticEvent } from 'react';
import Link from 'next/link';
import * as sw from '@quad/sandwich';
import type { runs } from '@quad/core';
import { useApi } from './api';
import { buzz, feel, playNotes, type Note } from './feed-juice';
import { Practice } from './first-play';
import { CoachMark, ReplayKey, useFirstPlay } from './first-play-ui';
import { QuitKey, useInPlay } from './in-play';
import { Avatar } from './pixels';
import { usePlayer } from './player';
import { Solo, type RunPhase } from './run-client';
import { LESSON } from './sandwich-lesson';
import { BUN_SIZE, builtSize, createKitchen, drawBuilt, drawBun, faceOf, loadFood, type Kitchen } from './sandwich-scene';
import { ordinal } from './social';
import { Notice, SignInLink, roomStyle } from './ui';

/** The moment of the lobby's run shown to a player who asked for less motion. */
const HELD_TICKS = 21 * sw.TPS;
/** How long the finished counter is left to be looked at, top buns and all. */
const LOOK_MS = 1_500;
const WORD: Readonly<Record<sw.Prize, string>> = { press: 'Press', giant: 'Giant', rush: 'Rush' };
const LAST = sw.COOKS.length - 1;
const cookName = (rung: number): string => sw.COOKS[Math.max(0, Math.min(LAST, rung))] as string;
const SEATS = [0, 1] as const;

/** What a sandwich says when something happens to it. */
export function saidOf({ t, n }: sw.Fx): string {
  switch (t) {
    case 'clean': return n > 1 ? `${n} in a row` : 'Dead center';
    case 'soaked': return 'Soaked up';
    case 'earned': return 'Prize!';
    case 'squash': return 'Squashed';
    case 'giant': return 'Giant!';
    case 'rush': return 'Rush! Clean counts 2';
    case 'miss': return 'Missed';
    case 'slip': return 'Slipped!';
    case 'splat': return 'Greased!';
    case 'blocked': return 'Blocked';
    case 'fell': return 'Timber!';
    default: return '';
  }
}

const note = (from: number, at: number, lasts: number, wave: OscillatorType, gain: number, to?: number): Note => ({ from, at, for: lasts, wave, gain, ...(to === undefined ? {} : { to }) });
/** A run climbs a scale: each clean drop in a row is a step higher. */
const SCALE = [440, 494, 554, 659, 740, 880, 988, 1109, 1319, 1480, 1760];
function soundsOf({ t, n }: sw.Fx): readonly Note[] {
  switch (t) {
    case 'clean': {
      const f = SCALE[Math.min(SCALE.length, n) - 1] ?? 440;
      return [note(f, 0, 0.1, 'triangle', 0.1), note(f * 1.5, 0.06, 0.16, 'triangle', 0.08), note(110, 0, 0.08, 'sine', 0.12, 60)];
    }
    case 'land': return [note(150, 0, 0.09, 'triangle', 0.12, 60)];
    case 'squash': return [note(90, 0, 0.25, 'sine', 0.2, 40), note(1200, 0.1, 0.3, 'sawtooth', 0.012, 500)];
    case 'earned': case 'giant': case 'rush': return [523, 659, 784, 1047].map((f, i) => note(f, i * 0.07, 0.14, 'triangle', 0.08));
    case 'miss': return [note(240, 0, 0.22, 'triangle', 0.08, 80)];
    case 'slip': case 'splat': return [note(700, 0, 0.2, 'sawtooth', 0.035, 120)];
    case 'fell': return [0, 1, 2, 3].map((i) => note(190 - i * 30, i * 0.07, 0.12, 'triangle', 0.1, 50));
    case 'blocked': return [note(700, 0, 0.12, 'square', 0.03, 500)];
    case 'throw': return [note(300, 0, 0.2, 'triangle', 0.06, 900)];
    default: return [];
  }
}

interface Shown {
  readonly phase: RunPhase;
  readonly practice: boolean;
  readonly rung: number;
  readonly done: runs.RunDone | null;
  readonly problem: string;
  readonly unsent: boolean;
  /** Layers on each sandwich at the bell, and the longest run of clean drops. */
  readonly counts: readonly [number, number];
  readonly run: number;
}

/** How a finished run stands against the best before it, in words: what the next one has to do. */
export function nearOf(score: number, before: number | null): string {
  if (before === null) return 'Your first one';
  if (score > before) return `New best, by ${score - before}`;
  return score === before ? 'Your best, again' : `${before - score} short of your best`;
}

/** Two computers stacking against each other, for the counter behind the lobby. It starts over when it ends. */
function attract(): (now: number) => sw.State {
  let seed = 7;
  let state = sw.start(seed, 3, true);
  let last: number | null = null;
  let owed = 0;
  let rest = 0;
  return (now) => {
    // A tab left in the background comes back to where it was, not to a minute of catching up.
    owed += last === null ? 0 : Math.min(100, Math.max(0, now - last));
    last = now;
    for (; owed >= 1000 / sw.TPS; owed -= 1000 / sw.TPS) {
      if (!sw.over(state)) sw.step(state);
      else if ((rest += 1) > 3 * sw.TPS) {
        seed += 1;
        rest = 0;
        state = sw.start(seed, 3, true);
      }
    }
    return state;
  };
}

/** The month's sandwich: a layer for each cook beaten. */
function Built({ beaten }: { readonly beaten: number }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false;
    loadFood()
      .then((food) => {
        const g = ref.current?.getContext('2d');
        if (!gone && g) drawBuilt(g, food, beaten);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [beaten]);
  const [width, height] = builtSize(beaten);
  return <canvas ref={ref} className="fat-built" width={width} height={height} aria-hidden="true" />;
}

export function SandwichRoom({ open }: { readonly open: boolean }): ReactElement {
  const { player } = usePlayer();
  const home = useApi<runs.RunHome>(open && player ? '/api/v1/runs/sandwich' : null);
  // Who can play what: nobody (not open), a visitor (practice), or a student (for the board).
  const mode: 'wait' | 'shut' | 'practice' | 'scored' =
    !open ? 'shut' : player === undefined ? 'wait' : player === null ? 'practice' : home.data === undefined ? 'wait' : home.data ? (home.data.open ? 'scored' : 'shut') : 'practice';

  const [d, setD] = useState<Shown | null>(null);
  const [drawn, setDrawn] = useState(true);
  const [lesson, setLesson] = useState<Practice<sw.State> | null>(null);
  const [, redraw] = useState(0);
  const first = useFirstPlay(LESSON, mode === 'practice' || mode === 'scored');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const buns = useRef<[HTMLCanvasElement | null, HTMLCanvasElement | null]>([null, null]);
  const numbers = useRef<[HTMLElement | null, HTMLElement | null]>([null, null]);
  const says = useRef<[HTMLElement | null, HTMLElement | null]>([null, null]);
  const clockRef = useRef<HTMLParagraphElement>(null);
  const bigRef = useRef<HTMLParagraphElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const kitchenRef = useRef<Kitchen | null>(null);
  const soloRef = useRef<Solo<sw.State> | null>(null);
  const lessonRef = useRef<Practice<sw.State> | null>(null);
  const counts = useRef(false);
  const reload = useRef(home.reload);
  const best = useRef<number | null>(null);
  /** How far a visitor has climbed on this visit. */
  const [climbed, setClimbed] = useState(0);
  const climbedRef = useRef(0);

  useEffect(() => {
    counts.current = mode === 'scored';
    reload.current = home.reload;
    lessonRef.current = lesson;
    climbedRef.current = climbed;
  });

  const phase: RunPhase = d?.phase ?? 'idle';
  const running = phase === 'playing';
  const live = lesson !== null || running || phase === 'sending' || phase === 'over';
  useInPlay(lesson !== null || running || phase === 'dealing' || phase === 'sending');

  // A game being played is the one thing on the glass: whichever run that is, this is its state now.
  const act = (nums: readonly number[]): boolean => (lessonRef.current ?? soloRef.current)?.act(nums) ?? false;

  const onEvent = useRef<(fx: sw.Fx) => void>(() => undefined);
  useEffect(() => {
    onEvent.current = (fx) => {
      // The lobby's counter makes no noise and says nothing.
      if (!lessonRef.current && !soloRef.current?.state) return;
      const mine = fx.seat === 0;
      const el = says.current[fx.seat];
      const word = saidOf(fx);
      if (el && word) {
        el.textContent = word;
        el.dataset['tone'] = fx.t === 'miss' || fx.t === 'slip' || fx.t === 'fell' || fx.t === 'splat' ? 'bad' : 'good';
        el.getAnimations().forEach((a) => a.cancel());
        el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none', offset: 0.12 }, { opacity: 1, transform: 'none', offset: 0.8 }, { opacity: 0, transform: 'none' }], { duration: 1_100 });
      }
      const notes = soundsOf(fx);
      playNotes(mine ? notes : notes.map((one) => ({ ...one, gain: one.gain * 0.27 })));
      if (!mine) return;
      if (fx.t === 'clean') buzz('tap');
      else if (fx.t === 'earned' || fx.t === 'squash') buzz('right');
      else if (fx.t === 'splat' || fx.t === 'slip' || fx.t === 'fell') buzz('wrong');
    };
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let gone = false;
    let kitchen: Kitchen | null = null;
    loadFood()
      .then((food) => {
        if (gone) return;
        kitchen = createKitchen(canvas, food, { reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches, onEvent: (fx) => onEvent.current(fx) });
        kitchenRef.current = kitchen;
        canvas.dataset['drawn'] = '';
      })
      .catch(() => {
        if (!gone) setDrawn(false);
      });
    return () => {
      gone = true;
      kitchenRef.current = null;
      kitchen?.dispose();
    };
  }, []);

  useEffect(() => {
    let was: RunPhase = 'idle';
    const solo: Solo<sw.State> = new Solo(sw.RULES, {
      counts: () => counts.current,
      rung: () => Math.min(LAST, climbedRef.current),
      onChange: () => {
        const s = solo.state;
        const ended = solo.phase === 'over' && was !== 'over';
        was = solo.phase;
        if (ended) {
          reload.current();
          if (solo.practice && s && sw.beaten(s)) setClimbed((n) => Math.max(n, solo.rung + 1));
        }
        setD({ phase: solo.phase, practice: solo.practice, rung: solo.rung, done: solo.done, problem: solo.problem, unsent: solo.unsent, counts: s ? [sw.count(s.sides[0]), sw.count(s.sides[1])] : [0, 0], run: s?.sides[0].best ?? 0 });
      },
    });
    soloRef.current = solo;
    const away = (): void => solo.hold(document.hidden);
    document.addEventListener('visibilitychange', away);
    return () => {
      document.removeEventListener('visibilitychange', away);
      solo.close();
      soloRef.current = null;
    };
  }, []);

  // Every frame: step the run, draw the counter, write the numbers.
  useEffect(() => {
    let raf = 0;
    const demo = attract();
    // Asked for less motion, the counter behind the lobby is one moment of that run, held.
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let held: sw.State | null = null;
    if (still) for (let t = 0; t <= HELD_TICKS; t += 1) held = demo((t * 1000) / sw.TPS);
    let was: sw.State | null = null;
    let passed = false;
    let bell = 0;
    const write = (el: HTMLElement | null, text: string): boolean => {
      if (!el || el.textContent === text) return false;
      el.textContent = text;
      return true;
    };
    const mark = (el: HTMLElement | null, name: string, value: string): void => {
      if (el && el.dataset[name] !== value) el.dataset[name] = value;
    };
    const big = (text: string): void => {
      const el = bigRef.current;
      if (!el) return;
      el.textContent = text;
      el.getAnimations().forEach((a) => a.cancel());
      el.animate([{ opacity: 0, transform: 'scale(1.4)' }, { opacity: 1, transform: 'none', offset: 0.14 }, { opacity: 1, transform: 'none', offset: 0.8 }, { opacity: 0, transform: 'none' }], { duration: 1_400, easing: 'ease-out' });
    };
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const solo = soloRef.current;
      const teach = lessonRef.current;
      const run = teach ? teach.frame(now) : solo?.state ? solo.frame(now) : null;
      const state = run ?? held ?? demo(now);
      kitchenRef.current?.frame(state, now);
      if (!run) {
        was = null;
        return;
      }
      if (run !== was) {
        was = run;
        passed = false;
        bell = 0;
        write(clockRef.current, '');
      }
      for (const i of SEATS) {
        const n = sw.count(run.sides[i]);
        if (write(numbers.current[i], String(n))) numbers.current[i]?.animate([{ transform: 'scale(1.3)' }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
        const g = buns.current[i]?.getContext('2d');
        if (g) drawBun(g, faceOf(run, i), now, still);
      }
      const left = Math.max(0, Math.ceil(run.left));
      const me = run.sides[0];
      write(clockRef.current, String(left));
      mark(stageRef.current, 'tempo', left <= 10 && left > 0 ? 'late' : '');
      if (!teach && !passed && best.current !== null && sw.count(me) > best.current && !sw.over(run)) {
        passed = true;
        feel('mark');
        big('New best');
      }
      if (sw.over(run) && !bell) {
        bell = now;
        big('Time');
        playNotes([note(440, 0, 0.2, 'triangle', 0.12), note(330, 0.22, 0.35, 'triangle', 0.12)]);
      }
      // What came of it waits until the two sandwiches have been looked at.
      mark(stageRef.current, 'bell', !bell ? '' : now - bell < LOOK_MS ? 'ringing' : 'rung');
      const dock = dockRef.current;
      if (dock) {
        const { has, need } = sw.toPrize(me.streak);
        mark(dock, 'grease', String(me.grease));
        mark(dock, 'prize', me.prizes ? 'yes' : 'no');
        mark(dock, 'run', `${has}/${need}`);
        for (const key of dock.querySelectorAll<HTMLButtonElement>('button[data-use]')) {
          const off = key.dataset['use'] === 'throw' ? me.grease === 0 || sw.over(run) : !sw.canUse(run, 0, key.dataset['use'] as sw.Prize);
          if (key.disabled !== off) key.disabled = off;
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const lay = (e: ReactPointerEvent): void => {
    e.preventDefault();
    act(sw.DROP);
  };
  // A key answers the moment it is touched: a throw is timed like a drop is. Pressed with a keyboard or a
  // screen reader it gets a click and no pointer.
  function use(e: SyntheticEvent<HTMLButtonElement>): void {
    if (e.type === 'click' && (e as MouseEvent<HTMLButtonElement>).detail !== 0) return;
    e.preventDefault();
    const what = e.currentTarget.dataset['use'];
    act(what === 'throw' ? sw.TOSS : sw.useOf(what as sw.Prize));
  }

  // On a phone a drag in from the screen's edge goes back a page. Not from the counter, mid-run.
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
    const onKey = (e: KeyboardEvent): void => {
      const on = lessonRef.current !== null || soloRef.current?.phase === 'playing';
      if (!on || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      const prize = sw.PRIZES[Number(e.key) - 1];
      const nums = (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) || e.key === 'ArrowDown' ? sw.DROP : e.key.toLowerCase() === 'g' ? sw.TOSS : prize ? sw.useOf(prize) : null;
      if (!nums) return;
      e.preventDefault();
      act(nums);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function start(): void {
    setLesson(null);
    first.seen();
    best.current = home.data?.best ?? null;
    // Space drops from the first moment, so it must not still be on the key that began the run.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    void soloRef.current?.play();
  }
  function teach(): void {
    setLesson(new Practice(sw.RULES, LESSON, () => redraw((n) => n + 1)));
  }
  function unteach(): void {
    first.seen();
    setLesson(null);
  }
  const play = (): void => (first.due ? teach() : start());

  const beaten = mode === 'scored' ? (home.data?.rung ?? 0) : climbed;
  const up = Math.min(LAST, beaten);
  const facing = lesson ? 0 : (d?.rung ?? 0);
  const result = !lesson && (phase === 'over' || phase === 'sending');
  const [mine, theirs] = d?.counts ?? [0, 0];
  const won = mine > theirs;
  const next = d ? (won ? (d.rung < LAST ? `${cookName(d.rung + 1)} is next` : 'You beat the whole truck') : `${theirs - mine + 1} more beats ${cookName(d.rung)}`) : '';

  return (
    <div className="fat" style={roomStyle('sandwich')} {...(live ? { 'data-live': '' } : {})}>
      <title>Fat Sandwich · Afterclass</title>
      <p className="ac-sr" role="status">
        {result ? `${won ? 'You win' : mine === theirs ? 'Dead even' : 'You lose'}, ${mine} to ${theirs}. ${next}.` : ''}
      </p>
      <div className="fat-stage" ref={stageRef}>
        <div className="fat-view" data-teach="counter" data-look={live ? undefined : 'live'}>
          {/* Drawn in whole cells, so it runs a little past the screen's edge. */}
          <canvas className="fat-canvas" data-layout="free" ref={canvasRef} onPointerDown={live && !result ? lay : undefined} aria-hidden="true" />
        </div>
        {drawn ? null : <p className="fat-blank">This device can&apos;t draw the counter.</p>}

        {live ? (
          <>
            <div className="fat-top">
              {SEATS.map((i) => (
                <div key={i} className="fat-plate" data-seat={i}>
                  <p>
                    <canvas
                      className="fat-bun"
                      width={BUN_SIZE[0]}
                      height={BUN_SIZE[1]}
                      aria-hidden="true"
                      ref={(el) => {
                        buns.current[i] = el;
                      }}
                    />
                    <b
                      ref={(el) => {
                        numbers.current[i] = el;
                      }}
                    />
                    <small>{i === 0 ? 'You' : cookName(facing)}</small>
                  </p>
                  <em
                    aria-hidden="true"
                    ref={(el) => {
                      says.current[i] = el;
                    }}
                  />
                </div>
              ))}
              <p className="fat-clock" role="timer" ref={clockRef} />
            </div>
            {result ? null : <p className="fat-big" aria-hidden="true" ref={bigRef} />}
            <div className="fat-dock" ref={dockRef} {...(result ? { inert: true } : {})}>
              <p className="fat-run" aria-hidden="true">
                {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                  <i key={i} />
                ))}
                <span>in a row wins a prize</span>
              </p>
              <div className="fat-prizes" data-teach="prizes">
                {sw.PRIZES.map((what) => (
                  <button key={what} type="button" data-use={what} disabled onPointerDown={use} onClick={use}>
                    {WORD[what]}
                  </button>
                ))}
              </div>
              <button type="button" className="fat-grease" data-use="throw" data-teach="throw" disabled onPointerDown={use} onClick={use}>
                Throw grease
                <span aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              </button>
              {running && !lesson ? <QuitKey className="fat-quit" cost="This run is not scored." onQuit={() => soloRef.current?.leave()} onAsk={(asking) => soloRef.current?.hold(asking)} /> : null}
            </div>
            {lesson ? <CoachMark coach={lesson.coach} state={lesson.state} stage={stageRef} onPlay={start} onSkip={unteach} /> : null}
          </>
        ) : (
          <>
            <div className="fat-title">
              <h1>Fat Sandwich</h1>
              <p>Stack it higher than the cook.</p>
            </div>
            {mode === 'practice' || mode === 'scored' ? <ReplayKey title="How to play" onReplay={teach} /> : null}
          </>
        )}

        {result && d ? (
          <div className="fat-over" data-result={won ? 'won' : mine === theirs ? 'even' : 'lost'}>
            <p className="fat-verdict">{won ? 'You win' : mine === theirs ? 'Dead even' : 'Lost lunch'}</p>
            <p className="fat-score">
              {mine}
              <small>to {theirs}</small>
            </p>
            {/* One line each, always there, so nothing under them moves when the answer lands. */}
            <p className="fat-near">{d.practice ? 'Practice. It counts nowhere.' : d.done ? nearOf(d.done.score, d.done.before) : phase === 'sending' ? 'Counting the layers…' : d.problem}</p>
            <p className="fat-place">{d.done?.place ? `${ordinal(d.done.place)} of ${d.done.of.toLocaleString('en-US')} today` : ''}</p>
            <div className="fat-next">
              <Built beaten={won ? Math.max(beaten, d.rung + 1) : beaten} />
              <p>
                <b>{next}</b>
                <small>Best run: {d.run} clean</small>
              </p>
            </div>
            {d.unsent ? (
              <button type="button" className="ac-btn" onClick={() => void soloRef.current?.finish()}>
                Send it again
              </button>
            ) : null}
            <div className="fat-keys">
              <button type="button" className={d.unsent ? 'ac-btn ac-btn--quiet' : 'ac-btn'} disabled={phase === 'sending'} onClick={start}>
                {won && d.rung < LAST ? 'Next cook' : 'Again'}
              </button>
              <button type="button" className="ac-btn ac-btn--quiet" disabled={phase === 'sending'} onClick={() => soloRef.current?.leave()}>
                Done
              </button>
            </div>
            {d.practice ? (
              <p className="fat-foot">
                <SignInLink className="ac-link" /> to get on today&apos;s board.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {live ? null : (
        <div className="fat-lobby">
          {mode === 'shut' ? (
            <>
              <Notice>Fat Sandwich isn&apos;t open here yet.</Notice>
              <Link className="ac-btn ac-btn--quiet" href="/arcade">
                Back to the arcade
              </Link>
            </>
          ) : (
            <>
              {d?.problem ? <Notice tone="bad">{d.problem}</Notice> : null}
              {home.error ? <Notice tone="bad">{home.error}</Notice> : null}
              <button type="button" className="ac-btn fat-play" disabled={mode === 'wait' || phase === 'dealing' || !drawn} onClick={play}>
                {phase === 'dealing' ? 'Order up…' : 'Play'}
              </button>
              <section className="fat-month" aria-label="This month">
                <Built beaten={beaten} />
                <div>
                  <h2>{beaten > LAST ? 'You beat them all' : `Beat ${cookName(up)}`}</h2>
                  <p>{beaten > LAST ? 'New cooks next month.' : `${beaten} of ${sw.COOKS.length} cooks beaten this month`}</p>
                </div>
              </section>
              {mode === 'scored' && home.data ? (
                <section className="fat-board" aria-label="Today's best">
                  <h2>
                    Today
                    {home.data.best !== null ? <span>Your best {home.data.best}</span> : null}
                  </h2>
                  {home.data.top.length ? (
                    <ol>
                      {home.data.top.map((r) => (
                        <li key={r.player.handle} {...(r.you ? { 'data-you': '' } : {})}>
                          <b>{r.place}</b>
                          <Avatar card={r.player} size={32} />
                          <span>{r.you ? 'You' : `@${r.player.handle}`}</span>
                          <strong>{r.score}</strong>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p>Nobody has stacked one yet today.</p>
                  )}
                </section>
              ) : null}
              {mode === 'practice' && !player ? (
                <p className="fat-foot">
                  This is practice. <SignInLink className="ac-link" /> to get on today&apos;s board.
                </p>
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  );
}
