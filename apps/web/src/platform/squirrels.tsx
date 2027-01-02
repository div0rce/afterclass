'use client';

// apps/web — the Squirrels room (docs/SQUIRRELS.md): the lobby, a live match and its result, on one
// page. The lawn is drawn by `squirrels-scene` and the match is kept by `duel-client`; this file is
// the screen around them. While a match is on, nothing here is rendered by React more than a few
// times: the clock, the counts and the cards are written straight to the page every frame.
//
// A visitor plays practice matches against the computer on their own device. A signed-in student
// plays for a rank, or casually for none. The computer is always called the computer, and a result never
// leads to a shop.
// Keyboard: 1 to 4 play a card, 5 buries acorns, the arrows pick a squirrel on your lawn and Space taps
// it. With a guard in hand the arrows pick its place, Space puts it down and Escape takes it back.
import './squirrels.css';
import { useEffect, useReducer, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { duel, squirrels as sq } from '@quad/core';
import { useApi } from './api';
import { AWAY_SAID, Away, missedLine } from './duel-away';
import { Duel, duelUrl } from './duel-client';
import { feel, play } from './feed-juice';
import { Coach } from './first-play';
import { CoachMark, ReplayKey, useFirstPlay } from './first-play-ui';
import { QuitKey, useInPlay } from './in-play';
import { Avatar } from './pixels';
import { usePlayer } from './player';
import { Drill, LESSON, type Drilled } from './squirrels-lesson';
import type { LawnScene, Portraits, SceneEvent } from './squirrels-scene';
import { Notice, SignInLink, roomStyle } from './ui';

type Match = Duel<sq.State, sq.Cmd, sq.Deck>;
/** The match as the screen shows it: copied off the live one each time it says something changed. */
type Shown = Pick<Match, 'phase' | 'match' | 'result' | 'away' | 'missed' | 'gone' | 'full' | 'rematch'> & {
  /** Finished matches once this one is counted. */
  readonly done: number;
  readonly final: { readonly mine: sq.Side; readonly theirs: sq.Side } | null };
/** The first play: its round, and the coach that holds its clock. */
interface Teaching {
  readonly drill: Drill;
  readonly coach: Coach<Drilled>;
}
function teach(onChange: () => void): Teaching {
  const coach: Coach<Drilled> = new Coach(LESSON, onChange);
  return { coach, drill: new Drill(() => coach.holding) };
}
/** Where the lesson puts its guard: the place nearest the player's thumb. */
const TAUGHT_PAD = 1;

/** Who a student asks to meet: somebody for a rank, somebody for none, or the computer. */
type Against = 'ranked' | 'casual' | 'computer';

const NAME: Readonly<Record<sq.Card, string>> = {
  sprinter: 'Sprinter', chonk: 'Chonk', hoodie: 'Hoodie', gang: 'Gang', mustard: 'Mustard', digger: 'Digger', balloon: 'Balloon', coat: 'Trench coat', goose: 'Goose',
  beagle: 'Beagle', bagel: 'Bagel', sprinkler: 'Sprinkler',
};
const LINE: Readonly<Record<sq.Card, string>> = {
  sprinter: 'Fast. One tap.',
  chonk: 'Takes five taps. Eats four fries.',
  hoodie: 'A student. Tapping it costs them fries.',
  gang: 'Four babies at once.',
  mustard: 'Gets through and their screen is mustard.',
  digger: 'Pops up by the tray. Steals buried acorns.',
  balloon: 'Floats over every guard.',
  coat: 'Tap it and three babies fall out.',
  goose: 'Leave it alone and it scares a guard off.',
  beagle: 'Guard. Chases squirrels off.',
  bagel: 'Guard. They eat it, not your fries.',
  sprinkler: 'Guard. Everyone stops to shake dry.',
};
const TWIST: Readonly<Record<sq.Twist, readonly [name: string, line: string]>> = {
  early: ['Head start', `Start with ${sq.EARLY_ACORNS} acorns.`],
  gangs: ['Big litter', 'Gangs come in sixes.'],
  chonks: ['Chonk day', 'Wild chonks all match.'],
  dogs: ['Dog days', 'Guards stay twice as long.'],
  soft: ['Soft ground', 'Burying costs half.'],
  hot: ['Hot hands', 'Every third tap in a row pays extra.'],
  rush: ['Early rush', `Double acorns from ${sq.EARLY_RUSH_MS / 1000} seconds.`],
};
const SAY: Readonly<Record<sq.Taunt, string>> = { nom: 'Nom nom nom.', skill: 'Skill issue.', wow: 'Wow.', gg: 'Good game.' };
const AGAINST: ReadonlyArray<readonly [Against, string]> = [['ranked', 'Ranked'], ['casual', 'Casual'], ['computer', 'Computer']];
const art = (card: sq.Card): sq.Kind | sq.GuardKind => (sq.isGuard(card) ? card : sq.SEND[card].kind);
const countOf = (card: sq.Card, twist: sq.Twist | null = null): number => (sq.isGuard(card) ? 1 : sq.countOf(card, twist));
const matches = (n: number): string => `${n} more ${n === 1 ? 'match' : 'matches'}`;

const REASON: Readonly<Record<string, readonly [win: string, loss: string]>> = {
  empty: ['Their tray is empty.', 'Your tray is empty.'],
  time: ['More fries at the bell.', 'Fewer fries at the bell.'],
  overtime: ['They lost a fry first.', 'You lost a fry first.'],
  forfeit: ['They walked off.', 'You walked off.'],
};
/** A campus with no color on file, and a visitor with no campus. */
const ANY_CAMPUS = '#2743ff';
const DECK_KEY = 'ac.squirrels.deck';
const AGAINST_KEY = 'ac.squirrels.against';
const MUTE_KEY = 'ac.squirrels.mute';
/** Where the lobby's match is held for a player who asked for less motion: three squirrels on the run. */
const HELD_MS = 39_100;

const tierName = (id: string): string => duel.TIERS.find((t) => t.id === id)?.name ?? id;
const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const inOrder = (deck: readonly sq.Card[]): sq.Deck => sq.CARDS.filter((c) => deck.includes(c));
const daysTo = (iso: string): number => Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000));

