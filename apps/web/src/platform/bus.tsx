'use client';

// apps/web — the Last Bus room (docs/LAST_BUS.md): the lobby, a run and its result, on one page. The
// stop is drawn by `bus-scene` and the run is kept by `run-client`; this file is the screen around
// them. While a run is on, the clock and the points are written straight to the page every frame.
//
// A visitor's runs are practice. A signed-in student's are scored by the server. A result never leads
// to a shop. Keyboard: the arrows or WASD shove, Space squeezes through the doors.
import './bus.css';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { bus, runs } from '@quad/core';
import { useApi } from './api';
import type { SceneEvent, StopScene } from './bus-scene';
import { feel, play } from './feed-juice';
import { How } from './howto';
import { QuitKey, useInPlay } from './in-play';
import { Avatar } from './pixels';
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

const OPEN = { open: true } as const;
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

/** The computer going for the bus, for the stop behind the lobby. It starts over when it is done. */
function attract(onFresh: () => void): (now: number) => bus.State {
  let seed = 5;
  let state = bus.start(seed);
  let last: number | null = null;
  let owed = 0;
  return (now) => {
    // A tab left in the background comes back to where it was, not to a minute of catching up.
    const passed = last === null ? 0 : Math.min(100, Math.max(0, now - last));
    last = now;
    owed += passed;
    while (owed >= runs.TICK_MS) {
      owed -= runs.TICK_MS;
      if (state.phase === 'over' || state.bus > 2) {
        seed += 1;
        state = bus.start(seed);
        onFresh();
      }
      const did = bus.bot(state, 18);
      if (did) bus.touch(state, did);
      bus.step(state);
    }
    return state;
  };
}

