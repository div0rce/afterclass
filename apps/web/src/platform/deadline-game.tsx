'use client';

// apps/web — Drunk Deadline itself (docs/DEADLINE.md): the lobby, a round and its result, on one page.
// The desk is drawn by `deadline-scene`, the round is kept by `run-client`, and the rules are
// `deadline` in @quad/core, which the server plays again to work the score out. This file is the hands:
// what a thumb, a mouse or a keyboard asks each of them to do.
//
// Each thumb moves the arm on its own side; letting go brings the hand down. Keyboard: W A S D and E
// for the left hand, the arrows and Enter for the right, Space for the head.
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { deadline as dl, runs, type platform } from '@quad/core';
import { api } from './api';
import { handsOff } from './deadline-hands';
import { createDesk, drawFace, type Desk, type DeskEvent } from './deadline-scene';
import { feel, play, setPref, usePref } from './feed-juice';
import { LESSON, lessonOn } from './deadline-lesson';
import { Practice } from './first-play';
import { CoachMark, ReplayKey, useFirstPlay } from './first-play-ui';
import { QuitKey, useInPlay } from './in-play';
import { usePlayer } from './player';
import { Nights, nightWords } from './deadline-nights';
import { Solo, type RunPhase } from './run-client';
import { Avatar } from './pixels';
import { ordinal } from './social';
import { Notice } from './ui';

type Shown = Pick<Solo<dl.State>, 'phase' | 'done' | 'problem' | 'unsent'> & { readonly end: dl.State | null };

const two = (n: number): string => n.toLocaleString('en-US');

/** What to do now, in a few words beside the thing to do it to. */
export function cueOf(s: dl.State): string {
  if (s.phase === 'email') return s.caught.length === 0 ? 'Email the professor: grab five nice words' : `${s.caught.map((w) => dl.WORDS[w]?.text).join(' ')} ${'_ '.repeat(dl.CATCH - s.caught.length)}`.trim();
  if (s.phase !== 'play') return '';
  if (s.asleep) return dl.NUDGES - s.nudges === 1 ? 'Once more' : 'Tap your head. Wake up';
  if (s.drop > 62) return 'Tap your head';
  if (s.ring > 0) return 'Slap the phone quiet';
  if (s.step === 'lid') {
    if (s.hands.some((h) => h.grip === 'lid')) return s.hands.some((h) => h.grip === 'corner') ? 'Keep pulling' : 'Hold the corner down too';
    return s.hands.some((h) => h.grip === 'corner') ? 'Now pull the lid up' : 'Hold the corner down';
  }
  if (s.step === 'write') return s.typed === 0 ? (s.trouble === 'cat' ? 'Slap eight keys around the cat' : 'Slap any eight keys') : `${dl.keysOf(s) - s.typed} more`;
  if (s.step === 'tabs') return 'Find History 101';
  if (s.step === 'file') return s.hands.some((h) => h.grip === 'file') ? 'Let go over the box' : 'Drag the file into the box';
  return 'Press Submit';
}

/** What got you, for a round that never went in. */
export function whyLate(s: dl.State): string {
  if (s.faces >= 3) return `You slept on the keyboard ${s.faces} times.`;
  const left = dl.keysOf(s) - s.typed;
  const why: Readonly<Record<dl.Step, string>> = {
    lid: 'The laptop never opened.',
    write: `You were ${left} ${left === 1 ? 'key' : 'keys'} short.`,
    tabs: 'You never found the class page.',
    file: 'The file never landed in the box.',
    submit: 'You were one button away.',
  };
  return why[s.step];
}

/** How far behind the next player of today this player's best of today is, from the board as the server last sent it. */
export function chase(top: readonly runs.RunRow[]): string {
  const at = top.findIndex((r) => r.you);
  const ahead = top[at - 1];
  const you = top[at];
  if (!ahead || !you) return '';
  const by = ahead.score - you.score;
  return by === 0 ? `Level with @${ahead.player.handle}` : `${two(by)} behind @${ahead.player.handle}`;
}

