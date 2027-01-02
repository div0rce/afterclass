'use client';

// apps/web — the Eyes Down room (docs/EYES_DOWN.md): the lobby, an exam and the marks, on one page.
// The hall is drawn by `exam-scene` and the run is kept by `run-client`; this file is the screen
// around them: the paper, the thing in your hand, and who is looking. React renders when the question,
// the exam or the run's phase changes. Everything that moves is written straight to the page.
//
// There is no rules page: each exam says one line, on the thing to hold (docs/EYES_DOWN.md §5).
// Keyboard: Space holds the item this question wants, A and S the left and the right one, the arrows
// move the phone, 1 to 8 answer, Q W E ask a classmate, Enter goes on.
import './exam.css';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { exam, runs } from '@quad/core';
import { useApi } from './api';
import type { HallScene } from './exam-scene';
import { feel, play } from './feed-juice';
import { QuitKey, useInPlay } from './in-play';
import { Avatar } from './pixels';
import { usePlayer } from './player';
import { Solo } from './run-client';
import { ordinal } from './social';
import { Notice, SignInLink, roomStyle } from './ui';

const { DO, ITEMS } = exam;
/** A campus with no color on file, and a visitor with no campus. */
const ANY_CAMPUS = '#2743ff';
/** Where the lobby's exam is held for a player who asked for less motion. */
const HELD_TICKS = 330;

const NAME: Readonly<Record<exam.ExamId, string>> = { quiz: 'Quiz', midterm: 'Midterm', second: 'Midterm 2', final: 'Final' };
/** What this exam brings, said before it starts. */
const BRINGS: Readonly<Record<exam.ExamId, string>> = {
  quiz: 'You brought a calculator.',
  midterm: 'You brought a cheat sheet.',
  second: 'You brought both. Use one at a time.',
  final: 'You brought your phone.',
};
const THING: Readonly<Record<exam.Item, string>> = { calc: 'Calculator', sheet: 'Cheat sheet', phone: 'Phone' };
/** What the key says until it has worked once in this exam. */
const TEACH: Readonly<Record<exam.ExamId, string>> = {
  quiz: 'Hold to cheat',
  midterm: 'Hold. Hide it from every cone',
  second: 'Hold to cheat',
  final: 'Hold, drag to the box, keep still',
};
const WHO: Readonly<Record<exam.WatcherKind, string>> = { prof: 'The professor', ta: 'A TA', snitch: 'The student beside you' };

