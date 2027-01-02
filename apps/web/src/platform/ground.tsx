'use client';

// apps/web — the Common Ground room (docs/GROUND.md): the camp, the evening spent gathering and
// how it ended, on one page. The wood is drawn by `ground-scene`, the words come from `ground-words`, and
// the server decides everything: this file shows the `View` it was last sent and sends back where the
// player walked, a word, a 0 or a 1 and a number.
//
// The evening is played here tick by tick with the same rules the server replays it by. Keyboard: the
// arrows or WASD walk, and every key on the page is a button.
import './ground.css';
import { useCallback, useEffect, useReducer, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { character, ground as g } from '@quad/core';
import { api, remember, useApi, type ApiResult } from './api';
import { feel, play, useCalm } from './feed-juice';
import { Coach } from './first-play';
import { CoachMark, ReplayKey, useFirstPlay } from './first-play-ui';
import { LESSON, aimOf } from './ground-lesson';
import { lightGone, move, partOf, passTime, practiceView, startPractice, type Practice } from './ground-practice';
import type { Painter, Scene } from './ground-scene';
import {
  PLACE_LINES, PLACE_NAMES, askLine, deedOf, endingLine, morningLine, mostOf, needLine, nextLine, optionWords, shortLine, shortName, skyLine, some, truthLine, visitorWords, whoOf, whomOf, wolvesLine, wordLine,
} from './ground-words';
import { QuitKey, useInPlay } from './in-play';
import { bleed } from './native';
import { Avatar } from './pixels';
import { NextGame } from './next-game';
import { usePlayer } from './player';
import { Menu, MenuItem, seg, useConfirm, useReport } from './social';
import { Notice, SignInLink, roomStyle } from './ui';

const PATH = '/api/v1/ground';
/** How often the page asks while it waits: soon at first, then less. */
const SOON_MS = 1_500;
const LATER_MS = 8_000;
const SOON_FOR_MS = 60_000;
/** A thumb closer to where it came down than this is standing still. */
const DEAD_ZONE = 10;
const VISITOR = character.STARTERS[0]!;
/** The way back, as the top of the stage draws it: a link out of a camp, and the question out of an evening. */
const BACK_MARK = (
  <svg viewBox="0 0 9 9" width="18" height="18" shapeRendering="crispEdges" aria-hidden="true">
    <path d="M5 0h2v2H5zM3 2h2v1H3zM2 3h2v3H2zM3 6h2v1H3zM5 7h2v2H5z" fill="currentColor" />
  </svg>
);
/** Who stands at the other fire before anybody does: never the player's own face. */
const otherThan = (look: string): string => character.STARTERS.find((s) => s !== look && s !== VISITOR) ?? VISITOR;

/** An evening under way: on this page's clock, and by the server's rules. */
interface Evening {
  readonly day: number;
  readonly clearing: g.Clearing;
  readonly run: g.Run;
  readonly turns: [number, number][];
  /** A walk round the fire while a partner is found: nothing in it counts. */
  readonly idle: boolean;
  startedAt: number;
  from: { x: number; y: number };
  heading: number;
  over: boolean;
}

/** A practice day and whoever is teaching it. */
interface Lesson {
  readonly day: Practice;
  readonly coach: Coach<Practice>;
}

/** What the page draws for itself, once the art has loaded. */
interface Pictures {
  readonly goods: Readonly<Record<g.Good, string>>;
  readonly place: (place: g.Place) => string;
}

const KEYS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
};

function begun(spec: g.ClearingSpec, day: number, idle: boolean): Evening {
  const run = g.begin();
  return { day, clearing: g.layOut(spec), run, turns: [], idle, startedAt: performance.now(), from: { x: run.x, y: run.y }, heading: g.STILL, over: false };
}

/** Set off that way, and say whether it is a way at all. */
function headed(e: { heading: number; readonly over?: boolean }, heading: number): boolean {
  if (e.over) return false;
  e.heading = heading;
  return heading !== g.STILL;
}

/** A store and how much of it there is. */
function Count({ good, n, icons }: { readonly good: g.Good; readonly n: number; readonly icons: Readonly<Record<g.Good, string>> | null }): ReactElement {
  return (
    <span className="gr-count">
      {/* eslint-disable-next-line @next/next/no-img-element -- drawn on this page: a data address */}
      {icons ? <img src={icons[good]} alt="" draggable={false} /> : <i />}
      <b>{n}</b>
      <span className="ac-sr"> {good}</span>
    </span>
  );
}

