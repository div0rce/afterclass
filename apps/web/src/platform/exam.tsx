'use client';

// apps/web — the Eyes Down room (docs/EYES_DOWN.md): the lobby, an exam and the marks, on one page.
// The hall is drawn by `exam-scene` and the run is kept by `run-client`; this file is the screen
// around them: the paper, the three ways to cheat, and the face you have to keep. React renders when the
// question, the exam or what the thumb is doing changes. Everything that moves is written straight to the page.
//
// Every cheat is one held thumb, and letting go always means eyes up.
// Keyboard: Enter or Space on a cheat's own key starts it and ends it. Or A and D lean to a neighbor, S films (the left and right arrows follow the line), W aims a note
// (all four arrows), each for as long as it is held. 1 to 4 answer, E picks a note up, Q coughs, Z X C ask a
// friend to lean over, the left and right arrows keep a straight face, Enter goes on.
import './exam.css';
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { exam, runs } from '@quad/core';
import { api, useApi } from './api';
import { LESSON, PRACTICE } from './exam-lesson';
import type { HallScene } from './exam-scene';
import { feel, play } from './feed-juice';
import { Practice } from './first-play';
import { CoachMark, ReplayKey, useFirstPlay } from './first-play-ui';
import { QuitKey, useInPlay } from './in-play';
import { Avatar } from './pixels';
import { usePlayer } from './player';
import { Solo } from './run-client';
import { ordinal } from './social';
import { Notice, SignInLink, roomStyle } from './ui';

const { DO } = exam;
/** A campus with no color on file, and a visitor with no campus. */
const ANY_CAMPUS = '#2743ff';
/** Where the lobby's exam is held for a player who asked for less motion. */
const HELD_TICKS = 330;

const NAME: Readonly<Record<exam.ExamId, string>> = { quiz: 'Quiz', midterm: 'Midterm', final: 'Final' };
const YEAR: readonly string[] = ['Freshman', 'Sophomore', 'Junior', 'Senior'];
/** What to watch for in each year's room. */
const ROOM: readonly string[] = ['The professor looks away a lot.', 'This one turns straight back round.', "The one with the ears can hear your camera.", "Nobody reads a newspaper that long."];
/** The newest way to cheat on a freshman's paper, said before it starts. */
const BRINGS: Readonly<Record<exam.ExamId, string>> = { quiz: 'Copy off your neighbors.', midterm: 'You brought your phone.', final: 'Your friends in front take notes.' };
const KEY: Readonly<Record<exam.Cheat, string>> = { peek: 'Peek', film: 'Film', note: 'Note' };
const TEACH: Readonly<Record<exam.Cheat, string>> = { peek: 'Let go when the arm moves', film: 'Keep it on the line', note: 'Drag to a friend, let go' };
const WHO: Readonly<Record<exam.WatcherKind, string>> = { prof: 'The professor', ta: 'A TA', ear: 'The one with the ears', snitch: 'The student beside you' };
const SAW: Readonly<Record<exam.Cheat, string>> = { peek: 'saw you copying', film: 'saw your phone', note: 'saw the note' };
export const caughtLine = (s: Pick<exam.State, 'by' | 'saw'>): string => (s.by === 'ear' ? `${WHO.ear} heard you.` : `${WHO[s.by ?? 'prof']} ${SAW[s.saw]}.`);

const GEAR: Readonly<Record<exam.GearId, { readonly name: string; readonly does: string }>> = {
  year: { name: 'Next year', does: 'A harder room that pays more' },
  lens: { name: 'Better camera', does: 'Films an answer faster' },
  cover: { name: 'Good friends', does: 'Tap one to block the view' },
  cough: { name: 'Fake cough', does: 'Everybody looks the wrong way' },
  poker: { name: 'Poker face', does: 'A straight face is easier to keep' },
};
/** What a level of something is called. Each year has its own name. */
export const gearName = (id: string, kit: runs.Kit): string => (id === 'year' ? `${YEAR[Math.min(3, (kit['year'] ?? 0) + 1)]} year` : GEAR[id as exam.GearId].name);
/** The upgrade a player is nearest to: the cheapest next level there is. */
export function nextUp(kit: runs.Kit): { readonly id: string; readonly cost: number } | null {
  const left = exam.GEAR.flatMap(({ id }) => {
    const cost = runs.nextCost(exam.RULES.shop as runs.Shop<exam.State>, kit, id);
    return cost === null ? [] : [{ id, cost }];
  });
  return left.sort((a, b) => a.cost - b.cost)[0] ?? null;
}

const clock = (ticks: number): string => String(Math.max(0, Math.ceil(ticks / runs.TPS)));