const clock = (ticks: number): string => {
  const s = Math.max(0, Math.ceil(ticks / runs.TPS));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
/** What a caught player had in their hand. */
const holding = (s: exam.State): exam.Item => ITEMS.find((i) => exam.isOut(s, i)) ?? (exam.levelOf(s).items[0] as exam.Item);
export const caughtLine = (s: exam.State): string => `${WHO[s.by ?? 'prof']} saw your ${THING[holding(s)].toLowerCase()}.`;

/** What React shows of a run. Copied off it when one of these changes, and not before. */
interface View {
  readonly run: Solo<exam.State>['phase'];
  readonly practice: boolean;
  readonly done: runs.RunDone | null;
  readonly problem: string;
  readonly unsent: boolean;
  readonly score: number;
  readonly exam: number;
  readonly phase: exam.Phase;
  readonly question: exam.Question | null;
  readonly marks: readonly exam.Mark[];
  readonly grades: readonly exam.Grade[];
  readonly cheated: number;
  readonly caught: string;
  /** The mark has been up long enough to be tapped past. */
  readonly seen: boolean;
  /** Favors left with each classmate in front. */
  readonly favors: readonly number[];
}

function look(solo: Solo<exam.State>): { readonly key: string; readonly view: View } {
  const s = solo.state;
  const seen = s?.phase === 'graded' && exam.GRADED - s.wait >= exam.SEEN_GRADE;
  const favors = s?.friends.map((f) => f.left) ?? [];
  return {
    key: [solo.phase, solo.problem, solo.done?.place, s?.exam, s?.phase, s?.marks.length, seen, favors].join('|'),
    view: {
      run: solo.phase, practice: solo.practice, done: solo.done, problem: solo.problem, unsent: solo.unsent, score: solo.score,
      exam: s?.exam ?? 1, phase: s?.phase ?? 'ready', question: s ? exam.current(s) : null, marks: s ? [...s.marks] : [], grades: s ? [...s.grades] : [],
      cheated: s?.cheated ?? 0, caught: s?.by ? caughtLine(s) : '', seen, favors,
    },
  };
}

/** Somebody else's exam, for the hall behind the lobby. It starts over when it ends. */
function attract(): (now: number) => exam.State {
  let round = 1;
  let s = exam.start(round);
  let last: number | null = null;
  let owed = 0;
  return (now) => {
    owed += last === null ? 0 : Math.min(250, now - last);
    last = now;
    for (; owed >= runs.TICK_MS; owed -= runs.TICK_MS) {
      const did = exam.bot(s);
      if (did) exam.touch(s, did);
      exam.step(s);
      if (exam.RULES.over(s)) s = exam.start((round += 1));
    }
    return s;
  };
}

// ---- What is in your hand, as plain shapes ------------------------------------------------------------

const Ink = '#0b0d1c';
function Thing({ item }: { readonly item: exam.Item }): ReactElement {
  if (item === 'calc')
    return (
      <svg className="ex-thing" viewBox="0 0 72 100" aria-hidden="true">
        <rect x="3" y="3" width="66" height="96" rx="10" fill="#3a4470" stroke={Ink} strokeWidth="4" />
        <rect x="12" y="12" width="48" height="28" rx="3" fill="#bfe3a1" stroke={Ink} strokeWidth="3" />
        <path d="M15 32C24 32 24 18 34 18S44 34 57 22" fill="none" stroke={Ink} strokeWidth="3" strokeLinecap="round" />
        {[0, 1, 2, 3].flatMap((y) => [0, 1, 2, 3].map((x) => <rect key={`${x}${y}`} x={12 + x * 12.6} y={48 + y * 12} width="10" height="8" rx="2" fill={x === 3 ? '#ffd635' : y === 0 ? '#ff7a59' : '#f7f4ea'} />))}
      </svg>
    );
  if (item === 'sheet')
    return (
      <svg className="ex-thing" viewBox="0 0 72 100" aria-hidden="true">
        <path d="M5 8L66 3L69 92L9 97Z" fill="#fff3b0" stroke={Ink} strokeWidth="4" strokeLinejoin="round" />
        <path d="M14 20L36 18M14 29L58 26M15 38L50 36M15 47L40 45M16 56L60 53M16 65L34 64M17 74L56 71M17 83L44 81" stroke="#2743ff" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M44 15L60 14L60 20M46 41L62 40L61 48" fill="none" stroke="#e0432f" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  return (
    <svg className="ex-thing" viewBox="0 0 72 100" aria-hidden="true">
      <rect x="5" y="3" width="62" height="96" rx="13" fill="#1e2456" stroke={Ink} strokeWidth="4" />
      <rect x="12" y="11" width="48" height="80" rx="6" fill="#9dd1ff" />
      <path d="M19 30V19H30M42 19H53V30M53 72V83H42M30 83H19V72" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="36" cy="51" r="8" fill="#fff" />
    </svg>
  );
}

export function ExamRoom({ open }: { readonly open: boolean }): ReactElement {
  const { player } = usePlayer();
  const home = useApi<runs.RunHome>(open && player ? '/api/v1/runs/exam' : null);
  // Who can play what: nobody (not open), a visitor (practice), or a student (for the board).
  const mode: 'wait' | 'shut' | 'practice' | 'counted' =
    !open ? 'shut' : player === undefined ? 'wait' : player === null ? 'practice' : home.data === undefined ? 'wait' : home.data?.open ? 'counted' : home.data ? 'shut' : 'practice';
  const campus = mode === 'wait' ? null : (home.data?.color ?? ANY_CAMPUS);

  const [v, setV] = useState<View | null>(null);
  const [drawn, setDrawn] = useState(true);
  /** The quit question is up: the exam stands still under it, whatever the tab does. */
  const asking = useRef(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const clockRef = useRef<HTMLElement>(null);
  const meterRef = useRef<HTMLElement>(null);
  const fillRef = useRef<HTMLElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);
  const aimRef = useRef<HTMLDivElement>(null);
  const keyRefs = useRef<Partial<Record<exam.Item, HTMLButtonElement | null>>>({});
  const friendRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const sceneRef = useRef<HallScene | null>(null);
  const soloRef = useRef<Solo<exam.State> | null>(null);
  const modeRef = useRef(mode);
  const reload = useRef(home.reload);
  /** The phone: where the thumb is, where it and the phone were when it took hold, and where it wants the phone. */
  const grip = useRef<{ x: number; y: number; px: number; py: number; ax: number; ay: number } | null>(null);
  const arrows = useRef(new Set<string>());

  useEffect(() => {
    modeRef.current = mode;
    reload.current = home.reload;
  });

  const live = v !== null && v.run !== 'idle';
  // An exam on the clock is not left by accident (docs/FRONTEND.md §9h).
  useInPlay(v?.run === 'playing');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || campus === null) return undefined;
    let gone = false;
    let scene: HallScene | null = null;
    void import('./exam-scene')
      .then(({ createHall }) => {
        if (gone) return;
        scene = createHall(canvas, { campus, reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches });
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
  }, [campus]);

  // ---- The hand ----
  function takeOut(item: exam.Item): boolean {
    return soloRef.current?.act([DO.use, ITEMS.indexOf(item)]) ?? false;
  }
  function hide(item: exam.Item): void {
    if (item === 'phone') grip.current = null;
    soloRef.current?.act([DO.hide, ITEMS.indexOf(item)]);
  }
  const hideAll = useCallback((): void => {
    arrows.current.clear();
    grip.current = null;
    ITEMS.forEach((_, i) => soloRef.current?.act([DO.hide, i]));
  }, []);
  function answer(i: number): void {
    soloRef.current?.act([DO.answer, i]);
  }
  function ask(i: number): void {
    if (soloRef.current?.act([DO.ask, i])) play('tap');
  }
  function go(): void {
    grip.current = null;
    void soloRef.current?.play();
  }

  // ---- The run, and every frame of it ----
  useEffect(() => {
    let key = '';
    let was = '';
    const show = (): void => {
      const now = look(solo);
      if (now.key === key) return;
      key = now.key;
      if (solo.phase === 'over' && was !== 'over') {
        feel((solo.state?.grades.length ?? 0) === exam.EXAMS ? 'mark' : 'wrong');
        reload.current();
      }
      was = solo.phase;
      setV(now.view);
    };
    const solo = new Solo(exam.RULES, { counts: () => modeRef.current === 'counted', onChange: () => show() });
    soloRef.current = solo;

    const demo = attract();
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let held: exam.State | null = null;
    if (still) for (let i = 0; i <= HELD_TICKS; i += 1) held = demo(i * runs.TICK_MS);
    let heard: exam.Fx | undefined;
    let aimedAt = -1;
    let drawnTimes = 0;
    let drawnFor = '';
    let raf = 0;

    /** A word that rises off the paper and is gone. */
    const float = (text: string, tone: string): void => {
      const layer = fxRef.current;
      if (!layer) return;
      const el = document.createElement('span');
      el.className = 'ex-pop';
      el.dataset['tone'] = tone;
      el.textContent = text;
      layer.replaceChildren(el);
      window.setTimeout(() => el.remove(), 900);
    };
    const write = (el: HTMLElement | null, text: string): void => {
      if (el && el.textContent !== text) el.textContent = text;
    };
    const part = (el: HTMLElement | null | undefined, n: number): void => el?.style.setProperty('--ex-part', String(Math.round(n * 1000) / 1000));
    const mark = (el: HTMLElement | null | undefined, name: string, on: boolean): void => {
      if (el && name in el.dataset !== on) {
        if (on) el.dataset[name] = '';
        else delete el.dataset[name];
      }
    };
    const hear = (s: exam.State): void => {
      const from = heard ? s.fx.lastIndexOf(heard) + 1 : 0;
      const news = s.fx.slice(from);
      heard = s.fx[s.fx.length - 1];
      const right = (e: exam.Fx): string => s.questions[e.n]?.choices[s.questions[e.n]?.right ?? 0] ?? '';
      const copied = news.filter((e) => e.t === 'cheat').map(right);
      if (copied.length) float(copied.join(', '), 'cheat');
      for (const e of news) {
        if (e.t === 'right') float('Lucky', 'good');
        else if (e.t === 'wrong') float(`No. ${right(e)}`, 'bad');
        else if (e.t === 'stand') float('The professor stood up', 'bad');
        else if (e.t === 'photo' && grip.current) {
          // The next box is somewhere else, and the phone starts from the bottom again under the same thumb.
          grip.current = { ...grip.current, px: grip.current.x, py: grip.current.y, ax: s.aim.x, ay: s.aim.y };
        }
      }
      const has = (t: exam.Fx['t']): boolean => news.some((e) => e.t === t);
      if (has('caught') || has('seen') || has('stand')) feel('wrong');
      else if (has('photo') || has('cheat') || has('right')) feel('right');
      else if (has('wrong')) play('wrong');
      else if (has('bell') || has('exam')) play('turn');
    };
    /** The phone follows the thumb, or the arrows. Once a tick, which is as often as it can matter. */
    const aim = (s: exam.State): void => {
      const since = Math.min(4, s.at - aimedAt);
      aimedAt = s.at;
      if (!s.held.phone || since === 0) return;
      const g = grip.current;
      const sheet = paperRef.current;
      let { x, y } = s.aim;
      if (g && sheet) {
        x = g.ax + ((g.x - g.px) / Math.max(1, sheet.clientWidth)) * exam.PAGE;
        y = g.ay + ((g.y - g.py) / Math.max(1, sheet.clientHeight)) * exam.PAGE;
      }
      const on = (k: string): number => (arrows.current.has(k) ? 2 * since : 0);
      x += on('ArrowRight') - on('ArrowLeft');
      y += on('ArrowDown') - on('ArrowUp');
      const fit = (n: number): number => Math.round(Math.max(0, Math.min(exam.PAGE, n)));
      solo.act([DO.aim, fit(x), fit(y)]);
    };

    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const playing = solo.phase !== 'idle' ? solo.frame(now) : null;
      const scene = sceneRef.current;
      const state = playing ?? held ?? demo(now);
      const size = `${canvasRef.current?.clientWidth}x${canvasRef.current?.clientHeight}`;
      if (playing || !held || size !== drawnFor) drawnTimes = 0;
      drawnFor = size;
      drawnTimes += 1;
      // A held moment is drawn while it settles, and then once a second: a phone can drop a canvas.
      if (drawnTimes <= 60 || drawnTimes % 60 === 0) scene?.frame({ now: playing || !held ? now : 0, state, top: playing ? (topRef.current?.offsetHeight ?? 0) : 0, bottom: 0, still: !playing && held !== null });
      if (!playing) return;

      show();
      if (solo.phase === 'playing') aim(playing);
      hear(playing);
      const s = playing;
      const seen = s.phase === 'write' && exam.anyOut(s) && exam.watched(s);
      write(clockRef.current, clock(exam.EXAM - s.t));
      part(meterRef.current, s.suspicion / exam.FULL);
      part(fillRef.current, exam.filled(s));
      mark(stageRef.current, 'seen', seen || s.phase === 'caught');
      const want = exam.wants(s);
      for (const item of exam.levelOf(s).items) {
        const el = keyRefs.current[item];
        mark(el, 'held', s.held[item]);
        mark(el, 'want', item === 'phone' || (item === 'calc' ? want.calc : want.sheet) > 0);
      }
      const at = (el: HTMLElement | null, p: { x: number; y: number }): void => {
        el?.style.setProperty('left', `${p.x}%`);
        el?.style.setProperty('top', `${p.y}%`);
      };
      at(spotRef.current, s.spot);
      at(aimRef.current, s.aim);
      mark(aimRef.current, 'up', s.held.phone);
      mark(aimRef.current, 'on', exam.linedUp(s));
      friendRefs.current.forEach((el, i) => {
        const p = scene?.friend(i);
        if (el && p) el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -50%)`;
        mark(el, 'moved', (s.friends[i]?.hold ?? 0) > 0);
      });
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      solo.close();
      if (soloRef.current === solo) soloRef.current = null;
    };
  }, []);

  // A hand that is somewhere else holds nothing, and a page out of sight does not run on.
  useEffect(() => {
    const away = (): void => {
      hideAll();
      if (document.hidden) soloRef.current?.hold(true);
    };
    const back = (): void => {
      if (!document.hidden) soloRef.current?.hold(asking.current);
      else away();
    };
    window.addEventListener('blur', away);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('blur', away);
      document.removeEventListener('visibilitychange', back);
    };
  }, [hideAll]);

  // On a phone a drag in from the screen's edge goes back a page, and a long press picks text. Not mid-exam.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const hold = (e: TouchEvent): void => {
      if (soloRef.current?.phase === 'playing' && !(e.target as Element).closest('[data-tap], [data-quit]')) e.preventDefault();
    };
    stage.addEventListener('touchstart', hold, { passive: false });
    return () => stage.removeEventListener('touchstart', hold);
  }, []);

  useEffect(() => {
    /** What a key holds: the item itself for A and S, the one the question wants for Space. */
    const itemFor = (s: exam.State, key: string): exam.Item | undefined => {
      const { items } = exam.levelOf(s);
      if (key === 'a') return items[0];
      if (key === 's') return items[1];
      const want = exam.wants(s);
      return items.length === 1 ? items[0] : want.calc > 0 ? 'calc' : 'sheet';
    };
    let down: { readonly key: string; readonly item: exam.Item } | null = null;
    const onDown = (e: KeyboardEvent): void => {
      const s = soloRef.current?.state;
      if (!s || soloRef.current?.phase !== 'playing' || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === ' ' || key === 'a' || key === 's') {
        e.preventDefault();
        const item = itemFor(s, key);
        if (e.repeat || down || !item || !takeOut(item)) return;
        down = { key, item };
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        arrows.current.add(e.key);
      } else if ('12345678'.includes(key)) answer(Number(key) - 1);
      else if ('qwe'.includes(key)) ask('qwe'.indexOf(key));
      else if (key === 'enter' && s.phase === 'graded') {
        e.preventDefault();
        soloRef.current.act([DO.next]);
      }
    };
    const onUp = (e: KeyboardEvent): void => {
      arrows.current.delete(e.key);
      if (e.key === ' ' && soloRef.current?.phase === 'playing') e.preventDefault();
      if (down?.key !== e.key.toLowerCase()) return;
      hide(down.item);
      down = null;
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  const level = exam.LEVELS[(v?.exam ?? 1) - 1] as (typeof exam.LEVELS)[number];
  const next = exam.LEVELS[v?.exam ?? 1];
  const phone = level.items.includes('phone');
  const q = v?.question ?? null;
  const grade = v?.phase === 'graded' ? v.grades[v.grades.length - 1] : undefined;
  const cheatedHere = v?.marks.filter((m) => m === 'cheat').length ?? 0;
  const over = v?.run === 'sending' || v?.run === 'over' || (v?.run === 'dealing' && v.phase === 'over');
  const passed = v?.grades.length === exam.EXAMS;
  const best = v?.done && (v.done.before === null || v.done.score > v.done.before) && v.done.score > 0;
  const said = !live || !v ? '' : over ? `${passed ? 'Passed them all' : v.caught} GPA ${exam.gpaText(v.score)}.` : v.phase === 'graded' ? `${NAME[level.id]}: ${grade?.letter}.` : v.phase === 'caught' ? v.caught : `${NAME[level.id]}. ${v.phase === 'ready' ? BRINGS[level.id] : ''}`;

  function grab(e: ReactPointerEvent<HTMLButtonElement>, item: exam.Item): void {
    e.preventDefault();
    if (!takeOut(item)) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The finger is already up. The release that follows hides it.
    }
    const aim = soloRef.current?.state?.aim;
    if (item === 'phone' && aim) grip.current = { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, ax: aim.x, ay: aim.y };
  }
  /** Enter on a focused key takes it out and puts it away, for somebody who cannot hold one down. */
  function toggle(e: ReactKeyboardEvent, item: exam.Item): void {
    if (e.key !== 'Enter' || e.repeat) return;
    e.preventDefault();
    if (!takeOut(item)) hide(item);
  }

  return (
    <div className="ex" style={roomStyle('exam')} {...(live ? { 'data-live': '' } : {})}>
      <title>Eyes Down · Afterclass</title>
      <p className="ac-sr" role="status">
        {said}
      </p>
      <div className="ex-stage" ref={stageRef}>
        <div className="ex-room">
          <canvas className="ex-canvas" ref={canvasRef} aria-hidden="true" data-look="live" />
          {drawn ? null : <p className="ex-blank">This device can&apos;t draw the exam hall.</p>}
          {live && v ? (
            <>
              <div className="ex-top" ref={topRef}>
                <span className="ex-name">
                  {NAME[level.id]}
                  <span className="ex-sat" aria-hidden="true">
                    {exam.LEVELS.map((l, i) => (
                      <i key={l.id} data-at={i + 1 < v.exam ? 'done' : i + 1 === v.exam ? 'now' : undefined} />
                    ))}
                  </span>
                </span>
                <b className="ex-clock" role="timer" ref={clockRef} />
                <QuitKey
                  className="ex-quit"
                  // Once the run is over its sheet has the ways on: this key is for an exam on the clock.
                  disabled={v.run !== 'playing'}
                  cost={v.practice ? 'Practice. It counts nowhere.' : 'This run is not scored.'}
                  onQuit={() => {
                    hideAll();
                    soloRef.current?.leave();
                  }}
                  onAsk={(open) => {
                    // Nothing is left out on the desk while the question is up, and the hall stands still.
                    if (open) hideAll();
                    asking.current = open;
                    soloRef.current?.hold(open || document.hidden);
                  }}
                />
                <span className="ex-meter">
                  <svg viewBox="0 0 28 20" aria-hidden="true">
                    <path d="M2 10C7 2 21 2 26 10C21 18 7 18 2 10Z" fill="#fff" stroke={Ink} strokeWidth="2.6" strokeLinejoin="round" />
                    <circle cx="14" cy="10" r="4.4" fill={Ink} />
                  </svg>
                  <span>
                    <i ref={meterRef} />
                  </span>
                </span>
              </div>
              {phone && v.phase === 'write' ? (
                <>
                  {exam.SEATS.map((seat, i) => (
                    <button
                      key={seat.x}
                      type="button"
                      className="ex-friend"
                      ref={(el) => {
                        friendRefs.current[i] = el;
                      }}
                      disabled={(v.favors[i] ?? 0) === 0}
                      aria-label={`Classmate ${i + 1}: lean over. ${v.favors[i] ?? 0} left`}
                      aria-keyshortcuts={'QWE'[i]}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        ask(i);
                      }}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter') return;
                        e.preventDefault();
                        ask(i);
                      }}
                    >
                      <span aria-hidden="true">
                        {Array.from({ length: exam.FAVORS }, (_, n) => (
                          <i key={n} data-left={n < (v.favors[i] ?? 0) ? '' : undefined} />
                        ))}
                      </span>
                    </button>
                  ))}
                  {v.favors.every((n) => n === exam.FAVORS) ? <p className="ex-tip">Tap a classmate to block a cone</p> : null}
                </>
              ) : null}
              {v.phase === 'ready' ? (
                <div className="ex-card" key={v.exam}>
                  <p className="ex-big">{NAME[level.id]}</p>
                  <p className="ex-plate">{BRINGS[level.id]}</p>
                </div>
              ) : null}
              {v.phase === 'caught' ? (
                <div className="ex-card" data-bad="">
                  <p className="ex-big">Caught</p>
                  <p className="ex-plate">{v.caught}</p>
                </div>
              ) : null}
            </>
          ) : (
            <>
              {home.data?.best != null ? (
                <p className="ex-best">
                  <span>Best</span>
                  <b>{exam.gpaText(home.data.best)}</b>
                </p>
              ) : null}
              <div className="ex-title">
                <h1>Eyes Down</h1>
                <p>Cheat the exam. Don&apos;t get caught.</p>
              </div>
            </>
          )}
        </div>

        {live && v ? (
          <div className="ex-desk" inert={over || v.phase === 'graded'}>
            <div className="ex-paper" ref={paperRef} data-phone={phone ? '' : undefined} data-blank={v.phase === 'ready' ? '' : undefined}>
              <ol className="ex-marks" aria-label={`${v.marks.length} of ${exam.QUESTIONS} answered`}>
                {Array.from({ length: exam.QUESTIONS }, (_, i) => (
                  <li key={i} data-mark={v.marks[i]} data-now={i === v.marks.length ? '' : undefined}>
                    {i === v.marks.length ? <i ref={fillRef} /> : null}
                  </li>
                ))}
              </ol>
              <p className="ex-ask">{v.phase === 'ready' ? 'Eyes on your own paper.' : (q?.ask ?? 'Pencils down.')}</p>
              <div className="ex-choices" data-many={(q?.choices.length ?? 0) > 4 ? '' : undefined}>
                {(q?.choices ?? []).map((c, i) => (
                  <button
                    key={`${v.marks.length}-${c}`}
                    type="button"
                    className="ex-choice"
                    disabled={v.phase !== 'write'}
                    aria-keyshortcuts={String(i + 1)}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      answer(i);
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      answer(i);
                    }}
                  >
                    {c}
                  </button>
                ))}
              </div>
              {phone && v.phase === 'write' ? (
                <>
                  <div className="ex-spot" ref={spotRef} aria-hidden="true" />
                  <div className="ex-aim" ref={aimRef} aria-hidden="true" />
                </>
              ) : null}
              <div className="ex-fx" ref={fxRef} aria-hidden="true" />
            </div>
            <div className="ex-hand" data-two={level.items.length > 1 ? '' : undefined}>
              {level.items.map((item, i) => (
                <button
                  key={item}
                  type="button"
                  className="ex-key"
                  ref={(el) => {
                    keyRefs.current[item] = el;
                  }}
                  disabled={v.phase !== 'write'}
                  aria-label={`${THING[item]}: hold to cheat`}
                  aria-keyshortcuts={level.items.length > 1 ? 'AS'[i] : 'Space'}
                  onPointerDown={(e) => grab(e, item)}
                  onPointerMove={(e) => {
                    if (grip.current) grip.current = { ...grip.current, x: e.clientX, y: e.clientY };
                  }}
                  onPointerUp={() => hide(item)}
                  onPointerCancel={() => hide(item)}
                  onLostPointerCapture={() => hide(item)}
                  onContextMenu={(e) => e.preventDefault()}
                  onKeyDown={(e) => toggle(e, item)}
                >
                  <Thing item={item} />
                  <span className="ex-key-text">
                    <b>{THING[item]}</b>
                    {cheatedHere === 0 && level.items.length === 1 ? <small>{TEACH[level.id]}</small> : null}
                    <em>Let go!</em>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {live && v && grade && !over ? (
          <div className="ex-over">
            <p className="ex-letter" data-good={grade.points >= 200 ? '' : undefined}>
              {grade.letter}
            </p>
            <p className="ex-sum">
              {v.marks.filter((m) => m !== 'wrong').length} of {exam.QUESTIONS}, {cheatedHere} cheated
            </p>
            {next ? (
              <p className="ex-dim">
                {cheatedHere > 2 ? `You learned nothing, so the ${NAME[next.id].toLowerCase()} has ${exam.choicesAfter(cheatedHere)} choices a question.` : `Next is the ${NAME[next.id].toLowerCase()}.`}
              </p>
            ) : null}
            <div className="ex-keys">
              <button type="button" className="ac-btn ex-play" data-tap="" disabled={!v.seen} onClick={() => soloRef.current?.act([DO.next])}>
                {next ? 'Next' : 'See your GPA'}
              </button>
            </div>
          </div>
        ) : null}

        {live && v && over ? (
          <div className="ex-over" data-result={passed ? 'passed' : 'caught'}>
            <p className="ex-dim">{passed ? (v.score > 0 ? 'You got away with it.' : 'You got away with it. It did not help.') : v.caught}</p>
            <p className="ex-gpa">
              <b>{exam.gpaText(v.score)}</b>
              <small>GPA</small>
            </p>
            <ol className="ex-grades">
              {exam.LEVELS.map((l, i) => (
                <li key={l.id} data-sat={v.grades[i] ? '' : undefined} data-caught={!passed && i === v.grades.length ? '' : undefined}>
                  <b>{v.grades[i]?.letter ?? (i === v.grades.length ? '✕' : '–')}</b>
                  <small>{NAME[l.id]}</small>
                </li>
              ))}
            </ol>
            <p className="ex-sum">{v.cheated === 1 ? '1 answer cheated' : `${v.cheated} answers cheated`}</p>
            {v.practice ? (
              <p className="ex-dim">
                Practice. {player ? 'It counts nowhere.' : <><SignInLink className="ac-link" /> to put it on the board.</>}
              </p>
            ) : v.done?.place ? (
              <p className="ex-dim">
                {best ? 'Your best yet. ' : ''}
                {ordinal(v.done.place)} of {v.done.of} today.
              </p>
            ) : (
              <p className="ex-dim">{v.run === 'sending' ? 'Handing it in…' : v.problem || 'Handed in.'}</p>
            )}
            <div className="ex-keys">
              {v.unsent ? (
                <button type="button" className="ac-btn" data-tap="" onClick={() => void soloRef.current?.finish()}>
                  Send it again
                </button>
              ) : (
                <button type="button" className="ac-btn" data-tap="" disabled={v.run !== 'over'} onClick={go}>
                  Again
                </button>
              )}
              <button type="button" className="ac-btn ac-btn--quiet" data-tap="" onClick={() => soloRef.current?.leave()}>
                Done
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {live ? null : (
        <div className="ex-lobby">
          {mode === 'shut' ? (
            <>
              <Notice>Eyes Down isn&apos;t open here yet.</Notice>
              <Link className="ac-btn ac-btn--quiet" href="/arcade">
                Back to the arcade
              </Link>
            </>
          ) : (
            <>
              {v?.problem ? <Notice tone="bad">{v.problem}</Notice> : null}
              {home.error ? <Notice tone="bad">{home.error}</Notice> : null}
              <button type="button" className="ac-btn ex-play" disabled={mode === 'wait' || !drawn} onClick={go}>
                Play
              </button>
              {mode === 'practice' && !player ? (
                <p className="ex-foot">
                  This is practice. <SignInLink className="ac-link" /> to get on the board.
                </p>
              ) : null}
              {home.data?.top.length ? (
                <section className="ex-board" aria-label="Best today">
                  <h2>Best today</h2>
                  <ol>
                    {home.data.top.map((row) => (
                      <li key={row.player.handle} data-you={row.you ? '' : undefined}>
                        <span>{row.place}</span>
                        <Avatar card={row.player} size={32} />
                        <b>{row.player.displayName ?? `@${row.player.handle}`}</b>
                        <em>{exam.gpaText(row.score)}</em>
                      </li>
                    ))}
                  </ol>
                </section>
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  );
}