/** What this device kept: the deck last played with in the order it was picked, who was asked for, whether the other side is muted. */
const kept = (key: string) => (): string | null => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const [keptDeck, keptAgainst, keptMute] = [kept(DECK_KEY), kept(AGAINST_KEY), kept(MUTE_KEY)];
function keep(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // A browser that keeps nothing still plays; the choice then lasts for the visit.
  }
}
const never = (): (() => void) => () => undefined;
const nothing = (): null => null;

/** A deck of cards this player has, from what was kept. */
function readDeck(raw: string | null, played: number): readonly sq.Card[] {
  try {
    const was = JSON.parse(raw ?? 'null') as unknown;
    return sq.isDeck(was, played) ? was : sq.DEFAULT_DECK;
  } catch {
    return sq.DEFAULT_DECK;
  }
}

/** Two computers playing each other, for the lawn behind the lobby. It starts over when it ends. */
function attract(): (now: number) => sq.State {
  const decks: readonly [sq.Deck, sq.Deck] = [sq.DEFAULT_DECK, ['sprinter', 'gang', 'mustard', 'coat', 'beagle', 'sprinkler']];
  let state = sq.start(sq.seedWith(8, null), decks);
  let t0: number | null = null;
  let stepped = 0;
  let round = 1;
  return (now) => {
    t0 ??= now;
    let at = now - t0;
    // A tab left in the background comes back to a fresh lawn, not to a minute of catching up.
    if (at - stepped > 5_000 || (state.outcome && at > state.outcome.at + 2_500)) {
      round += 1;
      state = sq.start(sq.seedWith(round * 8, null), decks);
      t0 = now;
      at = 0;
      stepped = 0;
    }
    while (stepped < at && !state.outcome) {
      const to = Math.min(at, stepped + 100);
      for (const seat of [0, 1] as const) for (const cmd of sq.bot(state, seat, seat === 0 ? 0.82 : 0.7, stepped, to)) sq.apply(state, cmd);
      sq.advance(state, to);
      stepped = to;
    }
    return state;
  };
}