/** What is said aloud, once each time it changes. */
function saidOf(s: dl.State | null, phase: RunPhase): string {
  if (phase !== 'playing' || !s) return '';
  return s.phase === 'email' ? 'Midnight. Grab five nice words.' : cueOf(s).replace(/^\d+ more$/, '');
}

/** A passable player, for the desk behind the lobby. */
function attract(reduced: boolean, night: number): (now: number) => dl.State {
  const n = dl.TROUBLES.length;
  let seed = runs.seedFor(n, 11, night);
  let state = dl.start(seed);
  const tick = (): void => {
    for (const did of dl.bot(state, 10)) dl.touch(state, did);
    dl.step(state);
  };
  // It opens on somebody already typing.
  while (state.typed < 3) tick();
  let last: number | null = null;
  return (now) => {
    if (reduced) return state;
    last ??= now;
    if (now - last > 1_000) last = now;
    for (; now - last >= runs.TICK_MS; last += runs.TICK_MS) {
      if (state.phase === 'over') state = dl.start((seed += n));
      tick();
    }
    return state;
  };
}

interface Held {
  readonly hand: 0 | 1;
  x: number;
  y: number;
}
const KEYS: Readonly<Record<string, readonly [hand: 0 | 1, dx: number, dy: number]>> = {
  KeyW: [0, 0, -1], KeyA: [0, -1, 0], KeyS: [0, 0, 1], KeyD: [0, 1, 0],
  ArrowUp: [1, 0, -1], ArrowLeft: [1, -1, 0], ArrowDown: [1, 0, 1], ArrowRight: [1, 1, 0],
};
const LET_GO: Readonly<Record<string, 0 | 1>> = { KeyE: 0, Enter: 1, NumpadEnter: 1 };
/** Units of the desk a second, for a hand moved by keys. */
const KEY_SPEED = 760;

interface Aim {
  x: number;
  y: number;
  on: boolean;
}

/** Tell the round where each hand is wanted now. The rules take as many of these as a hand can follow. */
function reach(solo: Pick<Solo<dl.State>, 'act'>, held: Iterable<Held>, keys: Iterable<string>, aim: readonly [Aim, Aim], passed: number): void {
  for (const p of held) solo.act([0, p.hand, p.x, p.y]);
  for (const code of keys) {
    const key = KEYS[code];
    if (!key) continue;
    const a = aim[key[0]];
    a.on = true;
    a.x = Math.max(0, Math.min(dl.WIDE, a.x + key[1] * KEY_SPEED * passed));
    a.y = Math.max(0, Math.min(dl.DEEP, a.y + key[2] * KEY_SPEED * passed));
  }
  for (const i of [0, 1] as const) if (aim[i].on) solo.act([0, i, Math.round(aim[i].x), Math.round(aim[i].y)]);
}

