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
import { buzz, feel, playNotes } from './feed-juice';
import { Practice } from './first-play';
import { CoachMark, ReplayKey, useFirstPlay } from './first-play-ui';
import { QuitKey, useInPlay } from './in-play';
import { Avatar } from './pixels';
import { NextGame } from './next-game';
import { usePlayer } from './player';
import { Solo, dayHere, type RunPhase } from './run-client';
import { LESSON } from './sandwich-lesson';
import { BELL, HELD_TICKS, LOOK_MS, WORD, attract, badNews, cookName, faint, feltOf, monthOf, saidOf, soundsOf, todays, verdictOf } from './sandwich-round';
import { BUN_SIZE, builtSize, createKitchen, drawBuilt, drawBun, faceOf, loadFood, type Kitchen } from './sandwich-scene';
import { ordinal } from './social';
import { Notice, SignInLink, roomStyle } from './ui';

const SEATS = [0, 1] as const;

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

/** The month's sandwich: a layer for each cook beaten. */
function Built({ beaten }: { readonly beaten: number }): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false;
    loadFood()
      .then((food) => {
        const canvas = ref.current;
        const g = canvas?.getContext('2d');
        if (gone || !canvas || !g) return;
        drawBuilt(g, food, beaten);
        canvas.dataset['drawn'] = '';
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
  /** The quit question is up. Coming back to the tab must not start the clock behind it. */
  const asking = useRef(false);
  const ask = (open: boolean): void => {
    asking.current = open;
    soloRef.current?.hold(open || document.hidden);
  };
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
  // In the first play the browser's back does what its Skip does.
  useInPlay(lesson !== null || running || phase === 'dealing' || phase === 'sending', () => lessonRef.current && unteach());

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
        el.dataset['tone'] = badNews(fx) ? 'bad' : 'good';
        el.getAnimations().forEach((a) => a.cancel());
        el.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none', offset: 0.12 }, { opacity: 1, transform: 'none', offset: 0.8 }, { opacity: 0, transform: 'none' }], { duration: 1_100 });
      }
      const notes = soundsOf(fx);
      playNotes(mine ? notes : faint(notes));
      if (!mine) return;
      const felt = feltOf(fx);
      if (felt) buzz(felt);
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
      rung: () => Math.min(sw.RUNGS - 1, climbedRef.current),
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
    const away = (): void => solo.hold(document.hidden || asking.current);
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
        if (!teach && run.special) big(sw.SPECIALS[run.special].name);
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
        playNotes(BELL);
      }
      // What came of it waits until the two sandwiches have been looked at.
      mark(stageRef.current, 'bell', !bell ? '' : now - bell < LOOK_MS ? 'ringing' : 'rung');
      const dock = dockRef.current;
      if (dock) {
        const { has, need } = sw.toPrize(me);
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
  const facing = lesson ? 0 : (d?.rung ?? 0);
  const result = !lesson && (phase === 'over' || phase === 'sending');
  const [mine, theirs] = d?.counts ?? [0, 0];
  const end = d ? verdictOf({ ...d, sending: phase === 'sending' }) : null;
  const won = end?.how === 'won';
  const month = monthOf(beaten);
  const special = mode === 'practice' || mode === 'scored' ? todays(home.data?.day ?? dayHere()) : null;

  return (
    <div className="fat" style={roomStyle('sandwich')} {...(live ? { 'data-live': '' } : {})}>
      <title>Fat Sandwich · Afterclass</title>
      <p className="ac-sr" role="status">
        {result && end ? `${end.title}, ${mine} to ${theirs}. ${end.next}.` : ''}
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
              {running && !lesson ? <QuitKey className="fat-quit" cost="This run is not scored." onQuit={() => soloRef.current?.leave()} onAsk={ask} /> : null}
            </div>
            {lesson ? <CoachMark coach={lesson.coach} state={lesson.state} stage={stageRef} onPlay={start} onSkip={unteach} /> : null}
          </>
        ) : (
          <>
            <div className="fat-title">
              <h1>Fat Sandwich</h1>
              {special ? (
                <p className="fat-special">
                  Today: {special.name}
                  <small>{special.line}</small>
                </p>
              ) : (
                <p>Stack it higher than the cook.</p>
              )}
            </div>
            {mode === 'practice' || mode === 'scored' ? <ReplayKey title="How to play" onReplay={teach} /> : null}
          </>
        )}

        {result && d && end ? (
          <div className="fat-over" data-result={end.how}>
            <p className="fat-verdict">{end.title}</p>
            <p className="fat-score">
              {mine}
              <small>to {theirs}</small>
            </p>
            {/* One line each, always there, so nothing under them moves when the answer lands. */}
            <p className="fat-near">{end.near}</p>
            <p className="fat-place">{d.done?.place ? `${ordinal(d.done.place)} of ${d.done.of.toLocaleString('en-US')} today` : ''}</p>
            <div className="fat-next">
              <Built beaten={won ? Math.max(beaten, d.rung + 1) : beaten} />
              <p>
                <b>{end.next}</b>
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
                {end.key}
              </button>
              <button type="button" className="ac-btn ac-btn--quiet" disabled={phase === 'sending'} onClick={() => soloRef.current?.leave()}>
                Done
              </button>
            </div>
            <NextGame after="sandwich" />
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
                  <h2>{month.title}</h2>
                  <p>{month.line}</p>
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