/** What happened, in the fewest words, where it happened. */
function said({ fx }: SceneEvent): { readonly text: string; readonly tone: 'good' | 'bad' | 'plain' } | null {
  if (fx.t === 'fall') return fx.points === 0 ? null : fx.points < 0 ? { text: String(fx.points), tone: 'bad' } : { text: fx.link > 2 ? `×${fx.link} +${fx.points}` : `+${fx.points}`, tone: fx.link > 2 || fx.points >= bus.PTS.prof ? 'good' : 'plain' };
  if (fx.t === 'gasp') return { text: 'That was your professor', tone: 'good' };
  if (fx.t === 'back') return { text: 'Nope', tone: 'bad' };
  if (fx.t === 'slip') return { text: 'Coffee', tone: 'bad' };
  return null;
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
  const [drawn, setDrawn] = useState(true);
  const [news, setNews] = useState('');

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const hud = useRef<Partial<Record<'clock' | 'points' | 'bus' | 'big' | 'taps', HTMLElement | null>>>({});
  const sceneRef = useRef<StopScene | null>(null);
  const soloRef = useRef<Solo<bus.State> | null>(null);
  const counts = useRef(false);
  const reload = useRef(home.reload);
  const aim = useRef<{ x: number; y: number } | null>(null);
  const pull = useRef<{ id: number; x: number; y: number; spent: boolean } | null>(null);
  const wanted = useRef<{ nums: readonly number[]; until: number } | null>(null);
  const shoved = useRef(false);
  /** The quit question is up: the run stands still under it, whatever the tab does. */
  const asking = useRef(false);

  useEffect(() => {
    counts.current = mode === 'scored';
    reload.current = home.reload;
  });

  const phase: RunPhase = d?.phase ?? 'idle';
  const live = phase === 'playing' || phase === 'sending' || phase === 'over';
  // A run on the clock is not left by accident (docs/FRONTEND.md §9h).
  useInPlay(phase === 'playing');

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

  const onEvent = useRef<(e: SceneEvent) => void>(() => undefined);
  useEffect(() => {
    onEvent.current = (e) => {
      // The lobby's stop is the computer: it makes no noise and says nothing.
      if (!soloRef.current?.state) return;
      const { fx } = e;
      const word = said(e);
      if (word) float(e.x, e.y - (fx.t === 'gasp' ? 34 : 0), word.text, word.tone);
      if (fx.t === 'shove') play('turn');
      else if (fx.t === 'fall') feel(fx.points < 0 ? 'wrong' : fx.link > 2 ? 'right' : 'tap');
      else if (fx.t === 'squeeze') feel('tap');
      else if (fx.t === 'back' || fx.t === 'slip') feel('wrong');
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
        if (solo.phase === 'over') reload.current();
        setD({ phase: solo.phase, practice: solo.practice, done: solo.done, problem: solo.problem, unsent: solo.unsent, score: solo.score, caught: s?.caught ?? 0, floored: s?.floored ?? 0, chain: s?.chain ?? 0, lost: s && s.caught < bus.BUSES ? Math.max(0, s.points) : 0 });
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
      if (solo && want) {
        if (now > want.until) wanted.current = null;
        else if (solo.act(want.nums)) {
          wanted.current = null;
          shoved.current = true;
        }
      }
      const run = solo?.state ? solo.frame(now) : null;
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
      const { clock, points, bus: no, taps } = hud.current;
      const left = Math.max(0, bus.shutsAt(run.bus) - run.t);
      write(clock, run.phase === 'board' ? String(Math.ceil(left / runs.TPS)) : run.phase === 'ride' ? 'On' : '0');
      if (write(points, many(run.banked + (run.phase === 'board' ? Math.max(0, run.points) : 0)))) points?.animate([{ transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 140, easing: 'ease-out' });
      write(no, `${run.bus}/${bus.BUSES}`);
      if (run.bus !== busWas) {
        busWas = run.bus;
        setNews(`Bus ${run.bus} of ${bus.BUSES}. ${Math.round(bus.shutsAt(run.bus) / runs.TPS)} seconds.`);
      }
      const need = run.phase === 'board' && bus.atDoor(run) ? bus.tapsLeft(run) : 0;
      write(taps, need > 0 ? String(need) : '');
      mark('tempo', run.phase === 'board' && run.t >= bus.closesAt(run.bus) ? 'closing' : null);
      // What to do, said until it has been done once.
      mark('cue', run.phase !== 'board' ? null : need > 0 ? 'tap' : run.bus === 1 && !shoved.current ? 'shove' : null);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  function want(nums: readonly number[]): void {
    wanted.current = { nums, until: performance.now() + (nums.length ? KEEP_MS : 60) };
  }
  const shove = (dx: number, dy: number): void => want(shoveOf(dx, dy));

  const playing = (): boolean => soloRef.current?.phase === 'playing';
  function down(e: ReactPointerEvent<HTMLCanvasElement>): void {
    if (!playing() || pull.current) return;
    e.preventDefault();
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
    if (!p || p.id !== e.pointerId || !playing()) return;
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
      if (soloRef.current?.state) e.preventDefault();
    };
    canvas.addEventListener('touchstart', hold, { passive: false });
    return () => canvas.removeEventListener('touchstart', hold);
  }, []);

  useEffect(() => {
    const held = new Set<string>();
    const name = (e: KeyboardEvent): string => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
    const onDown = (e: KeyboardEvent): void => {
      if (soloRef.current?.phase !== 'playing' || e.metaKey || e.ctrlKey || e.altKey) return;
      const key = name(e);
      if (key === ' ') {
        if (e.target instanceof HTMLButtonElement) return;
        e.preventDefault();
        if (!e.repeat) wanted.current = { nums: [], until: performance.now() + 60 };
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
    const onUp = (e: KeyboardEvent): void => void held.delete(name(e));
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

  function start(): void {
    wanted.current = null;
    aim.current = null;
    pull.current = null;
    setNews('');
    void soloRef.current?.play();
  }

  const standing = home.data ?? null;
  const all = (d?.caught ?? 0) === bus.BUSES;
  const best = d?.done && d.done.score > 0 && (d.done.before === null || d.done.score > d.done.before);
  const result = phase === 'over' || phase === 'sending';

  return (
    <div className="lb" style={roomStyle('bus')} {...(live ? { 'data-live': '' } : {})}>
      <title>Last Bus · Afterclass</title>
      <p className="ac-sr" role="status">
        {result ? `${all ? 'You caught every bus.' : `You caught ${d?.caught ?? 0} of ${bus.BUSES} buses.`} ${many(d?.score ?? 0)} points.` : news}
      </p>
      <div className="lb-stage" ref={stageRef}>
        <canvas className="lb-canvas" ref={canvasRef} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-hidden="true" />
        {drawn ? null : <p className="lb-blank">This device can&apos;t draw the bus stop.</p>}
        <div className="lb-fx" ref={fxRef} aria-hidden="true" />

        {live ? null : (
          <>
            <div className="lb-title">
              <h1>Last Bus</h1>
              <p>Shove your way on.</p>
            </div>
            {mode === 'practice' || mode === 'scored' ? <How id="bus" data={OPEN} unasked={mode === 'scored' && phase === 'idle'} corner /> : null}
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
                <small>Bus</small>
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
            {phase === 'playing' ? (
              <>
                <p className="lb-cue lb-cue--shove">
                  <i aria-hidden="true" />
                  Swipe to shove
                </p>
                <p className="lb-cue lb-cue--tap">
                  <b
                    ref={(el) => {
                      hud.current.taps = el;
                    }}
                  />
                  Tap to squeeze in
                </p>
                <QuitKey
                  className="lb-quit"
                  cost={d?.practice ? 'Practice. It counts nowhere.' : 'This run is not scored.'}
                  onQuit={() => soloRef.current?.leave()}
                  onAsk={(open) => {
                    asking.current = open;
                    soloRef.current?.hold(open || document.hidden);
                  }}
                />
              </>
            ) : null}
          </>
        ) : null}

        {result && d ? (
          <div className="lb-over" data-result={all ? 'all' : 'some'}>
            <p className="lb-verdict">{all ? 'All five' : d.caught === 0 ? 'It left' : 'Stranded'}</p>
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
                <dt>Best chain</dt>
                <dd>{d.chain}</dd>
              </div>
            </dl>
            {d.unsent ? (
              <button type="button" className="ac-btn" onClick={() => void soloRef.current?.finish()}>
                Send it again
              </button>
            ) : null}
            <div className="lb-keys">
              <button type="button" className={d.unsent ? 'ac-btn ac-btn--quiet' : 'ac-btn'} disabled={phase === 'sending'} onClick={start}>
                Again
              </button>
              <button type="button" className="ac-btn ac-btn--quiet" disabled={phase === 'sending'} onClick={() => soloRef.current?.leave()}>
                Done
              </button>
            </div>
            {d.practice ? (
              <p className="lb-foot">
                <SignInLink className="ac-link" /> to get on today&apos;s board.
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
              <button type="button" className="ac-btn lb-play" disabled={mode === 'wait' || phase === 'dealing' || !drawn} onClick={start}>
                {phase === 'dealing' ? 'Here it comes…' : 'Play'}
              </button>
              {mode === 'scored' && standing ? (
                <section className="lb-board" aria-label="Today's best">
                  <h2>
                    Today
                    {standing.best !== null ? <span>Your best {many(standing.best)}</span> : null}
                  </h2>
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
                  ) : (
                    <p>Nobody has caught one yet today.</p>
                  )}
                </section>
              ) : null}
              {mode === 'practice' && !player ? (
                <p className="lb-foot">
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