export function DeadlineGame({ home, reload }: { readonly home: runs.RunHome; readonly reload: () => void }): ReactElement {
  const { player } = usePlayer();
  // The server names it: the iPhone app has a name of its own for this game (ADR-0062).
  const name = home.name ?? 'Deadline';
  const tonight = home.nights?.tonight ?? 0;
  const sound = usePref('sound');
  const [d, setD] = useState<Shown>({ phase: 'idle', done: null, problem: '', unsent: false, end: null });
  const [drawn, setDrawn] = useState(true);
  // The first play: a practice round, and the round as the coach last looked at it.
  const first = useFirstPlay(LESSON, true);
  const [lesson, setLesson] = useState<{ readonly round: Practice<dl.State>; readonly seen: dl.State } | null>(null);
  const [said, setSaid] = useState('');
  const [next, setNext] = useState<{ readonly name: string; readonly url: string } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const faceRef = useRef<HTMLCanvasElement>(null);
  const clockRef = useRef<HTMLElement>(null);
  const cueRef = useRef<HTMLParagraphElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const deskRef = useRef<Desk | null>(null);
  const soloRef = useRef<Solo<dl.State> | null>(null);
  const lessonRef = useRef<Practice<dl.State> | null>(null);
  const pointers = useRef(new Map<number, Held>());
  const keys = useRef(new Set<string>());
  const aim = useRef<[Aim, Aim]>([{ x: 200, y: 1000, on: false }, { x: 600, y: 1000, on: false }]);
  const again = useRef(reload);
  useEffect(() => {
    again.current = reload;
  });

  const { phase, end } = d;
  const live = phase !== 'idle' || lesson !== null;
  const teaching = lesson !== null && lesson.round.coach.phase === 'teaching';
  // A round on the clock is not left by accident (docs/FRONTEND.md §9h). The practice round's way out is its Skip, and the browser's Back is that.
  useInPlay(phase === 'playing' || teaching, teaching ? unteach : undefined);

  const letGoAll = useCallback((): void => {
    // The round is told first, as a lifted finger tells it. Then the page forgets its own fingers.
    handsOff(soloRef.current);
    pointers.current.clear();
    keys.current.clear();
    for (const a of aim.current) a.on = false;
  }, []);

  useEffect(() => {
    const solo = new Solo<dl.State>(dl.RULES, {
      counts: () => true,
      onChange: () => {
        const { done, problem, unsent, state } = solo;
        if (solo.phase !== 'playing') letGoAll();
        setD({ phase: solo.phase, done, problem, unsent, end: solo.phase === 'sending' || solo.phase === 'over' ? state : null });
        if (solo.phase === 'over') again.current();
      },
    });
    soloRef.current = solo;
    return () => {
      solo.close();
      soloRef.current = null;
    };
  }, [letGoAll]);

  // The desk, and every frame of it.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const onEvent = (e: DeskEvent): void => {
      // The lobby's desk plays itself, and makes no noise.
      if (!soloRef.current?.state && !lessonRef.current) return;
      if (e.t === 'key' || e.t === 'grab' || e.t === 'catch' || e.t === 'lift') feel('tap');
      else if (e.t === 'slap') play('turn');
      else if (e.t === 'step' || e.t === 'wake') feel('right');
      else if (e.t === 'face' || e.t === 'wrong' || e.t === 'missed' || e.t === 'midnight') feel('wrong');
      else if (e.t === 'sent') feel('mark');
    };
    let desk: Desk;
    try {
      desk = createDesk(canvas, { reduced, onEvent });
    } catch {
      queueMicrotask(() => setDrawn(false));
      return undefined;
    }
    deskRef.current = desk;
    const demo = attract(reduced, tonight);
    const faceCtx = faceRef.current?.getContext('2d') ?? null;
    let raf = 0;
    let last = 0;
    let stillFor = 0;
    let shape = '';
    /** Where the coach last pointed, in the stage's pixels. */
    let pointed = { x: 0, y: 0 };
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const solo = soloRef.current;
      const taught = lessonRef.current;
      const playing = taught ?? (solo?.phase === 'playing' ? solo : null);
      if (playing) reach(playing, pointers.current.values(), keys.current, aim.current, Math.min(0.1, (now - last) / 1000));
      last = now;
      const state = taught ? taught.frame(now) : solo?.state ? solo.frame(now) : null;
      // A desk nobody is at, for a player who asked for less motion, is drawn while it settles and then once a second.
      const size = `${canvas.clientWidth}x${canvas.clientHeight}`;
      if (state || !reduced || size !== shape) stillFor = 0;
      shape = size;
      stillFor += 1;
      if (stillFor > 30 && stillFor % 60 !== 0) return;
      desk.frame({ now, state: state ?? demo(now), mode: state ? 'play' : 'lobby' });
      if (!state) return;
      if (clockRef.current && clockRef.current.textContent !== dl.clockText(state)) clockRef.current.textContent = dl.clockText(state);
      if (faceCtx) drawFace(faceCtx, faceCtx.canvas.width, state, now, reduced);
      const stage = stageRef.current;
      if (stage) {
        stage.dataset['step'] = state.phase === 'play' ? state.step : state.phase;
        stage.dataset['page'] = String(state.tabs.indexOf(0));
        if (dl.darkness(state) === 1) stage.dataset['dark'] = '';
        else delete stage.dataset['dark'];
        if (state.phase === 'play' && state.limit - state.t < 20 * runs.TPS) stage.dataset['soon'] = '';
        else delete stage.dataset['soon'];
      }
      if (taught) {
        // The line follows what it is about, a few pixels at a time and not sixty times a second.
        const point = taught.coach.step?.point;
        const at = typeof point === 'function' ? point(state) : null;
        if (!at || Math.hypot(at.x - pointed.x, at.y - pointed.y) < 6) return;
        pointed = at;
        setLesson((was) => was && { ...was, seen: { ...state } });
        return;
      }
      place(state, desk);
      setSaid(saidOf(state, solo?.phase ?? 'idle'));
    };
    /** The cue hangs by the thing it is about, and never over the top row or off the side. */
    const place = (s: dl.State, on: Desk): void => {
      const el = cueRef.current;
      if (!el) return;
      const cue = soloRef.current?.phase === 'playing' ? cueOf(s) : '';
      if (el.textContent !== cue) el.textContent = cue;
      el.dataset['head'] = s.phase === 'play' && (s.asleep || s.drop > 62) ? '' : 'no';
      const head = el.dataset['head'] === '';
      const lid = s.phase === 'play' && s.step === 'lid';
      const at = head ? dl.headY(s) - 196 : lid ? Math.min(dl.lidY(s.lid) - 96, 620) : 236;
      const top = (topRef.current?.offsetHeight ?? 0) + 4;
      const [x, y] = on.toPage(head ? dl.headX(s) : 400, at);
      const half = el.offsetWidth / 2;
      el.style.transform = `translate(${Math.round(Math.max(half + 8, Math.min(canvas.clientWidth - half - 8, x)) - half)}px, ${Math.round(Math.max(top, y - el.offsetHeight))}px)`;
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      deskRef.current = null;
      desk.dispose();
    };
  }, [tonight]);

  const spot = (e: ReactPointerEvent<HTMLCanvasElement>): readonly [number, number] => {
    const at = e.currentTarget.getBoundingClientRect();
    const [x, y] = deskRef.current?.toDesk(e.clientX - at.left, e.clientY - at.top) ?? [0, 0];
    return [Math.round(Math.max(0, Math.min(dl.WIDE, x))), Math.round(Math.max(0, Math.min(dl.DEEP, y)))];
  };
  const down = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const solo = onDesk();
    const s = solo?.state;
    if (!solo || !s) return;
    e.preventDefault();
    const [x, y] = spot(e);
    const dx = x - dl.headX(s);
    const dy = y - dl.headY(s);
    // The whole head when it is down; less of it while there are still keys to be reached beside it.
    const r = s.asleep ? dl.HEAD_R + 40 : 130;
    if ((s.asleep || s.drop > 28) && dx * dx + dy * dy < r * r) {
      solo.act([2]);
      return;
    }
    const mine: 0 | 1 = x < dl.WIDE / 2 ? 0 : 1;
    const busy = [...pointers.current.values()].map((p) => p.hand);
    const hand = busy.includes(mine) ? ((1 - mine) as 0 | 1) : mine;
    if (busy.includes(hand)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { hand, x, y });
    solo.act([0, hand, x, y]);
  };
  const moved = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const p = pointers.current.get(e.pointerId);
    if (p) [p.x, p.y] = spot(e);
  };
  const up = (e: ReactPointerEvent<HTMLCanvasElement>): void => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    pointers.current.delete(e.pointerId);
    onDesk()?.act([1, p.hand]);
  };

  // On a phone a drag in from the screen's edge goes back a page. Not from the desk, mid-round.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const hold = (e: TouchEvent): void => {
      if (lessonRef.current || soloRef.current?.phase === 'playing') e.preventDefault();
    };
    canvas.addEventListener('touchstart', hold, { passive: false });
    return () => canvas.removeEventListener('touchstart', hold);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const solo = lessonRef.current ?? (soloRef.current?.phase === 'playing' ? soloRef.current : null);
      if (!solo || e.metaKey || e.ctrlKey || e.altKey) return;
      const onButton = e.target instanceof HTMLButtonElement;
      if (e.type === 'keyup') {
        keys.current.delete(e.code);
        return;
      }
      if (e.code === 'Space' && !onButton) {
        e.preventDefault();
        if (!e.repeat) solo.act([2]);
        return;
      }
      if (KEYS[e.code]) {
        e.preventDefault();
        keys.current.add(e.code);
        return;
      }
      const hand = LET_GO[e.code];
      if (hand === undefined || e.repeat || (onButton && e.code === 'Enter')) return;
      e.preventDefault();
      const a = aim.current[hand];
      // A hand that is not out yet goes back to where it was last, and comes down there.
      if (!a.on) solo.act([0, hand, Math.round(a.x), Math.round(a.y)]);
      a.on = false;
      for (const [code, [of]] of Object.entries(KEYS)) if (of === hand) keys.current.delete(code);
      solo.act([1, hand]);
    };
    const away = (): void => keys.current.clear();
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    window.addEventListener('blur', away);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', away);
    };
  }, []);

  // The next game is one tap from the result: whatever else is open.
  useEffect(() => {
    if (phase !== 'sending' || next) return;
    void api<platform.ArcadeResponse>('GET', '/api/v1/arcade').then((res) => {
      const open = res.data ? [...(res.data.daily ? [{ name: 'Daily', url: '/daily' }] : []), ...res.data.shelf.flatMap((c) => (c.url ? [{ name: c.name, url: c.url }] : []))] : [];
      setNext(open[0] ?? null);
    });
  }, [phase, next]);

  /** The round the hands are in: the practice one while there is one. */
  function onDesk(): Pick<Solo<dl.State>, 'act' | 'state'> | null {
    return lessonRef.current ?? (soloRef.current?.phase === 'playing' ? soloRef.current : null);
  }
  const ready = (): void => {
    // The thumb that pressed Play is on the desk a moment later: the button must not keep the keyboard.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    letGoAll();
    aim.current = [{ x: 200, y: 1000, on: false }, { x: 600, y: 1000, on: false }];
  };
  const start = (): void => {
    unteach();
    ready();
    void soloRef.current?.play();
  };
  const teach = (): void => {
    ready();
    const place = (x: number, y: number): { x: number; y: number } => {
      const [px, py] = deskRef.current?.toPage(x, y) ?? [0, 0];
      return { x: px, y: py };
    };
    const round = new Practice<dl.State>(dl.PRACTICE, lessonOn(place), () => setLesson((was) => was && { ...was, seen: { ...round.state } }));
    lessonRef.current = round;
    setLesson({ round, seen: { ...round.state } });
  };
  /** The practice round is over, or was left. Either way it was offered, and is not offered again. */
  function unteach(): void {
    if (!lessonRef.current) return;
    lessonRef.current = null;
    setLesson(null);
    letGoAll();
    first.seen();
  }

  const points = end ? dl.points(end) : null;
  const sent = end !== null && end.left !== null;
  const score = d.done?.score ?? (end ? dl.score(end) : 0);
  const best = d.done && sent && (d.done.before === null || score > d.done.before);

  return (
    <div className="dl-room" {...(live ? { 'data-live': '' } : {})}>
      <title>{`${name} · Afterclass`}</title>
      <p className="ac-sr" role="status">
        {end ? (sent ? `Submitted at ${dl.clockText(end)}. ${score} points.` : `Late. ${whyLate(end)}`) : said}
      </p>
      <div className="dl-stage" ref={stageRef} data-room="">
        <canvas className="dl-canvas" ref={canvasRef} aria-hidden="true" onPointerDown={down} onPointerMove={moved} onPointerUp={up} onPointerCancel={up} onContextMenu={(e) => e.preventDefault()} />
        {drawn ? null : <p className="dl-blank">This device can&apos;t draw the desk.</p>}

        {live ? null : (
          <div className="dl-title">
            <h1>{name}</h1>
            <p>It&apos;s 11:57. Submit it.</p>
          </div>
        )}

        <div className="dl-top" ref={topRef} hidden={phase !== 'playing' && phase !== 'dealing'}>
          {/* Not in the practice round: the browser's Back is its Skip key's then. */}
          {lesson ? null : (
            <QuitKey
              className="dl-plate"
              cost="This round is not scored."
              onQuit={() => soloRef.current?.leave()}
              onAsk={(open) => {
                // Both hands come off the desk, and the clock stands still while the question is up.
                if (open) letGoAll();
                soloRef.current?.hold(open);
              }}
            />
          )}
          <div className="dl-clock">
            <canvas ref={faceRef} width={96} height={96} aria-hidden="true" />
            <b role="timer" ref={clockRef}>
              11:57:00
            </b>
          </div>
          <button type="button" className="dl-plate" aria-pressed={sound} onClick={() => setPref('sound', !sound)}>
            {sound ? 'Sound' : 'Muted'}
          </button>
        </div>
        {lesson ? <CoachMark coach={lesson.round.coach} state={lesson.seen} stage={stageRef} onPlay={start} onSkip={unteach} /> : null}
        {live ? null : <ReplayKey title="How to play" onReplay={teach} />}
        <p className="dl-cue" ref={cueRef} aria-hidden="true" hidden={phase !== 'playing'} />

        {end ? (
          <div className="dl-over" data-result={sent ? 'sent' : 'late'}>
            <p className="dl-verdict">{sent ? 'Submitted' : 'Late'}</p>
            <p className="dl-line">{sent ? `${dl.clockText(end)}. Nobody read it.` : whyLate(end)}</p>
            {sent && points ? (
              <>
                <p className="dl-score">
                  <b>{two(score)}</b>
                  {best ? <span>New best</span> : null}
                </p>
                <dl className="dl-parts">
                  {([['It went in', points.submit], ['Time left', points.time], ['Clean sentence', points.clean], ['Face off the keys', points.awake]] as const).map(([name, n]) => (
                    <div key={name} {...(n === 0 ? { 'data-none': '' } : {})}>
                      <dt>{name}</dt>
                      <dd>{n === 0 ? '0' : `+${two(n)}`}</dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : null}
            {d.problem ? <Notice tone="bad">{d.problem}</Notice> : null}
            <p className="dl-place">{phase === 'sending' ? 'Sending…' : d.done?.place && sent ? [`${ordinal(d.done.place)} of ${two(d.done.of)} today`, chase(home.top)].filter(Boolean).join('. ') : ' '}</p>
            {home.nights ? <p className="dl-next">{`Tomorrow: ${nightWords(tonight + 1)}`}</p> : null}
            <div className="dl-keys">
              {d.unsent ? (
                <button type="button" className="ac-btn" onClick={() => void soloRef.current?.finish()}>
                  Send again
                </button>
              ) : null}
              <button type="button" className={d.unsent ? 'ac-btn ac-btn--quiet' : 'ac-btn'} disabled={phase === 'sending'} onClick={start}>
                Again
              </button>
              <Link className="ac-btn ac-btn--quiet" href={next?.url ?? '/arcade'}>
                {next ? 'Next game' : 'Arcade'}
              </Link>
              <button type="button" className="dl-done" onClick={() => soloRef.current?.leave()}>
                Done
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {live ? null : (
        <div className="dl-lobby">
          {d.problem ? <Notice tone="bad">{d.problem}</Notice> : null}
          <button type="button" className="ac-btn dl-play" disabled={!drawn} onClick={first.due ? teach : start}>
            Play
          </button>
          {home.nights ? <Nights nights={home.nights} /> : null}
          <p className="dl-how">W A S D and E. Arrows and Enter. Space for your head.</p>
          {home.top.length > 0 ? (
            <ol className="dl-board" aria-label="Today">
              {home.top.map((r) => (
                <li key={r.player.handle} {...(r.you ? { 'data-you': '' } : {})}>
                  <i>{r.place}</i>
                  <Avatar card={r.player} size={32} />
                  <span>@{r.player.handle}</span>
                  <b>{two(r.score)}</b>
                </li>
              ))}
            </ol>
          ) : null}
          {player && home.best !== null ? <p className="dl-best">Your best {two(home.best)}</p> : null}
        </div>
      )}
    </div>
  );
}