export function GroundRoom({ open }: { readonly open: boolean }): ReactElement {
  const { player } = usePlayer();
  const calm = useCalm();
  const home = useApi<g.View>(open && player ? PATH : null);
  const [mine, setMine] = useState<g.View | null>(null);
  // Whichever was sent later: an act's answer, or the page's own asking.
  const sent = mine && (!home.data || mine.now >= home.data.now) ? mine : (home.data ?? null);
  // A practice day is played on this page alone, over whatever the server last said.
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const view = lesson ? practiceView(lesson.day) : sent;
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const [gone, setAway] = useState(false);
  const away = lesson ? lesson.day.evening !== null : gone;
  const [near, setNear] = useState(true);
  const [moved, setMoved] = useState(false);
  const [drawn, setDrawn] = useState(true);
  const [pictures, setPictures] = useState<Pictures | null>(null);
  const icons = pictures?.goods ?? null;
  const [where, setWhere] = useState<g.Place>('woods');
  const [scare, setScare] = useState<'up' | 'caught' | null>(null);
  const [wish, setWish] = useState<{ readonly day: number; readonly ask: g.Goods } | null>(null);
  const { report, dialog: reporting } = useReport();
  const { ask: confirm, dialog: asking } = useConfirm();

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const meBubble = useRef<HTMLParagraphElement>(null);
  const theirBubble = useRef<HTMLParagraphElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const carryRef = useRef<HTMLElement>(null);
  const stickRef = useRef<HTMLSpanElement>(null);
  const aimRef = useRef<HTMLSpanElement>(null);
  const evening = useRef<Evening | null>(null);
  const lessonRef = useRef<Lesson | null>(null);
  const thumb = useRef<{ readonly id: number; readonly x: number; readonly y: number } | null>(null);
  const held = useRef(new Set<string>());
  const painter = useRef<Painter | null>(null);
  const flying = useRef(false);

  const camp = view?.at === 'camp' ? view.camp : null;
  const me = view?.me ?? null;
  const step = camp?.step ?? null;
  const look = player?.card.look ?? VISITOR;
  const at: 'wait' | 'shut' | 'visitor' | g.View['at'] = !open ? 'shut' : player === undefined ? 'wait' : player === null ? 'visitor' : view ? (view.open || view.at === 'over' ? view.at : 'shut') : home.error ? 'shut' : 'wait';
  const live = at === 'looking' || at === 'camp' || at === 'over';

  /** Out in the clearing: for an evening that counts, or for a walk while a partner is found. */
  const out = away ? { idle: false } : at === 'looking' ? { idle: true } : null;

  // In the iPhone app the stage is the whole screen too, and the app's own tab bar steps aside.
  useEffect(() => {
    if (!live) return undefined;
    bleed(true);
    return () => bleed(false);
  }, [live]);

  const take = useCallback((res: ApiResult<g.View>): boolean => {
    if (res.ok && res.data) {
      const fresh = res.data;
      setMine((was) => (was && was.now > fresh.now ? was : fresh));
      remember(PATH, fresh);
      return true;
    }
    return false;
  }, []);

  /** One act, and the view it leaves. A page that was behind asks where it really is. */
  const act = useCallback(async (what: string, input: Record<string, unknown> = {}): Promise<boolean> => {
    const teach = lessonRef.current;
    if (teach) {
      move(teach.day, what, input);
      redraw();
      return true;
    }
    if (flying.current) return false;
    flying.current = true;
    setBusy(true);
    setWrong('');
    const res = await api<g.View>('POST', `${PATH}/${what}`, input);
    const ok = take(res);
    if (!ok) {
      if (res.status === 409) take(await api<g.View>('GET', PATH));
      else setWrong(res.message);
    }
    flying.current = false;
    setBusy(false);
    return ok;
  }, [take]);

  // ---- The first play --------------------------------------------------------------------------------------

  const first = useFirstPlay(LESSON, at === 'start' && !me);
  useEffect(() => {
    lessonRef.current = lesson;
  }, [lesson]);
  const teach = (): void => {
    setWrong('');
    setMoved(false);
    setLesson({ day: startPractice(), coach: new Coach(LESSON, redraw) });
  };
  /** Out of the practice day, and into a real one when that is what was pressed for. */
  const unteach = (go: boolean): void => {
    first.seen();
    lessonRef.current = null;
    setLesson(null);
    setMoved(false);
    setWish(null);
    if (go) void act('find');
  };

  // An evening that counts is not left by accident, nor is the looking or a practice day (docs/FRONTEND.md
  // §9h). A camp waits for as long as it takes, so there is nothing in it to lose.
  const teaching = lesson?.coach.phase === 'teaching';
  useInPlay(away || at === 'looking' || teaching, () => (lesson ? unteach(false) : void act('rest')));

  // ---- Asking again while somebody else has the next move ----------------------------------------------

  const waiting = !lesson && (at === 'looking' || (at === 'camp' && !out));
  const eager = at === 'looking' || step === 'done';
  useEffect(() => {
    if (!waiting) return undefined;
    const since = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    let gone = false;
    const again = async (): Promise<void> => {
      if (document.visibilityState === 'visible' && !flying.current) {
        const res = await api<g.View>('GET', PATH);
        if (!gone && !flying.current) take(res);
      }
      if (!gone) timer = setTimeout(() => void again(), eager && Date.now() - since < SOON_FOR_MS ? SOON_MS : LATER_MS);
    };
    timer = setTimeout(() => void again(), eager ? SOON_MS : LATER_MS);
    const back = (): void => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      void again();
    };
    document.addEventListener('visibilitychange', back);
    return () => {
      gone = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [waiting, eager, take]);

  // ---- The evening ---------------------------------------------------------------------------------------

  const gather = async (place: number): Promise<void> => {
    if (flying.current || !camp) return;
    flying.current = true;
    setBusy(true);
    setWrong('');
    const res = await api<g.SetOutResponse>('POST', `${PATH}/gather`, { day: camp.day, place });
    if (res.ok && res.data) {
      evening.current = begun(res.data.clearing, res.data.day, false);
      setNear(true);
      setScare(null);
      setWhere(res.data.clearing.place ?? 'woods');
      setAway(true);
      play('turn');
    } else if (res.status === 409) take(await api<g.View>('GET', PATH));
    else setWrong(res.message);
    flying.current = false;
    setBusy(false);
  };

  const comeBack = useRef<() => void>(() => undefined);
  useEffect(() => {
    comeBack.current = () => {
      const e = evening.current;
      if (!e || e.over || e.idle || e.run.tick < 1) return;
      e.over = true;
      const trail: g.Trail = { turns: e.turns.filter(([tick]) => tick < e.run.tick), end: e.run.tick };
      feel(g.haulOf(e.run).back ? 'right' : 'wrong');
      void (async () => {
        flying.current = true;
        setBusy(true);
        let res = await api<g.View>('POST', `${PATH}/haul`, { day: e.day, trail });
        // The walk is done and only has to arrive: a dropped connection gets three more goes.
        for (let tries = 0; tries < 3 && (res.status === 0 || res.details?.['reason'] === 'early'); tries++) {
          await new Promise((resolve) => setTimeout(resolve, 900));
          res = await api<g.View>('POST', `${PATH}/haul`, { day: e.day, trail });
        }
        if (!take(res)) {
          setWrong(res.details?.['reason'] === 'late' ? 'That took too long to arrive. Go out again.' : res.status === 409 ? '' : res.message);
          take(await api<g.View>('GET', PATH));
        }
        flying.current = false;
        setBusy(false);
        evening.current = null;
        setAway(false);
      })();
    };
  });

  // While somebody is being found there is a fire and a clearing to walk round.
  useEffect(() => {
    if (at !== 'looking') return undefined;
    evening.current = begun({ seed: Math.floor(Math.random() * 2 ** 31), par: g.parOf(1), woodIn100: 60 }, 0, true);
    return () => {
      if (evening.current?.idle) evening.current = null;
    };
  }, [at]);

  const steer = useCallback((dx: number, dy: number): void => {
    const e = lessonRef.current?.day.evening ?? evening.current;
    if (e && headed(e, g.headingTo(Math.round(dx), Math.round(dy)))) setMoved(true);
  }, []);

  function down(e: ReactPointerEvent<HTMLCanvasElement>): void {
    if (!(lessonRef.current?.day.evening ?? evening.current) || thumb.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    thumb.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    const stick = stickRef.current;
    if (!stick) return;
    const box = e.currentTarget.getBoundingClientRect();
    stick.style.left = `${e.clientX - box.left}px`;
    stick.style.top = `${e.clientY - box.top}px`;
    stick.style.setProperty('--gr-dx', '0px');
    stick.style.setProperty('--gr-dy', '0px');
    stick.dataset['on'] = '';
  }
  function drag(e: ReactPointerEvent<HTMLCanvasElement>): void {
    const from = thumb.current;
    if (!from || from.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
    const far = Math.hypot(dx, dy);
    if (far < DEAD_ZONE) steer(0, 0);
    else steer(dx, dy);
    const most = Math.min(1, 28 / Math.max(1, far));
    stickRef.current?.style.setProperty('--gr-dx', `${dx * most}px`);
    stickRef.current?.style.setProperty('--gr-dy', `${dy * most}px`);
  }
  function up(e: ReactPointerEvent<HTMLCanvasElement>): void {
    if (thumb.current?.id !== e.pointerId) return;
    thumb.current = null;
    if (stickRef.current) delete stickRef.current.dataset['on'];
    steer(0, 0);
  }

  /**
   * The thumb and the keys are let go. A release that lands in a question laid over the clearing is never
   * heard here, and a thumb still counted as down would leave the next touch steering nothing.
   */
  const letGo = (): void => {
    thumb.current = null;
    if (stickRef.current) delete stickRef.current.dataset['on'];
    held.current.clear();
    steer(0, 0);
  };

  const walking = out !== null;
  useEffect(() => {
    if (!walking) return undefined;
    const keys = held.current;
    const turn = (): void => {
      const [dx, dy] = [...keys].reduce<[number, number]>(([x, y], k) => [x + (KEYS[k]?.[0] ?? 0), y + (KEYS[k]?.[1] ?? 0)], [0, 0]);
      steer(dx, dy);
    };
    const name = (e: KeyboardEvent): string => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
    const press = (e: KeyboardEvent): void => {
      if (!KEYS[name(e)] || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      keys.add(name(e));
      turn();
    };
    const lift = (e: KeyboardEvent): void => {
      if (keys.delete(name(e))) turn();
    };
    const drop = (): void => {
      keys.clear();
      turn();
    };
    window.addEventListener('keydown', press);
    window.addEventListener('keyup', lift);
    window.addEventListener('blur', drop);
    return () => {
      keys.clear();
      window.removeEventListener('keydown', press);
      window.removeEventListener('keyup', lift);
      window.removeEventListener('blur', drop);
    };
  }, [walking, steer]);

  // On a phone a drag in from the screen's edge goes back a page. Not from the clearing.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const hold = (e: TouchEvent): void => {
      if (lessonRef.current?.day.evening ?? evening.current) e.preventDefault();
    };
    canvas.addEventListener('touchstart', hold, { passive: false });
    return () => canvas.removeEventListener('touchstart', hold);
  }, []);

  // ---- The picture ---------------------------------------------------------------------------------------

  const partner = camp?.partner ?? view?.over?.partner ?? null;
  const still: Scene = {
    view: 'camp',
    me: { look },
    ...(partner ? { them: { look: partner.computer ? null : (partner.card?.look ?? otherThan(look)) } } : live ? {} : { them: { look: otherThan(look) } }),
    wood: me?.wood ?? 0, food: me?.food ?? 0, huts: me?.huts ?? (live ? 0 : 1),
    deep: step === 'gather' ? 0.22 : step === 'answer' ? 0.55 : step === 'choose' ? 0.65 : step === 'ask' ? 0.75 : 0.9,
    storm: Boolean(camp && me?.storm && step !== 'gather'), things: me?.things ?? [],
    ...(camp ? { sky: camp.sky, wolves: camp.wolves && step !== 'gather', word: camp.word, ...(camp.visitor && !camp.dealt && step !== 'done' ? { visitor: camp.visitor.who } : {}) } : {}),
  };
  const scene = useRef<Scene>(still);
  useEffect(() => {
    scene.current = still;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    let gone = false;
    let raf = 0;
    let last = 0;
    const reduced = calm || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let wasNear = true;
    // The camp keeps its place while the dock under it grows and shrinks from step to step.
    let room = { w: 0, h: 0, under: 0 };
    const carry = ({ carrying, safe }: g.Run): void => {
      const text = `${safe.wood + carrying.wood}|${safe.food + carrying.food}`;
      if (!carryRef.current || carryRef.current.dataset['has'] === text) return;
      carryRef.current.dataset['has'] = text;
      const [wood, food] = carryRef.current.querySelectorAll('b');
      if (wood && food) [wood.textContent, food.textContent] = text.split('|') as [string, string];
    };
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const p = painter.current;
      if (!p) return;
      const now = performance.now();
      const dock = dockRef.current;
      // On a phone held sideways the dock stands at the right, and the wood has what is left of it.
      const aside = dock !== null && dock.offsetLeft > 0 && dock.offsetLeft + dock.offsetWidth >= canvas.clientWidth;
      const [top, bottom, right] = [topRef.current?.offsetHeight ?? 0, aside ? 0 : (dock?.offsetHeight ?? 0), aside ? dock.offsetWidth : 0];
      // The look check waits for it (scripts/look/drawn.mjs).
      canvas.dataset['drawn'] = '';
      const taught = lessonRef.current;
      const passed = Math.min(100, now - last);
      last = now;
      if (taught) {
        const { day, coach } = taught;
        const carried = day.evening?.run.taken.length;
        if (!coach.holding) passTime(day, passed);
        if (day.evening && day.evening.run.taken.length !== carried) feel('tap');
        if (carried !== undefined && !day.evening) {
          feel('right');
          redraw();
        }
        coach.see(day, now);
      }
      // The coach's note over a practice camp has its own room, and the camp stands under it.
      const coached = taught ? stageRef.current?.querySelector<HTMLElement>('.fp') : null;
      const note = coached && coached.offsetTop < canvas.clientHeight / 2 ? coached.offsetHeight + 8 : 0;
      const e = taught ? null : evening.current;
      const drill = taught?.day.evening;
      if (taught && drill) {
        const { day } = taught;
        p.frame({ view: 'field', me: scene.current.me, clearing: drill.clearing, run: drill.run, from: drill.from, part: partOf(day), deep: lightGone(drill.run) }, now, { top, bottom, right });
        barRef.current?.style.setProperty('--gr-part', String(1 - lightGone(drill.run)));
        carry(drill.run);
        const aim = aimOf(day);
        const at = aim && p.spot(aim);
        if (at && aimRef.current) {
          aimRef.current.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
          aimRef.current.dataset['on'] = '';
        }
        return;
      }
      if (!e) {
        const { clientWidth: w, clientHeight: h } = canvas;
        if (room.w !== w || room.h !== h) room = { w, h, under: 0 };
        room.under = Math.max(room.under, bottom && Math.min(Math.max(bottom, 324), h * 0.56));
        p.frame(scene.current, now, { top: top + note, bottom: note ? bottom : room.under, right });
        for (const [who, el] of [['me', meBubble.current], ['them', theirBubble.current]] as const) {
          if (!el) continue;
          const head = p.head(who);
          const half = el.offsetWidth / 2;
          const x = Math.max(half + 12, Math.min(canvas.clientWidth - right - half - 12, head.x));
          el.style.transform = `translate(${Math.round(x - half)}px, ${Math.round(head.y - el.offsetHeight - 12)}px)`;
          el.style.setProperty('--gr-tail', `${Math.round(head.x - x + half)}px`);
        }
        return;
      }
      const due = (now - e.startedAt) / g.TICK_MS;
      const dark = g.darkOf(e.clearing);
      while (!e.over && e.run.tick + 1 <= Math.min(due, dark)) {
        if (e.run.heading !== e.heading) {
          e.run.heading = e.heading;
          e.turns.push([e.run.tick, e.heading]);
        }
        e.from = { x: e.run.x, y: e.run.y };
        const had = e.run.taken.length;
        const safe = e.run.safe.wood + e.run.safe.food;
        const [dropped, up] = [e.run.dropped, e.run.bear.up];
        g.step(e.clearing, e.run);
        if (e.run.dropped > dropped) {
          setScare('caught');
          feel('wrong');
        } else if (e.run.bear.up && !up) setScare('up');
        else if (up && !e.run.bear.up) setScare(null);
        if (!e.idle && e.run.taken.length > had) feel('tap');
        if (!e.idle && e.run.safe.wood + e.run.safe.food > safe) feel('right');
      }
      const home = g.atFire(e.run);
      if (home !== wasNear) {
        wasNear = home;
        setNear(home);
      }
      const gone = e.run.tick / dark;
      p.frame({ view: 'field', me: scene.current.me, clearing: e.clearing, run: e.run, from: e.from, part: e.over ? 1 : Math.min(1, Math.max(0, due - e.run.tick)), deep: e.idle ? 0.35 : gone, ...(e.idle || !scene.current.sky ? {} : { sky: scene.current.sky }) }, now, { top, bottom, right });
      barRef.current?.style.setProperty('--gr-part', String(1 - gone));
      carry(e.run);
      if (e.idle && e.run.tick >= dark) evening.current = begun({ seed: Math.floor(Math.random() * 2 ** 31), par: g.parOf(1), woodIn100: 60 }, 0, true);
      else if (!e.over && e.run.tick >= dark) comeBack.current();
    };
    void import('./ground-scene')
      .then(({ createPainter, iconOf: icon, placeArt }) => {
        if (gone) return;
        painter.current = createPainter(canvas, reduced);
        setPictures({ goods: { wood: icon('wood'), food: icon('food') }, place: placeArt });
        raf = requestAnimationFrame(frame);
      })
      .catch(() => {
        if (!gone) setDrawn(false);
      });
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      painter.current?.dispose();
      painter.current = null;
    };
  }, [calm]);

  // ---- Words ---------------------------------------------------------------------------------------------

  const ask = camp ? (wish?.day === camp.day ? wish.ask : camp.wish) : null;
  const setAsk = (next: g.Goods): void => {
    if (camp) setWish({ day: camp.day, ask: { ...next, n: Math.max(1, Math.min(g.MOST_ASKED, next.n)) } });
  };
  const heard = camp && step !== 'answer' ? camp.theirAnswer : null;
  const said = !camp ? '' : step === 'answer' ? needLine(camp.theirAsk, camp.partner) : heard ? (heard === 'silent' ? "They didn't answer." : `${whoOf(camp.partner)} said ${heard} to ${some(camp.myAsk)}.`) : '';
  const status = at === 'looking' ? 'Looking for somebody to camp with.' : out && !out.idle ? 'Gather, and be back before dark. The arrow keys walk.' : said;

  const special = camp && me ? skyLine(camp, me) : null;
  const goal = camp && me && !lesson ? nextLine(me.day, view?.best ?? 0) : null;
  const opens = me ? g.opensOn(me.day) : null;
  const visitor = camp && !camp.dealt ? camp.visitor : null;

  const block = (handle: string): void =>
    confirm({
      title: `Block @${handle}?`, body: 'You part here and never meet again. They are not told.', action: 'Block', tone: 'bad',
      run: async () => {
        const res = await api('PUT', `/api/v1/blocks/${seg(handle)}`);
        if (!res.ok) return setWrong(res.message);
        take(await api<g.View>('GET', PATH));
      },
    });

  const stepKeys = (e: ReactKeyboardEvent): void => {
    const by = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!by || !ask) return;
    e.preventDefault();
    setAsk({ ...ask, n: ask.n + by });
  };

  return (
    <div className="gr" style={roomStyle('ground')} {...(live ? { 'data-live': '' } : {})} {...(out ? { 'data-out': '' } : {})} {...(lesson ? { 'data-lesson': lesson.day.slept ? 'morning' : 'day' } : {})} data-step={at === 'camp' ? (step ?? '') : at}>
      <title>Common Ground · Afterclass</title>
      <p className="ac-sr" role="status">
        {status}
      </p>
      <div className="gr-stage" ref={stageRef}>
        <canvas className="gr-canvas" ref={canvasRef} onPointerDown={down} onPointerMove={drag} onPointerUp={up} onPointerCancel={up} aria-hidden="true" />
        <span className="gr-stick" ref={stickRef} aria-hidden="true">
          <i />
        </span>
        {drawn ? null : <p className="gr-blank">This device can&apos;t draw the woods.</p>}

        {!live ? (
          <div className="gr-title">
            <h1>Common Ground</h1>
            <p>Promise first. Find out after.</p>
          </div>
        ) : null}
        {at === 'start' ? <ReplayKey title="How to play" onReplay={teach} /> : null}
        {lesson && away ? (
          <span className="gr-aim" ref={aimRef} aria-hidden="true">
            <i />
          </span>
        ) : null}
        {lesson ? <CoachMark coach={lesson.coach} state={lesson.day} stage={stageRef} onPlay={() => unteach(true)} onSkip={() => unteach(first.due)} /> : null}

        {live ? (
          <div className="gr-top" ref={topRef}>
            {teaching || at === 'looking' ? null : away ? (
              // Out in the clearing the way back asks first: the same clearing starts over (docs/GROUND.md §3).
              <QuitKey
                className="gr-back"
                label="Stop"
                cost="Tonight's walk starts over."
                disabled={busy}
                onQuit={() => {
                  evening.current = null;
                  setAway(false);
                }}
                // The evening's clock is the server's and runs on under the question; the walker stands still.
                onAsk={(open) => {
                  if (open) letGo();
                }}
              >
                {BACK_MARK}
              </QuitKey>
            ) : (
              <Link className="gr-back" href="/arcade" aria-label="Back to the arcade">
                {BACK_MARK}
              </Link>
            )}
            {out && !out.idle ? (
              <>
                <h1 className="ac-sr">Day {me?.day}</h1>
                <span className="gr-sun" role="img" aria-label="Daylight left">
                  <i ref={barRef} />
                </span>
              </>
            ) : at === 'camp' && me ? (
              <h1 className="gr-day">Day {me.day}</h1>
            ) : (
              <h1 className="ac-sr">Common Ground</h1>
            )}
            {at === 'camp' && partner && !out ? (
              <div className="gr-who">
                {partner.card ? <Avatar card={partner.card} size={32} /> : <span className="gr-cpu">CPU</span>}
                <b>{partner.card ? `@${partner.card.handle}` : 'Computer'}</b>
                {partner.card ? (
                  <Menu label={`@${partner.card.handle}`}>
                    <MenuItem icon="flag" onClick={() => report('player', partner.card!.handle, `@${partner.card!.handle}`)}>
                      Report
                    </MenuItem>
                    <MenuItem icon="lock" tone="bad" onClick={() => block(partner.card!.handle)}>
                      Block
                    </MenuItem>
                  </Menu>
                ) : null}
              </div>
            ) : null}
            {goal && !out ? <p className="gr-goal">{goal}</p> : null}
          </div>
        ) : null}

        {camp && !out ? (
          <>
            {/* The lanterns over each fire, for whoever cannot see them. */}
            <p className="ac-sr">
              {wordLine('Your', camp.word.mine)} {wordLine('Their', camp.word.theirs)}
            </p>
            {step === 'answer' || heard ? (
              <p className="gr-bubble" data-who="them" {...(step !== 'answer' && heard === 'silent' ? { 'data-none': '' } : {})} ref={theirBubble}>
                {step === 'answer' ? askLine(camp.theirAsk) : heard === 'okay' ? camp.myAsk.good === 'watch' ? 'Okay, I will watch.' : `Okay, ${some(camp.myAsk)}.` : heard === 'no' ? 'No.' : 'No answer'}
              </p>
            ) : null}
            {step === 'choose' && camp.answer && camp.answer !== 'silent' ? (
              <p className="gr-bubble" data-who="me" ref={meBubble}>
                {camp.answer === 'okay' ? 'Okay.' : 'No.'}
              </p>
            ) : null}
          </>
        ) : null}

        {live ? (
          <div className="gr-dock" ref={dockRef}>
            {wrong ? <Notice tone="bad">{wrong}</Notice> : null}

            {out ? (
              <div className="gr-bag">
                {out.idle ? null : (
                  <span className="gr-carry" ref={carryRef}>
                    <Count good="wood" n={0} icons={icons} />
                    <Count good="food" n={0} icons={icons} />
                  </span>
                )}
                {lesson ? null : out.idle ? (
                  <p className="gr-say">
                    Looking for somebody.
                    <small>{moved ? 'Nobody in eight seconds and the computer joins you.' : 'Drag to walk.'}</small>
                  </p>
                ) : (
                  <p className="gr-hint">{scare === 'up' ? "It's awake. Run to the fire" : scare === 'caught' ? 'The bear has what you carried' : !moved ? (where !== 'woods' ? PLACE_LINES[where] : 'Drag to walk') : near ? 'Safe by the fire' : 'Back before dark, or drop half'}</p>
                )}
                {lesson ? null : out.idle ? (
                  <button type="button" className="ac-btn ac-btn--quiet" disabled={busy} onClick={() => void act('rest')}>
                    Cancel
                  </button>
                ) : (
                  <button type="button" className="ac-btn" disabled={busy || !near || !moved} onClick={() => comeBack.current()}>
                    Done
                  </button>
                )}
              </div>
            ) : null}

            {camp && me && !out ? (
              <>
                <div className="gr-stores">
                  <Count good="wood" n={me.wood} icons={icons} />
                  <Count good="food" n={me.food} icons={icons} />
                  <span className="gr-health" role="img" aria-label={`${me.health} of ${g.FULL_HEALTH} health`}>
                    <i style={{ width: `${(100 * me.health) / g.FULL_HEALTH}%` }} />
                    <b>{me.health}</b>
                  </span>
                  <p className="gr-night">
                    {special ? <b>{special}</b> : null} Tonight: {me.tonight.wood} wood, {me.tonight.food} food
                  </p>
                </div>

                {step === 'gather' ? (
                  <div className="gr-turn">
                    {camp.morning ? (
                      <div className="gr-news" data-kept={camp.morning.answer === 'okay' ? String(camp.morning.kept) : 'none'}>
                        <p className="gr-say">{morningLine(camp.morning, camp.partner)}</p>
                        <p className="gr-delta">
                          {camp.morning.mine.got.wood + camp.morning.mine.got.food > 0 ? <span data-way="up">+{camp.morning.mine.got.wood ? `${camp.morning.mine.got.wood} wood` : `${camp.morning.mine.got.food} food`}</span> : null}
                          {camp.morning.mine.change ? (
                            <span data-way={camp.morning.mine.change < 0 ? 'down' : 'up'}>
                              {camp.morning.mine.change < 0 ? '−' : '+'}
                              {Math.abs(camp.morning.mine.change)} health
                            </span>
                          ) : null}
                          {[wolvesLine(camp.morning), shortLine(camp.morning.mine.short), camp.owed.byThem ? `They owe you ${some(camp.owed.byThem)}.` : null].map((line) => (line ? <small key={line}>{line}</small> : null))}
                        </p>
                      </div>
                    ) : (
                      <p className="gr-say">
                        {camp.tookOver ? 'The computer took their place.' : `You and ${whomOf(camp.partner)}.`}
                        {visitor ? null : <small>{camp.tookOver ? 'They went, and not with your things.' : 'Last as long as you can.'}</small>}
                      </p>
                    )}
                    {visitor ? (
                      <div className="gr-visitor">
                        <p>{visitorWords(visitor).line}</p>
                        <button type="button" disabled={busy || me[visitor.wants.good] < visitor.wants.n} onClick={() => void act('deal', { day: camp.day })}>
                          {visitorWords(visitor).key}
                        </button>
                      </div>
                    ) : null}
                    {/* Somebody who set out and lost the page goes back to where they were going. */}
                    <div className="gr-places">
                      {(lesson ? [] : camp.places).map(({ place, most }, i) =>
                        camp.went !== null && camp.went !== i ? null : (
                          <button key={place} type="button" className="gr-place" data-place={place} disabled={busy} onClick={() => void gather(i)}>
                            <span className="gr-view">
                              {/* eslint-disable-next-line @next/next/no-img-element -- drawn on this page: a data address */}
                              {pictures ? <img src={pictures.place(place)} alt="" draggable={false} /> : null}
                              {opens?.place === place ? <em>New</em> : null}
                            </span>
                            <b>{PLACE_NAMES[place]}</b>
                            <small>{opens?.place === place ? PLACE_LINES[place] : mostOf(most)}</small>
                          </button>
                        ),
                      )}
                    </div>
                  </div>
                ) : null}

                {step === 'answer' ? (
                  <div className="gr-turn">
                    {camp.haul ? (
                      <p className="gr-delta">
                        {camp.haul.wood ? <span data-way="up">+{camp.haul.wood} wood</span> : null}
                        {camp.haul.food ? <span data-way="up">+{camp.haul.food} food</span> : null}
                        {camp.haul.wood + camp.haul.food === 0 && camp.haul.back ? <small>You came back with nothing.</small> : null}
                        {camp.haul.back ? null : <small>You dropped half in the dark.</small>}
                      </p>
                    ) : null}
                    <p className="gr-say">
                      {needLine(camp.theirAsk, camp.partner)}
                      <small>{camp.owed.byMe ? `You still owe them ${some(camp.owed.byMe)}.` : 'You see what you can do once you have answered.'}</small>
                    </p>
                    <div className="gr-answers">
                      <button type="button" className="ac-btn gr-key" disabled={busy} onClick={() => void act('answer', { day: camp.day, answer: 'okay' })}>
                        Okay
                      </button>
                      <button type="button" className="ac-btn ac-btn--quiet gr-key" disabled={busy} onClick={() => void act('answer', { day: camp.day, answer: 'no' })}>
                        No
                      </button>
                      <button type="button" className="gr-nothing" disabled={busy} onClick={() => void act('answer', { day: camp.day, answer: 'silent' })}>
                        Say nothing
                      </button>
                    </div>
                  </div>
                ) : null}

                {step === 'choose' && camp.options ? (
                  <div className="gr-turn">
                    <p className="gr-say">
                      {camp.answer === 'okay' ? `You said okay to ${some(camp.theirAsk)}.` : camp.answer === 'no' ? 'You said no.' : 'You said nothing.'}
                      <small>Tonight you can do one of these.</small>
                    </p>
                    <div className="gr-options">
                      {camp.options.map((o, i) => {
                        const words = optionWords(o, camp.theirAsk, camp.answer, { owes: camp.owed.byMe, tower: me.things.includes('tower') });
                        return (
                          <button key={i} type="button" className="gr-option" data-kind={g.kindOf(o)} disabled={busy} onClick={() => void act('choose', { day: camp.day, pick: i })}>
                            <b>{words.name}</b>
                            <small>{words.line}</small>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {step === 'ask' && ask ? (
                  <div className="gr-turn">
                    <p className="gr-say">What do you need tomorrow?</p>
                    <div className="gr-ask">
                      <div className="gr-goods" role="group" aria-label="Wood or food">
                        {(['wood', 'food'] as const).map((good) => (
                          <button key={good} type="button" aria-pressed={ask.good === good} onClick={() => setAsk({ ...ask, good })}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- drawn on this page: a data address */}
                            {icons ? <img src={icons[good]} alt="" draggable={false} /> : null}
                            {good === 'wood' ? 'Wood' : 'Food'}
                          </button>
                        ))}
                      </div>
                      <div className="gr-number" role="group" aria-label="How much" onKeyDown={stepKeys}>
                        <button type="button" aria-label="One less" disabled={ask.n <= 1} onClick={() => setAsk({ ...ask, n: ask.n - 1 })}>
                          −
                        </button>
                        <output aria-live="polite">{ask.n}</output>
                        <button type="button" aria-label="One more" disabled={ask.n >= g.MOST_ASKED} onClick={() => setAsk({ ...ask, n: ask.n + 1 })}>
                          +
                        </button>
                      </div>
                    </div>
                    <button type="button" className="ac-btn gr-key" disabled={busy} onClick={() => void act('ask', { day: camp.day, ask })}>
                      Ask for {some(ask)}
                    </button>
                  </div>
                ) : null}

                {step === 'done' ? (
                  <div className="gr-turn">
                    <p className="gr-say">
                      Waiting for {whomOf(camp.partner)}.
                      <small>{camp.mayMoveOn ? 'They have been gone a day. You can go, and it is no betrayal.' : camp.wolvesNext ? 'Wolves tomorrow. You have each asked the other to watch.' : 'Nothing happens without you. Come back whenever.'}</small>
                    </p>
                    <div className="gr-answers">
                      {camp.mayMoveOn ? (
                        <button type="button" className="ac-btn gr-key" disabled={busy} onClick={() => void act('on', { day: camp.day })}>
                          Move on
                        </button>
                      ) : null}
                      <Link className="ac-btn ac-btn--quiet gr-key" href="/arcade">
                        Play something else
                      </Link>
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}

            {at === 'over' && view?.over ? (
              <div className="gr-end">
                <p className="gr-verdict">
                  {view.over.lasted} {view.over.lasted === 1 ? 'day' : 'days'}
                </p>
                <p className="gr-say">
                  {endingLine(view.over)}
                  <small>{view.over.newBest && view.over.lasted > 0 ? 'Your best yet.' : `Your best is ${view.best}.`}</small>
                </p>
                {view.over.story.length ? (
                  <section className="gr-story" aria-labelledby="gr-story">
                    <h2 id="gr-story">What {whomOf(view.over.partner)} could do</h2>
                    {/* The last day first: it is the one that ended it. It scrolls, so the arrow keys have to be able to reach it. */}
                    <ol tabIndex={0}>
                      {view.over.story.toReversed().map(({ day, them }) => (
                        <li key={day} data-kept={them.answer === 'okay' ? String(them.kept) : 'none'}>
                          <b>{day}</b>
                          <p>{truthLine(them)}</p>
                          <span>
                            {them.options.map((o, i) => (
                              <em key={i} {...(i === them.pick ? { 'data-picked': '' } : {})}>
                                {shortName(o)}
                                {i === them.pick ? <span className="ac-sr"> (they {deedOf(o)})</span> : null}
                              </em>
                            ))}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </section>
                ) : null}
                <div className="gr-answers">
                  <button type="button" className="ac-btn gr-key" disabled={busy || !view.open} onClick={() => void act('find')}>
                    {view.me ? 'Find somebody new' : 'Start again'}
                  </button>
                  <button type="button" className="gr-nothing" disabled={busy} onClick={() => void act('rest')}>
                    Not now
                  </button>
                </div>
                <NextGame after="ground" />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {live ? null : (
        <div className="gr-lobby">
          {wrong || (at === 'shut' && home.error) ? <Notice tone="bad">{wrong || home.error}</Notice> : null}
          {at === 'visitor' ? (
            <>
              <p className="gr-say">Two of you, one camp, and a promise to keep.</p>
              <SignInLink className="ac-btn gr-key" />
            </>
          ) : at === 'shut' ? (
            <>
              <p className="gr-say">Common Ground isn&apos;t open yet.</p>
              <Link className="ac-btn gr-key" href="/arcade">
                See what is
              </Link>
            </>
          ) : (
            <>
              <p className="gr-say">
                {me ? `Day ${me.day}. ${me.wood} wood, ${me.food} food.` : 'Two strangers, one camp.'}
                {view && view.best > 0 ? <small>Your best is {view.best} {view.best === 1 ? 'day' : 'days'}.</small> : null}
              </p>
              <button type="button" className="ac-btn gr-key" disabled={busy || at === 'wait'} onClick={() => (first.due ? teach() : void act('find'))}>
                {me ? 'Carry on' : 'Play'}
              </button>
            </>
          )}
        </div>
      )}
      {reporting}
      {asking}
    </div>
  );
}