function FryIcon(): ReactElement {
  return (
    <svg className="sq-icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M4.5 2.5h2.6v9H4.5zM8.7 1h2.6v10.5H8.7zM12.9 2.5h2.6v9h-2.6z" fill="#ffcf40" stroke="#0b0d1c" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M2.8 8.5h14.4L15.4 19H4.6z" fill="#e0432f" stroke="#0b0d1c" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

function AcornIcon(): ReactElement {
  return (
    <svg className="sq-icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 19c-3.6 0-5.6-3.4-5.6-7.6h11.2c0 4.2-2 7.6-5.6 7.6z" fill="#d79a55" stroke="#0b0d1c" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M2.8 11.6c0-4 3.2-6.2 7.2-6.2s7.2 2.2 7.2 6.2z" fill="#7a5230" stroke="#0b0d1c" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M10 5.4V2.2" fill="none" stroke="#0b0d1c" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function SayIcon(): ReactElement {
  return (
    <svg className="sq-icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M2 3h16v10.5H9.5L5 17.5v-4H2z" fill="#f7f4ea" stroke="#0b0d1c" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M6 8.3h.1M10 8.3h.1M14 8.3h.1" stroke="#0b0d1c" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

function LockIcon(): ReactElement {
  return (
    <svg className="sq-icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M6 9V6.5a4 4 0 0 1 8 0V9" fill="none" stroke="currentColor" strokeWidth="2.2" />
      <path d="M4 9h12v9H4z" fill="currentColor" />
    </svg>
  );
}

/** What is different today, said once: its name, then what it does. */
function TwistLine({ twist }: { readonly twist: sq.Twist }): ReactElement {
  return (
    <p className="sq-twist">
      <b>{TWIST[twist][0]}</b>
      <span>{TWIST[twist][1]}</span>
    </p>
  );
}

export function SquirrelsRoom({ open }: { readonly open: boolean }): ReactElement {
  const { player } = usePlayer();
  const home = useApi<duel.DuelHome>(open && player ? '/api/v1/duels/squirrels' : null);
  // A read that fails says nothing about the game: what the last one said stands, or a dropped request at the
  // end of a match would close the room over its result.
  const [heard, setHeard] = useState<duel.DuelHome | null>(null);
  if (home.data && home.data !== heard) setHeard(home.data);
  const lobby = home.data === null ? heard : home.data;
  // Who can play what: nobody (not open), a visitor (practice), or a student (for a rank).
  const mode: 'wait' | 'shut' | 'practice' | 'ranked' =
    !open ? 'shut' : player === undefined ? 'wait' : player === null ? 'practice' : lobby === undefined ? 'wait' : lobby?.open ? 'ranked' : 'shut';
  const campus = mode === 'wait' ? null : (lobby?.color ?? ANY_CAMPUS);

  /** Finished matches, which is what cards are unlocked by. A visitor has the starter cards. */
  const played = mode === 'ranked' ? (lobby?.played ?? 0) : 0;
  const deckKept = useSyncExternalStore(never, keptDeck, nothing);
  const [picked, setPicked] = useState<readonly sq.Card[] | null>(null);
  const order = picked ?? readDeck(deckKept, played);
  const deck = inOrder(order);
  const [shown, setShown] = useState<sq.Card>('sprinter');
  const againstKept = useSyncExternalStore(never, keptAgainst, nothing);
  const [asked, setAsked] = useState<Against | null>(null);
  const against: Against = asked ?? AGAINST.find(([id]) => id === againstKept)?.[0] ?? 'ranked';
  const muteKept = useSyncExternalStore(never, keptMute, nothing);
  const [muted, setMuted] = useState<boolean | null>(null);
  const mute = muted ?? muteKept === '1';
  const [talking, setTalking] = useState(false);
  const [hand, setHand] = useState<readonly sq.Card[]>([]);
  /** The guard picked up and not yet put down. */
  const [held, setHeld] = useState<sq.GuardKind | null>(null);
  const [portraits, setPortraits] = useState<Portraits | null>(null);
  const [drawn, setDrawn] = useState(true);
  const [d, setD] = useState<Shown | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<Partial<Record<'clock' | 'mine' | 'theirs' | 'myBar' | 'theirBar' | 'acorns' | 'income' | 'count' | 'wait' | 'smear' | 'bury' | 'mySay' | 'theirSay', HTMLElement | null>>>({});
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const sceneRef = useRef<LawnScene | null>(null);
  const matchRef = useRef<Match | null>(null);
  const teachRef = useRef<Teaching | null>(null);
  const targetRef = useRef<HTMLSpanElement>(null);
  /** Where the thing the coach points at was when its note was last placed. */
  const notedRef = useRef({ x: 0, y: 0 });
  const guardRef = useRef<HTMLSpanElement>(null);
  const stateRef = useRef<sq.State | null>(null);
  /** Finished matches: as last read, and as counted here while a newer read is on its way. */
  const doneRef = useRef({ read: 0, here: 0 });
  const aimRef = useRef<number | null>(null);
  const handRef = useRef<readonly sq.Card[]>([]);
  const heldRef = useRef<sq.GuardKind | null>(null);
  const padRef = useRef<number | null>(null);
  const muteRef = useRef(mute);
  const skill = useRef<number>(duel.FIRST_MATCH_SKILL);
  const seen = useRef(new Map<HTMLElement, string>());
  const was = useRef<{ phase: string; combo: number }>({ phase: '', combo: 0 });
  const missedBefore = useRef(false);
  const reload = useRef(home.reload);

  const phase = d?.phase ?? (mode === 'shut' ? 'closed' : mode === 'practice' ? 'idle' : 'connecting');
  // The first play: by itself the first time the game can be played, and from the "?" key after that. It
  // waits for the lawn to be drawn, and never opens over a match that is already on.
  const first = useFirstPlay(LESSON, mode === 'practice' || mode === 'ranked');
  const [replay, setReplay] = useState(false);
  const [lesson, setLesson] = useState<Teaching | null>(null);
  const [, moved] = useReducer((n: number) => n + 1, 0);
  if (!lesson && portraits && phase === 'idle' && (first.due || replay)) setLesson(teach(moved));

  const m = lesson?.drill.match ?? d?.match ?? null;
  const twist = m ? sq.twistOf(m.seed) : null;
  useEffect(() => {
    muteRef.current = mute;
    doneRef.current.read = played;
    reload.current = home.reload;
  });

  const on = lesson !== null || phase === 'playing';
  const live = on || phase === 'queued' || phase === 'over';
  // A match being looked for or played is not left by accident (docs/FRONTEND.md §9h). While one is looked
  // for the way out is Cancel, and the browser's back presses it. The lesson's way out is its Skip.
  useInPlay(on || phase === 'queued', () => {
    if (!lesson && matchRef.current?.phase === 'queued') matchRef.current.leave();
  });
  useEffect(() => {
    teachRef.current = lesson;
  }, [lesson]);

  /** What is on the lawn: the lesson, or the match. */
  const board = (): Drill | Match | null => teachRef.current?.drill ?? matchRef.current;

  /** A word that rises off the lawn and is gone. */
  function float(x: number, y: number, text: string, tone: string): void {
    const layer = fxRef.current;
    if (!layer) return;
    if (layer.childElementCount > 18) layer.firstElementChild?.remove();
    const el = document.createElement('span');
    el.className = 'sq-pop';
    el.dataset['tone'] = tone;
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    layer.append(el);
    window.setTimeout(() => el.remove(), 800);
  }

  /** Pick a guard up, or (null) put it back. Its places light up on the lawn. */
  function hold(card: sq.GuardKind | null): void {
    heldRef.current = card;
    padRef.current = null;
    setHeld(card);
  }

  const onEvent = useRef<(e: SceneEvent) => void>(() => undefined);
  useEffect(() => {
    onEvent.current = (e) => {
      // The lobby's lawn is two computers: it makes no noise and says nothing.
      if (!board()?.match) return;
      if (e.t === 'acorn') float(e.x, e.y, `+${e.n}`, 'good');
      else if (e.t === 'word') float(e.x, e.y, e.text, e.tone);
      else if (e.t === 'thump') feel('tap');
      else if (e.t === 'sent') play('turn');
      else {
        feel('wrong');
        stageRef.current?.animate([{ boxShadow: 'inset 0 0 0 12px #ff6b6b' }, { boxShadow: 'inset 0 0 0 0 #ff6b6b00' }], { duration: 320, easing: 'ease-out' });
      }
    };
  });

  // The lawn. It is built once the campus's color is known, and again only if that changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || campus === null) return undefined;
    let gone = false;
    let scene: LawnScene | null = null;
    void import('./squirrels-scene')
      .then(({ createLawn }) => {
        if (gone) return;
        scene = createLawn(canvas, { campus, reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches, onEvent: (e) => onEvent.current(e) });
        setPortraits(scene.portraits());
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

  // The match: a socket for a student, the page itself for a visitor.
  useEffect(() => {
    if (mode !== 'practice' && mode !== 'ranked') return undefined;
    const next: Match = new Duel(sq.RULES, {
      url: mode === 'ranked' ? duelUrl('squirrels', window.location) : null,
      practiceSkill: () => skill.current,
      onChange: () => {
        const before = was.current.phase;
        was.current.phase = next.phase;
        if (next.phase === 'over' && before !== 'over') {
          const won = next.result?.outcome.winner === next.match?.seat;
          feel(won ? 'mark' : 'wrong');
          // The computer a visitor meets next is a little better after a win and a little easier after a loss.
          if (next.match?.practice && next.result?.outcome.winner !== null) skill.current = Math.max(duel.MIN_SKILL, Math.min(duel.MAX_SKILL, skill.current + (won ? 0.1 : -0.07)));
          if (next.result?.rating) doneRef.current.here = Math.max(doneRef.current.here, doneRef.current.read) + 1;
          reload.current();
        }
        if (next.phase !== 'playing' || before !== 'playing') {
          setTalking(false);
          hold(null);
        }
        const { phase, match, result, away, missed, gone, full, rematch } = next;
        // A match that ended while the page was away changed the record as much as one seen to its end.
        if (missed && !missedBefore.current) reload.current();
        missedBefore.current = missed;
        const sides = phase === 'over' && match ? next.frame()?.sides : undefined;
        setD({ phase, match, result, away, missed, gone, full, rematch, done: doneRef.current.here, final: sides && match ? { mine: sides[match.seat], theirs: sides[duel.other(match.seat)] } : null });
      },
    });
    matchRef.current = next;
    was.current = { phase: next.phase, combo: 0 };
    return () => {
      next.close();
      if (matchRef.current === next) matchRef.current = null;
      setD(null);
    };
  }, [mode]);

  // Every frame: step the match, draw the lawn, write the numbers.
  useEffect(() => {
    let raf = 0;
    const demo = attract();
    // Asked for less motion, the lawn behind the lobby is one moment of that match, held.
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frozen: sq.State | null = null;
    if (still) for (let at = 0; at <= HELD_MS; at += 100) frozen = demo(at);
    let shownAt = 0;
    // Nothing moves in a held moment, so it is drawn while it settles (a new lawn, a new size) and then once
    // a second (a phone can drop a canvas it had in the background), not sixty times.
    let drawn = 0;
    let drawnBy: LawnScene | null = null;
    let drawnSize = '';
    const hud = hudRef.current;
    const write = (el: HTMLElement | null | undefined, text: string, bump = false): void => {
      if (!el || seen.current.get(el) === text) return;
      const first = !seen.current.has(el);
      seen.current.set(el, text);
      el.textContent = text;
      if (bump && !first) el.animate([{ transform: 'scale(1.4)' }, { transform: 'scale(1)' }], { duration: 160, easing: 'ease-out' });
    };
    const mark = (el: HTMLElement | null | undefined, name: string, value: string | null): void => {
      if (!el) return;
      if (value === null) delete el.dataset[name];
      else if (el.dataset[name] !== value) el.dataset[name] = value;
    };
    /** Put what the coach points at under its pointer: the squirrel of the step, and the guard's card, then its place. */
    const point = ({ drill, coach }: Teaching): void => {
      const lawn = sceneRef.current;
      const put = (el: HTMLElement | null, to: { readonly x: number; readonly y: number } | null | undefined): void => {
        if (el && to) el.style.transform = `translate(${to.x}px, ${to.y}px)`;
      };
      const kind = coach.step?.id === 'student' ? 'hoodie' : 'gray';
      const it = drill.state.squirrels.find((q) => q.field === 0 && !q.out && q.kind === kind);
      if (it) put(targetRef.current, lawn?.squirrelPoint(it.id));
      const card = heldRef.current ? null : cardRefs.current[handRef.current.indexOf('beagle')]?.getBoundingClientRect();
      const box = stageRef.current?.getBoundingClientRect();
      put(guardRef.current, card && box ? { x: card.x + card.width / 2 - box.x, y: card.y + card.height / 2 - box.y } : lawn?.padPoint(TAUGHT_PAD));
      // The note stands by what it is about, and is placed again once that has moved (a squirrel runs, a card is picked up).
      const spot = (coach.step?.point === 'guard' ? guardRef.current : targetRef.current)?.getBoundingClientRect();
      const was = notedRef.current;
      if (spot && Math.hypot(spot.x - was.x, spot.y - was.y) > 12) {
        notedRef.current = { x: spot.x, y: spot.y };
        moved();
      }
    };
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const taught = teachRef.current;
      const duelNow = taught?.drill ?? matchRef.current;
      const match = duelNow?.match ?? null;
      const now = frozen && !match ? shownAt : (shownAt = Math.max(shownAt, performance.now()));
      const state = match && duelNow ? duelNow.frame() : (frozen ?? demo(now));
      stateRef.current = match ? state : null;
      const at = match && duelNow ? duelNow.at() : 0;
      const lawn = sceneRef.current;
      const size = `${canvasRef.current?.clientWidth}x${canvasRef.current?.clientHeight}`;
      if (match || !frozen || lawn !== drawnBy || size !== drawnSize) drawn = 0;
      drawnBy = lawn;
      drawnSize = size;
      drawn += 1;
      if (drawn <= 30 || drawn % 60 === 0) lawn?.frame({
        now,
        state,
        seat: match?.seat ?? 0,
        mode: match ? 'play' : 'lobby',
        aim: aimRef.current,
        placing: match ? heldRef.current : null,
        pad: padRef.current,
        party: Boolean(match && state?.outcome),
        top: match ? (topRef.current?.offsetHeight ?? 0) : 0,
        bottom: match ? (dockRef.current?.offsetHeight ?? 0) : 0,
      });
      const queue = matchRef.current;
      if (queue?.queued) {
        const { since, computerAt } = queue.queued;
        hud.wait?.style.setProperty('--sq-part', String(Math.max(0, Math.min(1, (queue.now() - since) / Math.max(1, computerAt - since)))));
      }
      if (!match || !state) return;
      if (taught) {
        taught.coach.see(taught.drill.state, now);
        point(taught);
      }
      const me = state.sides[match.seat];
      const them = state.sides[duel.other(match.seat)];
      write(hud.mine, String(me.fries), true);
      write(hud.theirs, String(them.fries), true);
      hud.myBar?.style.setProperty('--sq-part', String(me.fries / sq.FRIES));
      hud.theirBar?.style.setProperty('--sq-part', String(them.fries / sq.FRIES));
      write(hud.acorns, String(me.acorns), true);
      const over = at >= sq.REGULATION_MS;
      const today = sq.twistOf(match.seed);
      const rush = at >= sq.rushAt(today);
      write(hud.income, `+${sq.income(me) + (rush ? 1 : 0)}`);
      // The clock stops where the match did.
      const until = state.outcome ? state.outcome.at : at;
      const extra = Math.floor((until - sq.REGULATION_MS) / 1000);
      write(hud.clock, extra >= 0 ? `+0:${String(extra).padStart(2, '0')}` : clock(sq.REGULATION_MS - Math.max(0, until)));
      mark(stageRef.current, 'tempo', state.outcome ? null : over ? 'over' : rush ? 'rush' : null);
      mark(stageRef.current, 'low', !state.outcome && me.fries <= 5 ? '' : null);
      // What to do next, said until it is done once: tap one, then (with acorns for any card) send one.
      const cue = taught || state.outcome || over ? null : me.tapped === 0 ? 'tap' : me.plays === 0 && me.stash === 0 && sq.handOf(me).every((card) => me.acorns >= sq.costOf(card)) ? 'send' : null;
      mark(stageRef.current, 'cue', heldRef.current && !taught ? 'put' : cue);
      mark(stageRef.current, 'soon', at < 0 && !state.outcome ? '' : null);
      write(hud.count, taught || at >= 700 || state.outcome ? '' : at >= 0 ? 'Go' : at > -2_700 ? String(Math.ceil(-at / 900)) : '');
      // The hand as it lies now. A card that is played is gone at once, and the next one is in its place.
      const cards = state.outcome ? handRef.current : me.cards.slice(0, sq.HAND_SIZE + 1);
      if (cards.some((c, i) => c !== handRef.current[i])) {
        handRef.current = cards;
        setHand(cards);
        if (heldRef.current && !sq.handOf(me).includes(heldRef.current)) hold(null);
      }
      cards.slice(0, sq.HAND_SIZE).forEach((card, i) => {
        const el = cardRefs.current[i];
        if (!el) return;
        const cost = sq.costOf(card);
        el.style.setProperty('--sq-part', String(Math.min(1, me.acorns / cost)));
        mark(el, 'ready', me.acorns >= cost ? '' : null);
      });
      const bury = sq.buryCost(me.stash, today);
      if (hud.bury) {
        write(hud.bury.querySelector('b'), bury === null ? 'Full' : String(bury));
        hud.bury.style.setProperty('--sq-part', String(bury === null ? 0 : Math.min(1, me.acorns / bury)));
        mark(hud.bury, 'ready', bury !== null && me.acorns >= bury ? '' : null);
        mark(hud.bury, 'stash', String(me.stash));
      }
      const said = (side: sq.Side): string => (side.taunt && state.at - side.taunt.at < sq.TAUNT_MS ? SAY[side.taunt.say] : '');
      write(hud.mySay, said(me));
      write(hud.theirSay, muteRef.current ? '' : said(them));
      const smear = Math.max(0, Math.min(1, (me.smearUntil - Math.max(0, at)) / 700));
      if (hud.smear) hud.smear.style.opacity = state.outcome ? '0' : String(smear);
      // Every few taps in a row pays extra, and says so over the tray.
      if (me.combo !== was.current.combo) {
        const bonus = me.combo > was.current.combo ? sq.comboBonus(me.combo, sq.comboEvery(today)) * sq.worth(state) : 0;
        was.current.combo = me.combo;
        const tray = sceneRef.current?.trayPoint();
        if (bonus && tray) {
          float(tray.x, tray.y - 36, `${me.combo} in a row +${bonus}`, 'good');
          feel('right');
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const no = (el: HTMLElement | null | undefined): void => void el?.animate([{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 140 });

  /** Press a card: a send goes at once, a guard is picked up (or put back) and waits for a place. */
  function press(i: number): void {
    const card = handRef.current[i];
    const state = stateRef.current;
    const now = board();
    if (!card || !state || !now?.match) return;
    if (!sq.isGuard(card)) {
      hold(null);
      if (!now.act({ t: 'play', card })) no(cardRefs.current[i]);
    } else if (heldRef.current === card) hold(null);
    else if (state.sides[now.match.seat].acorns < sq.costOf(card)) no(cardRefs.current[i]);
    else hold(card);
  }

  function put(pad: number | null): void {
    const card = heldRef.current;
    if (!card || pad === null) return;
    if (board()?.act({ t: 'play', card, pad })) hold(null);
    else no(cardRefs.current[handRef.current.indexOf(card)]);
  }

  function bury(): void {
    if (!board()?.act({ t: 'bury' })) no(hudRef.current.bury);
    else play('turn');
  }

  /** The place for a guard under a point on the screen. */
  function padAt(x: number, y: number): number | null {
    const box = canvasRef.current?.getBoundingClientRect();
    return box ? (sceneRef.current?.pickPad(x - box.left, y - box.top) ?? null) : null;
  }

  function tapAt(e: ReactPointerEvent<HTMLCanvasElement>): void {
    const duelNow = board();
    if (!duelNow?.match || duelNow.phase !== 'playing') return;
    e.preventDefault();
    setTalking(false);
    if (heldRef.current) {
      const pad = padAt(e.clientX, e.clientY);
      if (pad !== null) return put(pad);
    }
    const box = e.currentTarget.getBoundingClientRect();
    const id = sceneRef.current?.pick(e.clientX - box.left, e.clientY - box.top);
    if (id !== null && id !== undefined) duelNow.act({ t: 'tap', id });
  }

  // On a phone a drag in from the screen's edge goes back a page. Not from the lawn, mid-match.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const hold = (e: TouchEvent): void => {
      if (teachRef.current || matchRef.current?.match) e.preventDefault();
    };
    canvas.addEventListener('touchstart', hold, { passive: false });
    return () => canvas.removeEventListener('touchstart', hold);
  }, []);

  // The keyboard plays the whole match: 1 to 4 play a card, 5 buries, the arrows aim, Space taps.
  const keys = useRef({ press, put, bury, hold });
  useEffect(() => {
    keys.current = { press, put, bury, hold };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const duelNow = teachRef.current?.drill ?? matchRef.current;
      const state = stateRef.current;
      if (!duelNow?.match || duelNow.phase !== 'playing' || !state || e.metaKey || e.ctrlKey || e.altKey) return;
      const slot = '1234'.indexOf(e.key);
      if (slot >= 0) {
        e.preventDefault();
        return keys.current.press(slot);
      }
      if (e.key === '5') {
        e.preventDefault();
        return keys.current.bury();
      }
      if (e.key === 'Escape' && heldRef.current) {
        e.preventDefault();
        return keys.current.hold(null);
      }
      const tap = e.key === ' ' || e.key === 'Enter';
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if ((!tap && !step) || (tap && e.target instanceof HTMLButtonElement)) return;
      e.preventDefault();
      if (heldRef.current) {
        // A guard in hand: the arrows go round the free places.
        const mine = state.sides[duelNow.match.seat].guards;
        const free = sq.PADS.map((_, i) => i).filter((i) => !mine.some((g) => g.pad === i));
        const at = free.indexOf(padRef.current ?? -1);
        if (step || at < 0) padRef.current = free[at < 0 ? 0 : (at + step + free.length) % free.length] ?? null;
        else keys.current.put(padRef.current);
        return;
      }
      // The ones on this lawn, soonest to the tray first. A student in a hoodie is never aimed at first.
      const mine = state.squirrels.filter((q) => q.field === duelNow.match?.seat && !q.out && q.bornAt <= state.at).sort((a, b) => a.hitAt - b.hitAt);
      const here = mine.findIndex((q) => q.id === aimRef.current);
      const first = mine.find((q) => q.kind !== 'hoodie') ?? mine[0];
      if (step) aimRef.current = (here < 0 ? first : mine[(here + step + mine.length) % mine.length])?.id ?? null;
      else {
        const target = here < 0 ? first : mine[here];
        if (target) duelNow.act({ t: 'tap', id: target.id });
        aimRef.current = target?.id ?? null;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function choose(which: sq.Card): void {
    setShown(which);
    if (order.includes(which) || !sq.unlocked(which, played)) return;
    // Six go to the lawn: a seventh takes the place of the one picked longest ago.
    const next = [...order.slice(1), which];
    setPicked(next);
    keep(DECK_KEY, JSON.stringify(next));
  }

  function fresh(): void {
    aimRef.current = null;
    was.current.combo = 0;
    seen.current.clear();
    handRef.current = [];
    hold(null);
  }

  /** The lesson is over, by its last key or by Skip: it does not open by itself again. */
  function taught(): void {
    first.seen();
    setReplay(false);
    setLesson(null);
    teachRef.current = null;
    fresh();
  }

  function start(): void {
    fresh();
    matchRef.current?.queue(deck, mode === 'practice' || against === 'computer', against === 'casual');
  }

  const result = d?.result ?? null;
  const won = result && m ? (result.outcome.winner === null ? null : result.outcome.winner === m.seat) : null;
  const them = m ? m.sides[duel.other(m.seat)] : null;
  const final = d?.final ?? null;
  const standing = lobby ?? null;
  const today = standing?.today as sq.Twist | null | undefined;
  // What finishing this match unlocked, or else the nearest thing to go for: one, never a list.
  const counted = Boolean(result?.rating);
  const after = d?.done ?? 0;
  const gained = counted ? sq.CARDS.find((c) => sq.UNLOCK[c] === after) : undefined;
  const coming = counted ? sq.nextCard(after) : null;
  const next = standing?.next ?? null;
  const said =
    lesson ? 'Practice, against the computer.' : phase === 'queued' ? 'Looking for a student to play.' : phase === 'playing' && d?.away ? AWAY_SAID : phase === 'playing' && them ? `Match on, against ${them.computer ? 'the computer' : `@${them.card?.handle ?? 'a student'}`}.` : phase === 'over' ? (won === null ? 'Draw.' : won ? 'You won.' : 'You lost.') : '';

  return (
    <div className="sq" style={roomStyle('squirrels')} {...(live ? { 'data-live': '' } : {})}>
      <title>Squirrels · Afterclass</title>
      <p className="ac-sr" role="status">
        {said}
      </p>
      <div className="sq-stage" ref={stageRef}>
        <canvas className="sq-canvas" ref={canvasRef} onPointerDown={tapAt} aria-hidden="true" />
        {drawn ? null : <p className="sq-blank">This device can&apos;t draw the lawn.</p>}
        <div
          className="sq-smear"
          aria-hidden="true"
          ref={(el) => {
            hudRef.current.smear = el;
          }}
        >
          <i />
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="sq-fx" ref={fxRef} aria-hidden="true" />

        {live ? null : (
          <>
            {standing ? (
              <p className="sq-rank">
                <b>{tierName(standing.tier)}</b>
                <span>{standing.rating}</span>
                <small>
                  {next ? `${next.away} to ${tierName(next.tier)}` : null}
                  {next && standing.played ? ' · ' : null}
                  {standing.played ? `${standing.won}W ${standing.lost}L` : null}
                </small>
              </p>
            ) : null}
            <div className="sq-title">
              <h1>Squirrels</h1>
              <p>Guard your fries. Wreck theirs.</p>
            </div>
            {mode === 'practice' || mode === 'ranked' ? <ReplayKey title="How to play" onReplay={() => setReplay(true)} /> : null}
          </>
        )}

        {m && them ? (
          <>
            <div className="sq-top" ref={topRef}>
              <div className="sq-who">
                {them.card ? <Avatar card={them.card} size={32} /> : <span className="sq-chip">CPU</span>}
                <span className="sq-who-text">
                  <b>{them.card ? (them.card.displayName ?? `@${them.card.handle}`) : 'Computer'}</b>
                  <small>{m.practice ? 'Practice' : m.wins[0] + m.wins[1] > 0 ? `Set ${m.wins[m.seat]}–${m.wins[duel.other(m.seat)]}` : them.computer ? 'Your level' : tierName(them.tier)}</small>
                </span>
              </div>
              <div
                className="sq-clock"
                role="timer"
                ref={(el) => {
                  hudRef.current.clock = el;
                }}
              />
              <div className="sq-count-of sq-count-of--theirs">
                <FryIcon />
                <b
                  ref={(el) => {
                    hudRef.current.theirs = el;
                  }}
                />
                <span className="sq-meter">
                  <i
                    ref={(el) => {
                      hudRef.current.theirBar = el;
                    }}
                  />
                </span>
              </div>
              <div className="sq-under">
                <p
                  className="sq-say sq-say--theirs"
                  ref={(el) => {
                    hudRef.current.theirSay = el;
                  }}
                />
                {twist ? (
                  <div className="sq-soon">
                    <TwistLine twist={twist} />
                  </div>
                ) : null}
                <p className="sq-rush">Rush. Double acorns.</p>
                <p className="sq-sudden">Next fry loses</p>
                {d?.away && phase === 'playing' && !lesson ? <Away className="sq-away" left={() => matchRef.current?.awayLeft() ?? null} /> : null}
              </div>
            </div>

            <div className="sq-dock" ref={dockRef}>
              <p className="sq-cue">
                <span>Tap squirrels off your lawn</span>
                <span>Play a card</span>
                <span>Tap a gold ring</span>
              </p>
              <p
                className="sq-say sq-say--mine"
                ref={(el) => {
                  hudRef.current.mySay = el;
                }}
              />
              {phase === 'playing' && !lesson ? (
                <div className="sq-talk">
                  {talking ? (
                    <div className="sq-lines" role="group" aria-label="Say something">
                      {sq.TAUNTS.map((say) => (
                        <button
                          key={say}
                          type="button"
                          onClick={() => {
                            matchRef.current?.act({ t: 'taunt', say });
                            setTalking(false);
                          }}
                        >
                          {SAY[say]}
                        </button>
                      ))}
                      <button
                        type="button"
                        aria-pressed={mute}
                        onClick={() => {
                          setMuted(!mute);
                          keep(MUTE_KEY, mute ? '0' : '1');
                        }}
                      >
                        {mute ? 'Unmute them' : 'Mute them'}
                      </button>
                    </div>
                  ) : null}
                  <button type="button" className="sq-talk-key" aria-label="Say something" aria-expanded={talking} onClick={() => setTalking(!talking)}>
                    <SayIcon />
                  </button>
                </div>
              ) : null}
              <div className="sq-mine">
                <div className="sq-count-of" aria-label="Your fries">
                  <FryIcon />
                  <b
                    ref={(el) => {
                      hudRef.current.mine = el;
                    }}
                  />
                  <span className="sq-meter">
                    <i
                      ref={(el) => {
                        hudRef.current.myBar = el;
                      }}
                    />
                  </span>
                </div>
                <div className="sq-count-of" aria-label="Your acorns" data-teach="acorns">
                  <AcornIcon />
                  <b
                    ref={(el) => {
                      hudRef.current.acorns = el;
                    }}
                  />
                  <small
                    ref={(el) => {
                      hudRef.current.income = el;
                    }}
                  />
                </div>
                {hand[sq.HAND_SIZE] && portraits ? (
                  <span className="sq-next" aria-label={`Next card: ${NAME[hand[sq.HAND_SIZE] as sq.Card]}`}>
                    <small>Next</small>
                    {/* eslint-disable-next-line @next/next/no-img-element -- drawn on this page: a data address */}
                    <img src={portraits[art(hand[sq.HAND_SIZE] as sq.Card)]} alt="" draggable={false} />
                  </span>
                ) : null}
                {phase === 'playing' && !lesson ? (
                  <QuitKey
                    className="sq-quit"
                    label="Give up"
                    cost={m.practice ? 'Practice. It counts nowhere.' : m.sides[m.seat].casual ? 'You lose this one. Your rank stays.' : 'This match counts as a loss.'}
                    onAsk={(open) => {
                      if (open) hold(null); // the finger that held a guard's card lifts in the question
                    }}
                    onQuit={() => matchRef.current?.act({ t: 'forfeit' })}
                  />
                ) : null}
              </div>
              <div className="sq-hand">
                {hand.slice(0, sq.HAND_SIZE).map((card, i) => (
                  <button
                    key={i}
                    type="button"
                    className="sq-send"
                    data-card={card}
                    data-teach={`card-${card}`}
                    {...(held === card ? { 'data-held': '' } : {})}
                    {...(sq.isGuard(card) ? { 'data-guard': '' } : {})}
                    ref={(el) => {
                      cardRefs.current[i] = el;
                    }}
                    disabled={!on}
                    aria-label={`${sq.isGuard(card) ? 'Guard with' : 'Send'} ${NAME[card]}, ${sq.costOf(card)} acorns`}
                    aria-keyshortcuts={String(i + 1)}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      press(i);
                      // A guard can also be dragged from here to its place.
                      if (heldRef.current) e.currentTarget.setPointerCapture(e.pointerId);
                    }}
                    onPointerMove={(e) => {
                      if (heldRef.current === card && e.currentTarget.hasPointerCapture(e.pointerId)) padRef.current = padAt(e.clientX, e.clientY);
                    }}
                    onPointerUp={() => {
                      if (heldRef.current === card) put(padRef.current);
                    }}
                    onPointerCancel={() => hold(null)}
                    onClick={(e) => {
                      // A press from the keyboard: the pointer has already done it.
                      if (e.detail === 0) press(i);
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- drawn on this page: a data address */}
                    {portraits ? <img src={portraits[art(card)]} alt="" draggable={false} /> : null}
                    {countOf(card, twist) > 1 ? <em>×{countOf(card, twist)}</em> : null}
                    <span>
                      <AcornIcon />
                      {sq.costOf(card)}
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  className="sq-bury"
                  data-teach="bury"
                  ref={(el) => {
                    hudRef.current.bury = el;
                  }}
                  disabled={!on}
                  aria-label="Bury acorns: more come in for the rest of the match"
                  aria-keyshortcuts="5"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    bury();
                  }}
                  onClick={(e) => {
                    if (e.detail === 0) bury();
                  }}
                >
                  <small>Bury</small>
                  <i aria-hidden="true" />
                  <span>
                    <AcornIcon />
                    <b />
                  </span>
                </button>
              </div>
            </div>

            <p
              className="sq-count"
              aria-hidden="true"
              ref={(el) => {
                hudRef.current.count = el;
              }}
            />
          </>
        ) : null}

        {lesson ? (
          <>
            <span className="sq-target" data-teach="target" {...(lesson.coach.step?.id === 'tap' ? { 'data-ring': '' } : {})} ref={targetRef} />
            <span className="sq-target" data-teach="guard" ref={guardRef} />
            <CoachMark
              coach={lesson.coach}
              state={{ ...lesson.drill.state }}
              stage={stageRef}
              last="Play for real"
              onPlay={() => {
                taught();
                start();
              }}
              onSkip={taught}
            />
          </>
        ) : null}

        {phase === 'queued' && !lesson ? (
          <div className="sq-over">
            <p className="sq-over-title">{against === 'casual' ? 'Finding a casual match' : 'Finding a student'}</p>
            <span
              className="sq-meter sq-meter--wait"
              ref={(el) => {
                hudRef.current.wait = el;
              }}
            >
              <i />
            </span>
            <p className="sq-over-line">Nobody around in six seconds and the computer plays you.</p>
            <button type="button" className="ac-btn ac-btn--quiet" onClick={() => matchRef.current?.leave()}>
              Cancel
            </button>
          </div>
        ) : null}

        {phase === 'over' && result && m ? (
          <div className="sq-over" data-result={won === null ? 'draw' : won ? 'win' : 'loss'}>
            <p className="sq-verdict">{won === null ? 'Draw' : won ? 'You win' : 'You lose'}</p>
            <p className="sq-over-line">{won === null ? (result.outcome.reason === 'empty' ? 'Both trays went at once.' : 'Level to the last fry.') : (REASON[result.outcome.reason]?.[won ? 0 : 1] ?? '')}</p>
            {final ? (
              <p className="sq-score" aria-label={`Fries left: you ${final.mine.fries}, them ${final.theirs.fries}`}>
                <span>You</span>
                <b>{final.mine.fries}</b>
                <FryIcon />
                <b>{final.theirs.fries}</b>
                <span>Them</span>
              </p>
            ) : null}
            {m.practice ? (
              <p className="sq-over-line">Practice. It counts nowhere.</p>
            ) : !result.rating ? (
              <p className="sq-over-line">This one was not counted.</p>
            ) : m.sides[m.seat].casual ? (
              <p className="sq-over-line">Casual. Your rank stays put.</p>
            ) : (
              <p className="sq-rating">
                <b>{result.rating.after}</b>
                <span data-way={result.rating.after >= result.rating.before ? 'up' : 'down'}>
                  {result.rating.after >= result.rating.before ? '+' : '−'}
                  {Math.abs(result.rating.after - result.rating.before)}
                </span>
                <small>{duel.tierOf(result.rating.after).name}</small>
              </p>
            )}
            {gained && portraits ? (
              <div className="sq-gained">
                {/* eslint-disable-next-line @next/next/no-img-element -- drawn on this page: a data address */}
                <img src={portraits[art(gained)]} alt="" />
                <p>
                  <b>New card: {NAME[gained]}</b>
                  {LINE[gained]}
                </p>
              </div>
            ) : coming ? (
              <p className="sq-goal">
                <LockIcon />
                {NAME[coming.card]} in {matches(coming.away)}
              </p>
            ) : result.rating && duel.nextTier(result.rating.after) ? (
              <p className="sq-goal">
                {duel.nextTier(result.rating.after)?.away} to {duel.nextTier(result.rating.after)?.tier.name}
              </p>
            ) : null}
            {result.wins[0] + result.wins[1] > 1 ? (
              <p className="sq-set">
                {duel.setWinner(result.wins) === null ? 'Set' : duel.setWinner(result.wins) === m.seat ? 'You took the set' : 'They took the set'} {result.wins[m.seat]}–{result.wins[duel.other(m.seat)]}
              </p>
            ) : null}
            <div className="sq-keys sq-keys--stack">
              {d?.rematch === 'gone' || !d ? null : (
                <button type="button" className="ac-btn sq-play" disabled={d.rematch === 'asked'} onClick={() => matchRef.current?.again()}>
                  {d.rematch === 'asked' ? 'Waiting for them' : d.rematch === 'wanted' ? 'They want a rematch' : 'Rematch'}
                </button>
              )}
              <div className="sq-keys">
                <button
                  type="button"
                  className={d?.rematch === 'gone' ? 'ac-btn' : 'ac-btn ac-btn--quiet'}
                  onClick={() => {
                    matchRef.current?.done();
                    start();
                  }}
                >
                  {m.practice ? 'Again' : 'New match'}
                </button>
                <button type="button" className="ac-btn ac-btn--quiet" onClick={() => matchRef.current?.done()}>
                  Done
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      {live ? null : (
        <div className="sq-lobby">
          {mode === 'shut' ? (
            <>
              <Notice>{home.error || <>Squirrels isn&apos;t open here yet.</>}</Notice>
              <Link className="ac-btn ac-btn--quiet" href="/arcade">
                Back to the arcade
              </Link>
            </>
          ) : (
            <>
              {today ? <TwistLine twist={today} /> : null}
              <div className="sq-deck" role="group" aria-label="The six cards you bring">
                {sq.CARDS.map((card) => {
                  const mine = sq.unlocked(card, played);
                  return (
                    <button
                      key={card}
                      type="button"
                      className="sq-card"
                      aria-pressed={deck.includes(card)}
                      aria-label={mine ? `${NAME[card]}, ${sq.costOf(card)} acorns` : `${NAME[card]}, locked`}
                      {...(mine ? {} : { 'data-locked': '' })}
                      {...(sq.isGuard(card) ? { 'data-guard': '' } : {})}
                      onClick={() => choose(card)}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- drawn on this page: a data address */}
                      {portraits ? <img src={portraits[art(card)]} alt="" draggable={false} /> : <i />}
                      {mine && countOf(card, today) > 1 ? <em>×{countOf(card, today)}</em> : null}
                      <span>
                        {mine ? <AcornIcon /> : <LockIcon />}
                        {mine ? sq.costOf(card) : null}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="sq-line">
                <b>{NAME[shown]}.</b> {LINE[shown]}
                {sq.unlocked(shown, played) ? null : mode === 'ranked' ? ` Yours in ${matches((sq.UNLOCK[shown] ?? 0) - played)}.` : ' Sign in to unlock it by playing.'}
              </p>
              {d?.missed ? <Notice>{d.gone ? missedLine(d.gone, REASON) : 'That match ended while you were away.'}</Notice> : null}
              {d?.full ? <Notice tone="bad">Every lawn is taken. Try again in a minute.</Notice> : null}
              {home.error ? <Notice tone="bad">{home.error}</Notice> : null}
              {phase === 'taken' ? (
                <div className="sq-keys sq-keys--stack">
                  <Notice>Squirrels is open in another tab.</Notice>
                  <button type="button" className="ac-btn" onClick={() => matchRef.current?.retake()}>
                    Play here
                  </button>
                </div>
              ) : (
                <>
                  {mode === 'ranked' ? (
                    <div className="sq-against" role="radiogroup" aria-label="Who you play">
                      {AGAINST.map(([id, name]) => (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={against === id}
                          onClick={() => {
                            setAsked(id);
                            keep(AGAINST_KEY, id);
                          }}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <button type="button" className="ac-btn sq-play" disabled={phase !== 'idle' || !drawn} onClick={start}>
                    {phase === 'idle' || mode === 'wait' ? 'Play' : 'Connecting…'}
                  </button>
                </>
              )}
              {mode === 'practice' ? (
                <p className="sq-foot">
                  This is practice against the computer. <SignInLink className="ac-link" /> to play students and keep a rank.
                </p>
              ) : standing?.played ? (
                <p className="sq-foot">
                  {standing.lastTier ? `Last month: ${tierName(standing.lastTier)}. ` : null}New season in <span data-look="live">{daysTo(standing.seasonEnds)}</span> {daysTo(standing.seasonEnds) === 1 ? 'day' : 'days'}.
                </p>
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  );
}