/** What React shows of a run. Copied off it when one of these changes, and not before. */
interface View {
  readonly run: Solo<exam.State>['phase'];
  readonly kind: runs.RunKind;
  readonly practice: boolean;
  readonly done: runs.RunDone | null;
  readonly problem: string;
  readonly unsent: boolean;
  readonly score: number;
  readonly credits: number;
  readonly year: number;
  readonly exam: number;
  readonly phase: exam.Phase;
  readonly act: exam.Act;
  readonly side: number;
  readonly cheats: readonly exam.Cheat[];
  readonly question: exam.Question | null;
  readonly grades: readonly exam.Grade[];
  readonly cheated: number;
  readonly caught: string;
  /** The mark has been up long enough to be tapped past. */
  readonly seen: boolean;
  /** Times each friend in front will still lean over. */
  readonly favors: readonly number[];
  readonly coughs: number;
  readonly mail: boolean;
  readonly rush: boolean;
}

/** A first play is shown as the run it is a start of. */
const taught = (state: exam.State) => ({ phase: 'playing', kind: 'plain', practice: true, done: null, problem: '', unsent: false, score: 0, state }) as const;

function look(solo: Pick<Solo<exam.State>, keyof ReturnType<typeof taught>>): { readonly key: string; readonly view: View } {
  const s = solo.state;
  const view: View = {
    run: solo.phase, kind: solo.kind, practice: solo.practice, done: solo.done, problem: solo.problem, unsent: solo.unsent, score: solo.score, credits: s ? exam.creditsOf(s) : 0,
    year: s?.bag.year ?? 0, exam: s?.exam ?? 1, phase: s?.phase ?? 'ready', act: s?.act ?? 'none', side: s?.side ?? 0, cheats: s ? exam.cheatsOf(s) : [], question: s?.question ?? null, grades: s ? [...s.grades] : [],
    cheated: s?.cheated ?? 0, caught: s?.by ? caughtLine(s) : '', seen: s?.phase === 'graded' && exam.GRADED - s.wait >= exam.SEEN_GRADE,
    favors: s?.friends.map((f) => f.left) ?? [], coughs: s?.coughs ?? 0, mail: (s?.mail ?? 0) > 0, rush: s?.phase === 'write' && exam.rushing(s),
  };
  return { key: [view.run, view.problem, view.done?.score, view.exam, view.phase, view.act, view.question?.ask, view.seen, view.favors, view.coughs, view.mail, view.rush].join('|'), view };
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

// ---- The three ways to cheat, as plain shapes -----------------------------------------------------------

const Ink = '#0b0d1c';
function Thing({ cheat }: { readonly cheat: exam.Cheat }): ReactElement {
  if (cheat === 'peek')
    return (
      <svg className="ex-thing" viewBox="0 0 80 60" aria-hidden="true">
        <path d="M4 30C18 8 62 8 76 30C62 52 18 52 4 30Z" fill="#fff" stroke={Ink} strokeWidth="5" strokeLinejoin="round" />
        <circle cx="54" cy="30" r="12" fill="#2743ff" stroke={Ink} strokeWidth="5" />
        <circle cx="57" cy="27" r="4" fill="#fff" />
      </svg>
    );
  if (cheat === 'film')
    return (
      <svg className="ex-thing" viewBox="0 0 80 60" aria-hidden="true">
        <rect x="5" y="9" width="70" height="42" rx="9" fill="#1e2456" stroke={Ink} strokeWidth="5" />
        <rect x="14" y="16" width="46" height="28" rx="3" fill="#9dd1ff" />
        <path d="M20 30H54" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
        <circle cx="67" cy="30" r="3.6" fill="#e0432f" />
      </svg>
    );
  return (
    <svg className="ex-thing" viewBox="0 0 80 60" aria-hidden="true">
      <path d="M8 52L40 7L72 52Z" fill="#fff3b0" stroke={Ink} strokeWidth="5" strokeLinejoin="round" />
      <path d="M24 30L56 52M56 30L40 41" fill="none" stroke={Ink} strokeWidth="4" strokeLinecap="round" />
      <path d="M34 20H46" stroke="#e0432f" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

/** The bookbag: what credits buy, each with what it does, how much there is of it and what the next level costs. */
function Bookbag({ gear, busy, onBuy }: { readonly gear: runs.Gear; readonly busy: string; readonly onBuy: (id: string) => void }): ReactElement {
  return (
    <section className="ex-bag" aria-label="Bookbag">
      <h2>
        Bookbag <b>{gear.coins === 1 ? '1 credit' : `${gear.coins} credits`}</b>
      </h2>
      <ul>
        {exam.GEAR.map(({ id, costs }) => {
          const has = gear.kit[id] ?? 0;
          const cost = costs[has];
          return (
            <li key={id}>
              <span>
                <b>{cost === undefined && id === 'year' ? 'Senior year' : gearName(id, gear.kit)}</b>
                <small>{GEAR[id].does}</small>
              </span>
              <span className="ex-pips" aria-label={`${has} of ${costs.length}`} role="img">
                {costs.map((c, i) => (
                  <i key={c} data-has={i < has ? '' : undefined} />
                ))}
              </span>
              {cost === undefined ? (
                <em>All yours</em>
              ) : (
                <button type="button" className="ex-buy" disabled={gear.coins < cost || busy !== ''} onClick={() => onBuy(id)} aria-label={`${gearName(id, gear.kit)}: ${cost} credits`}>
                  {cost}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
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
  /** The practice round that teaches the game, while it is on. Its coach says when to draw again. */
  const [lesson, setLesson] = useState<Practice<exam.State> | null>(null);
  const [, redraw] = useState(0);
  const first = useFirstPlay(LESSON, mode === 'practice' || mode === 'counted');
  /** What was bought since the page last heard from the server. */
  const [bought, setBought] = useState<runs.Gear | null>(null);
  const [buying, setBuying] = useState('');
  const [trouble, setTrouble] = useState('');
  /** Ways to cheat that have worked at least once on this page. */
  const [knows, setKnows] = useState<readonly exam.Cheat[]>([]);
  /** The quit question is up: the exam stands still under it, whatever the tab does. */
  const asking = useRef(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const clockRef = useRef<HTMLElement>(null);
  const meterRef = useRef<HTMLElement>(null);
  const gradeRef = useRef<HTMLElement>(null);
  const climbRef = useRef<HTMLElement>(null);
  const lineRef = useRef<HTMLElement>(null);
  const aimRef = useRef<HTMLElement>(null);
  const shotRef = useRef<HTMLElement>(null);
  const potRef = useRef<HTMLElement>(null);
  const slipRef = useRef<HTMLElement>(null);
  const leanRef = useRef<HTMLElement>(null);
  const mailRef = useRef<HTMLButtonElement>(null);
  const keyRefs = useRef<Partial<Record<string, HTMLButtonElement | null>>>({});
  const friendRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const sceneRef = useRef<HallScene | null>(null);
  const soloRef = useRef<Solo<exam.State> | null>(null);
  const lessonRef = useRef<Practice<exam.State> | null>(null);
  /** The run a first play was opened on the way to. */
  const asked = useRef<runs.RunKind | null>(null);
  const modeRef = useRef(mode);
  const reload = useRef(home.reload);
  /** The thumb that is down: where it is, where it landed, and how wide its stage is. */
  const grip = useRef<{ x: number; y: number; readonly px: number; readonly py: number; readonly wide: number; moved: boolean } | null>(null);
  const arrows = useRef(new Set<string>());
  /** Where a note is being aimed. The rules hear of it when it is thrown. */
  const target = useRef({ x: 400, y: 540 });

  useEffect(() => {
    modeRef.current = mode;
    reload.current = home.reload;
  });

  const live = lesson !== null || (v !== null && v.run !== 'idle');
  const gear = bought ?? home.data?.gear ?? null;
  // An exam on the clock is not left by accident (docs/FRONTEND.md §9h). Back out of a first play skips it.
  useInPlay(lesson !== null || v?.run === 'playing', lesson ? () => taughtIt(null) : undefined);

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
  const act = useCallback((...nums: readonly number[]): boolean => (lessonRef.current ?? soloRef.current)?.act(nums) ?? false, []);
  const dive = useCallback(
    (cheat: exam.Cheat, side = 0): boolean => {
      target.current = { x: 400, y: 540 };
      return cheat === 'peek' ? act(DO.peek, side) : act(cheat === 'film' ? DO.film : DO.note);
    },
    [act],
  );
  /** Eyes up. A note that was aimed anywhere goes there; one that was only picked up is put down again. */
  const up = useCallback((toss = true): void => {
    const s = (lessonRef.current ?? soloRef.current)?.state;
    const moved = grip.current?.moved ?? target.current.y < 530;
    grip.current = null;
    if (!s || s.act === 'none') return;
    if (s.act === 'note' && toss && moved) act(DO.toss, Math.round(target.current.x), Math.round(target.current.y));
    else act(DO.up);
  }, [act]);
  function go(kind: runs.RunKind): void {
    setTrouble('');
    grip.current = null;
    void soloRef.current?.play(kind, kind === 'kit' ? (gear?.kit ?? {}) : {});
  }
  function teach(then: runs.RunKind | null): void {
    asked.current = then;
    grip.current = null;
    const round = new Practice(PRACTICE, LESSON, () => redraw((n) => n + 1));
    lessonRef.current = round;
    setLesson(round);
    setV(look(taught(round.state)).view);
  }
  /** The practice round is over or skipped: on to the run it was opened for, or back to the lobby. */
  function taughtIt(then: runs.RunKind | null): void {
    first.seen();
    up(false);
    lessonRef.current = null;
    setLesson(null);
    setV(null);
    if (then) go(then);
  }
  const sit = (kind: runs.RunKind): void => (first.due ? teach(kind) : go(kind));
  async function buy(item: string): Promise<void> {
    setBuying(item);
    const { data, message } = await api<runs.GearResponse>('POST', '/api/v1/runs/exam/gear', { item });
    setBuying('');
    if (!data) return setTrouble(message);
    setTrouble('');
    setBought(data.gear);
    feel('mark');
  }

  // ---- The run, and every frame of it ----
  useEffect(() => {
    let key = '';
    let was = '';
    const show = (): void => {
      const round = lessonRef.current;
      const now = look(round ? taught(round.state) : solo);
      if (now.key === key) return;
      key = now.key;
      if (solo.phase === 'over' && was !== 'over') {
        feel((solo.state?.grades.length ?? 0) === exam.EXAMS ? 'mark' : 'wrong');
        if (solo.done?.gear) setBought(solo.done.gear);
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
    let steered = -1;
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
    const learned = (cheat: exam.Cheat): void => setKnows((had) => (had.includes(cheat) ? had : [...had, cheat]));
    const hear = (s: exam.State): void => {
      const from = heard ? s.fx.lastIndexOf(heard) + 1 : 0;
      const news = s.fx.slice(from);
      heard = s.fx[s.fx.length - 1];
      for (const e of news) {
        if (e.t === 'peek' || e.t === 'film' || e.t === 'note' || e.t === 'clean' || e.t === 'right') float(`${e.t === 'clean' ? 'Word for word ' : ''}+${e.n}`, e.t === 'right' ? 'good' : 'cheat');
        else if (e.t === 'nerve') float(`They bought it +${e.n}`, 'good');
        else if (e.t === 'lost') float(`Seen. ${e.n} gone`, 'bad');
        else if (e.t === 'missed') float('Covered', 'bad');
        else if (e.t === 'floor') float('Hit the floor', 'bad');
        else if (e.t === 'wrong') float('Nope', 'bad');
        else if (e.t === 'heard') float('They heard that', 'bad');
        else if (e.t === 'stand') float('The professor stood up', 'bad');
        else if (e.t === 'landed') float('Got it', 'good');
        else if (e.t === 'rush') float('Everything counts double', 'cheat');
        if (e.t === 'peek' || e.t === 'clean') learned('peek');
        else if (e.t === 'film') learned('film');
        else if (e.t === 'landed') learned('note');
      }
      const has = (...t: ReadonlyArray<exam.Fx['t']>): boolean => news.some((e) => t.includes(e.t));
      if (has('caught', 'face', 'seen', 'stand', 'lost', 'heard')) feel('wrong');
      else if (has('clean', 'film', 'note', 'nerve')) feel('mark');
      else if (has('peek', 'right', 'landed')) feel('right');
      else if (has('wrong', 'missed', 'floor')) play('wrong');
      else if (has('shot')) play('tap');
      else if (has('bell', 'exam', 'mail', 'rush')) play('turn');
    };
    /** The thumb or the arrows, once a tick, which is as often as it can matter. */
    const steer = (s: exam.State): void => {
      const since = Math.min(4, s.at - steered);
      steered = s.at;
      if (since === 0) return;
      const on = (k: string): number => (arrows.current.has(k) ? since : 0);
      const g = grip.current;
      const fit = (n: number, most: number): number => Math.max(0, Math.min(most, n));
      const across = on('ArrowRight') - on('ArrowLeft');
      if (s.phase === 'face') {
        // The thumb leans from wherever it came down; with nothing held, the face is level.
        const to = g ? 50 + ((g.x - g.px) / (g.wide * 0.4)) * 50 : 50 + Math.sign(across) * 38;
        act(DO.lean, Math.round(fit(to, exam.PAGE)));
      } else if (s.act === 'film') {
        const to = g ? 50 + ((g.x - g.px) / (g.wide * 0.7)) * 100 : s.aim + across * 3;
        act(DO.aim, Math.round(fit(to, exam.PAGE)));
      } else if (s.act === 'note') {
        const k = sceneRef.current?.scale() ?? 0.5;
        // A short pull goes a long way: the back row is as far as a thumb moves without letting go.
        if (g) target.current = { x: fit(400 + ((g.x - g.px) / k) * 1.3, exam.WIDE), y: fit(540 + ((g.y - g.py) / k) * 1.3, exam.DEEP) };
        else target.current = { x: fit(target.current.x + across * 9, exam.WIDE), y: fit(target.current.y + (on('ArrowDown') - on('ArrowUp')) * 9, exam.DEEP) };
      }
    };

    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const round = lessonRef.current;
      const playing = round ? round.frame(now) : solo.phase !== 'idle' ? solo.frame(now) : null;
      const scene = sceneRef.current;
      const state = playing ?? held ?? demo(now);
      if (playing && (round || solo.phase === 'playing')) steer(playing);
      const size = `${canvasRef.current?.clientWidth}x${canvasRef.current?.clientHeight}`;
      if (playing || !held || size !== drawnFor) drawnTimes = 0;
      drawnFor = size;
      drawnTimes += 1;
      const aimed = state.act === 'note' ? { x: (playing ? target.current.x : 400) + state.shake.x, y: (playing ? target.current.y : 365) + state.shake.y } : null;
      // A held moment is drawn while it settles, and then once a second: a phone can drop a canvas.
      if (drawnTimes <= 60 || drawnTimes % 60 === 0) scene?.frame({ now: playing || !held ? now : 0, state, top: playing ? (topRef.current?.offsetHeight ?? 0) : 0, bottom: 0, still: !playing && held !== null, target: aimed });
      if (!playing) return;

      show();
      hear(playing);
      const s = playing;
      const writing = s.phase === 'write';
      const stage = stageRef.current;
      const dark = writing && s.act !== 'none' ? exam.shadow(s) : 0;
      if (stage && stage.dataset['dark'] !== String(dark)) stage.dataset['dark'] = String(dark);
      write(clockRef.current, clock(exam.paperOf(s).ticks - s.t));
      part(meterRef.current, s.suspicion / exam.FULL);
      const grade = exam.gradeOf(s.points, exam.targetOf(s));
      write(gradeRef.current, grade.letter);
      part(climbRef.current, Math.min(1, grade.points / 400));
      for (const cheat of ['peek', 'film', 'note'] as const) mark(keyRefs.current[cheat === 'peek' ? 'peek0' : cheat], 'off', writing && s.act === 'none' && !exam.ready(s, cheat));
      const along = (el: HTMLElement | null, n: number): void => el?.style.setProperty('left', `${n}%`);
      if (s.act === 'film') {
        along(lineRef.current, s.line);
        along(aimRef.current, s.aim);
        mark(aimRef.current, 'on', Math.abs(s.aim - s.line) <= exam.NEAR);
        part(shotRef.current, s.film / exam.shotTicks(s));
        write(potRef.current, String(s.pot));
      }
      if (s.phase === 'face') {
        along(slipRef.current, 50 + s.slip / 2);
        along(leanRef.current, s.lean);
        mark(slipRef.current, 'bad', Math.abs(s.slip) > 55);
      }
      part(mailRef.current, s.mail / exam.MAIL);
      friendRefs.current.forEach((el, i) => {
        const p = scene?.friend(i);
        if (el && p) el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -50%)`;
        mark(el, 'moved', (s.friends[i]?.hold ?? 0) > 0);
        mark(el, 'busy', (s.friends[i]?.busy ?? 0) > 0);
      });
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      solo.close();
      if (soloRef.current === solo) soloRef.current = null;
    };
  }, [act]);

  // A hand that is somewhere else holds nothing, and a page out of sight does not run on.
  useEffect(() => {
    const away = (): void => {
      arrows.current.clear();
      up(false);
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
  }, [up]);

  // On a phone a drag in from the screen's edge goes back a page, and a long press picks text. Not mid-exam.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;
    const hold = (e: TouchEvent): void => {
      if ((lessonRef.current || soloRef.current?.phase === 'playing') && !(e.target as Element).closest('[data-tap], [data-quit], .fp')) e.preventDefault();
    };
    stage.addEventListener('touchstart', hold, { passive: false });
    return () => stage.removeEventListener('touchstart', hold);
  }, []);

  useEffect(() => {
    const CHEATS: Readonly<Record<string, readonly [exam.Cheat, number]>> = { a: ['peek', 0], d: ['peek', 1], s: ['film', 0], w: ['note', 0] };
    let down = '';
    const onDown = (e: KeyboardEvent): void => {
      const round = lessonRef.current;
      const s = (round ?? soloRef.current)?.state;
      if (!s || (!round && soloRef.current?.phase !== 'playing') || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      const cheat = CHEATS[key];
      if (cheat) {
        e.preventDefault();
        if (!e.repeat && dive(...cheat)) down = key;
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        arrows.current.add(e.key);
      } else if ('1234'.includes(key)) act(DO.answer, Number(key) - 1);
      else if (key === 'e') act(DO.take);
      else if (key === 'q') act(DO.cough);
      else if ('zxc'.includes(key)) act(DO.cover, 'zxc'.indexOf(key));
      else if (key === 'enter' && s.phase === 'graded') {
        e.preventDefault();
        act(DO.next);
      }
    };
    const onUp = (e: KeyboardEvent): void => {
      arrows.current.delete(e.key);
      if (!down || down !== e.key.toLowerCase()) return;
      down = '';
      up();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [act, dive, up]);

  const paper = exam.PAPERS[(v?.exam ?? 1) - 1] as (typeof exam.PAPERS)[number];
  const next = exam.PAPERS[v?.exam ?? 1];
  const grade = v?.phase === 'graded' ? v.grades[v.grades.length - 1] : undefined;
  const over = v?.run === 'sending' || v?.run === 'over' || (v?.run === 'dealing' && v.phase === 'over');
  const passed = v?.grades.length === exam.EXAMS;
  const best = v?.done && v.kind === 'plain' && (v.done.before === null || v.done.score > v.done.before) && v.done.score > 0;
  const earns = v?.kind === 'kit';
  const act_ = v?.act ?? 'none';
  const says = v && v.exam === 1 ? ROOM[v.year] : v && v.year === 0 ? BRINGS[paper.id] : 'Same room. Longer paper.';
  const said = !live || !v ? '' : over ? `${passed ? 'Passed them all' : v.caught} GPA ${exam.gpaText(v.score)}.` : v.phase === 'graded' ? `${NAME[paper.id]}: ${grade?.letter}.` : v.phase === 'caught' ? v.caught : v.phase === 'face' ? 'The professor is in your face. Keep a straight one.' : `${NAME[paper.id]}. ${v.phase === 'ready' ? says : ''}`;
  const want = gear ? nextUp(gear.kit) : null;

  const hold = (e: ReactPointerEvent<HTMLElement>): void => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The finger is already up. The release that follows comes back up.
    }
    grip.current = { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, wide: stageRef.current?.clientWidth ?? 375, moved: false };
  };
  const drag = (e: ReactPointerEvent): void => {
    const g = grip.current;
    if (!g) return;
    Object.assign(g, { x: e.clientX, y: e.clientY });
    if (Math.hypot(g.x - g.px, g.y - g.py) > 16) g.moved = true;
  };
  const key = (cheat: exam.Cheat, side = 0): ReactElement => {
    const id = cheat === 'peek' ? `peek${side}` : cheat;
    const has = v?.cheats.includes(cheat) ?? false;
    return (
      <button
        key={id}
        type="button"
        className="ex-key"
        data-cheat={id}
        data-teach={id}
        ref={(el) => {
          keyRefs.current[id] = el;
        }}
        data-down={act_ === cheat && (cheat !== 'peek' || v?.side === side) ? '' : undefined}
        disabled={v?.phase !== 'write' || !has}
        aria-label={cheat === 'peek' ? `Peek ${side ? 'right' : 'left'}: hold, and let go when the arm moves` : cheat === 'film' ? 'Film: hold, and follow the line' : 'Note: hold, drag to a friend in front, and let go'}
        aria-keyshortcuts={cheat === 'peek' ? 'AD'[side] : cheat === 'film' ? 'S' : 'W'}
        onPointerDown={(e) => {
          e.preventDefault();
          if (dive(cheat, side)) hold(e);
        }}
        onKeyDown={(e) => {
          // For somebody who can't hold a key down: one press leans over, the next comes back up.
          if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          if (act_ === cheat) up();
          else dive(cheat, side);
        }}
        onPointerMove={drag}
        onPointerUp={() => up()}
        onPointerCancel={() => up(false)}
        onLostPointerCapture={() => up()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Thing cheat={cheat} />
        <b>{KEY[cheat]}</b>
      </button>
    );
  };

  return (
    <div className="ex" style={roomStyle('exam')} {...(live ? { 'data-live': '' } : {})}>
      <title>Eyes Down · Afterclass</title>
      <p className="ac-sr" role="status">
        {said}
      </p>
      <div className="ex-stage" ref={stageRef} data-act={live ? act_ : undefined}>
        <div className="ex-room">
          <canvas className="ex-canvas" ref={canvasRef} aria-hidden="true" data-look="live" />
          {drawn ? null : <p className="ex-blank">This device can&apos;t draw the exam hall.</p>}
          {live && v ? (
            <>
              <div className="ex-shadow" aria-hidden="true" />
              <div className="ex-top" ref={topRef}>
                <span className="ex-name">
                  <span>
                    {NAME[paper.id]} <b ref={gradeRef}>F</b>
                  </span>
                  <span className="ex-climb" aria-hidden="true">
                    <i ref={climbRef} />
                  </span>
                </span>
                <b className="ex-clock" role="timer" ref={clockRef} data-rush={v.rush ? '' : undefined} />
                {lesson ? null : (
                  <QuitKey
                    className="ex-quit"
                    // Once the run is over its sheet has the ways on: this key is for an exam on the clock.
                    disabled={v.run !== 'playing'}
                    cost={v.practice ? 'Practice. It counts nowhere.' : earns ? 'You lose the credits from this run.' : 'This exam is not scored.'}
                    onQuit={() => soloRef.current?.leave()}
                    onAsk={(open) => {
                      // Eyes up while the question is, and the hall stands still.
                      if (open) {
                        arrows.current.clear();
                        up(false);
                      }
                      asking.current = open;
                      soloRef.current?.hold(open || document.hidden);
                    }}
                  />
                )}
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
              {v.phase === 'write' && act_ === 'none' ? (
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
                      aria-label={`Friend ${i + 1}: lean over. ${v.favors[i] ?? 0} left`}
                      aria-keyshortcuts={'ZXC'[i]}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        if (act(DO.cover, i)) play('tap');
                      }}
                    >
                      <span aria-hidden="true">
                        {Array.from({ length: v.favors[i] ?? 0 }, (_, n) => (
                          <i key={n} />
                        ))}
                      </span>
                    </button>
                  ))}
                </>
              ) : null}
              {/* Worth the most with somebody already looking, so it stays up while the other thumb cheats. */}
              {v.phase === 'write' && v.coughs > 0 ? (
                <button
                  type="button"
                  className="ex-cough"
                  aria-keyshortcuts="Q"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    act(DO.cough);
                  }}
                >
                  Cough <b>{v.coughs}</b>
                </button>
              ) : null}
              {act_ === 'film' ? (
                <div className="ex-phone" aria-hidden="true">
                  <span className="ex-rec">
                    REC <b>+<b ref={potRef}>0</b></b>
                  </span>
                  <span className="ex-view">
                    <i className="ex-line" ref={lineRef} />
                    <i className="ex-aim" ref={aimRef}>
                      <i ref={shotRef} />
                    </i>
                  </span>
                </div>
              ) : null}
              {act_ !== 'none' && !lesson && !knows.includes(act_) ? <p className="ex-tip">{TEACH[act_]}</p> : null}
              {v.phase === 'ready' ? (
                <div className="ex-card" key={v.exam}>
                  <p className="ex-big">{NAME[paper.id]}</p>
                  <p className="ex-plate">{says}</p>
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
              {mode === 'practice' || mode === 'counted' ? <ReplayKey title="How to play" onReplay={() => teach(null)} /> : null}
            </>
          )}
        </div>

        {live && v ? (
          <div className="ex-desk" data-phase={v.phase} inert={over || v.phase === 'graded' || v.phase === 'caught'}>
            <div className="ex-fx" ref={fxRef} aria-hidden="true" />
            <div className="ex-paper" data-blank={v.phase === 'ready' ? '' : undefined}>
              <p className="ex-ask">{v.phase === 'ready' ? 'Eyes on your own paper.' : v.question?.ask}</p>
              <div className="ex-choices" data-teach="choices">
                {(v.question?.choices ?? []).map((c, i) => (
                  <button
                    key={`${v.question?.ask}-${c}`}
                    type="button"
                    className="ex-choice"
                    disabled={v.phase !== 'write'}
                    aria-keyshortcuts={String(i + 1)}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      act(DO.answer, i);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') act(DO.answer, i);
                    }}
                  >
                    {c}
                  </button>
                ))}
              </div>
              {v.mail ? (
                <button
                  type="button"
                  className="ex-mail"
                  ref={mailRef}
                  aria-keyshortcuts="E"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    act(DO.take);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') act(DO.take);
                  }}
                >
                  <Thing cheat="note" />
                  <b>Hide the note +{exam.NOTE}</b>
                  <i aria-hidden="true" />
                </button>
              ) : null}
            </div>
            <div className="ex-hand">
              {key('peek', 0)}
              {key('film')}
              {key('note')}
              {key('peek', 1)}
            </div>
            {v.phase === 'face' ? (
              <div
                className="ex-face"
                onPointerDown={(e) => {
                  e.preventDefault();
                  hold(e);
                }}
                onPointerMove={drag}
                onPointerUp={() => {
                  grip.current = null;
                }}
                onPointerCancel={() => {
                  grip.current = null;
                }}
              >
                <p className="ex-big">Straight face</p>
                <span className="ex-level" aria-hidden="true">
                  <i className="ex-slip" ref={slipRef} />
                  <i className="ex-lean" ref={leanRef} />
                </span>
                <p>Drag against the laugh. Keep it in the middle.</p>
              </div>
            ) : null}
          </div>
        ) : null}

        {lesson ? <CoachMark coach={lesson.coach} state={lesson.state} stage={stageRef} onPlay={() => taughtIt(asked.current ?? 'kit')} onSkip={() => taughtIt(asked.current)} /> : null}

        {live && v && grade && !over ? (
          <div className="ex-over">
            <p className="ex-letter" data-good={grade.points >= 200 ? '' : undefined} data-long={grade.letter.length > 1 ? '' : undefined}>
              {grade.letter}
            </p>
            <p className="ex-sum">{exam.gpaText(grade.points)}</p>
            {next ? <p className="ex-dim">Next is the {NAME[next.id].toLowerCase()}.</p> : null}
            <div className="ex-keys">
              <button type="button" className="ac-btn ex-play" data-tap="" disabled={!v.seen} onClick={() => act(DO.next)}>
                {next ? 'Next' : 'See your GPA'}
              </button>
            </div>
          </div>
        ) : null}

        {live && v && over ? (
          <div className="ex-over" data-result={passed ? 'passed' : 'caught'}>
            <p className="ex-dim">{passed ? 'You got away with it.' : v.caught}</p>
            <p className="ex-gpa">
              <b>{exam.gpaText(v.score)}</b>
              <small>GPA</small>
            </p>
            <ol className="ex-grades">
              {exam.PAPERS.map((p, i) => (
                <li key={p.id} data-sat={v.grades[i] ? '' : undefined} data-caught={!passed && i === v.grades.length ? '' : undefined}>
                  <b>{v.grades[i]?.letter ?? (i === v.grades.length ? '✕' : '–')}</b>
                  <small>{NAME[p.id]}</small>
                </li>
              ))}
            </ol>
            {v.practice ? (
              <p className="ex-dim">
                Practice. {player ? 'It counts nowhere.' : <><SignInLink className="ac-link" /> to put it on the board.</>}
              </p>
            ) : v.kind === 'kit' && v.done?.gear ? (
              <div className="ex-earned">
                <p>
                  <b>+{v.done.earned}</b> credits
                </p>
                {!gear || !want ? null : gear.coins >= want.cost ? (
                  <button type="button" className="ac-btn ac-btn--quiet" data-tap="" disabled={buying !== ''} onClick={() => void buy(want.id)}>
                    Get {gearName(want.id, gear.kit)} for {want.cost}
                  </button>
                ) : (
                  <p className="ex-dim">
                    {want.cost - gear.coins} more for {gearName(want.id, gear.kit)}
                  </p>
                )}
              </div>
            ) : v.done?.place ? (
              <p className="ex-dim">
                {best ? 'Your best yet. ' : ''}
                {ordinal(v.done.place)} of {v.done.of} today.
              </p>
            ) : (
              <p className="ex-dim">{v.run === 'sending' ? 'Handing it in…' : v.problem || 'Handed in.'}</p>
            )}
            {trouble ? <p className="ex-dim">{trouble}</p> : null}
            <div className="ex-keys">
              {v.unsent ? (
                <button type="button" className="ac-btn" data-tap="" onClick={() => void soloRef.current?.finish()}>
                  Send it again
                </button>
              ) : (
                <button type="button" className="ac-btn" data-tap="" disabled={v.run !== 'over'} onClick={() => go(v.kind)}>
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
              {home.error || trouble ? <Notice tone="bad">{home.error || trouble}</Notice> : null}
              <div className="ex-doors">
                <button type="button" className="ac-btn ex-play" disabled={mode === 'wait' || !drawn} onClick={() => sit('kit')}>
                  Play
                  <small>{YEAR[gear?.kit['year'] ?? 0]} year</small>
                </button>
                <button type="button" className="ac-btn ac-btn--quiet ex-play" disabled={mode === 'wait' || !drawn} onClick={() => sit('plain')}>
                  Today&apos;s exam
                  <small>{home.data?.today != null ? `You have ${exam.gpaText(home.data.today)}` : 'The same one for everybody'}</small>
                </button>
              </div>
              {mode === 'practice' && !player ? (
                <p className="ex-foot">
                  This is practice. <SignInLink className="ac-link" /> to get on the board.
                </p>
              ) : null}
              {mode === 'counted' && gear ? <Bookbag gear={gear} busy={buying} onBuy={(id) => void buy(id)} /> : null}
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
