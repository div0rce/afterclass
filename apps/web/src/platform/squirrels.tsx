'use client';

// apps/web — the Squirrels room (docs/SQUIRRELS.md): the lobby, a live match and its result, on one
// page. The lawn is drawn by `squirrels-scene` and the match is kept by `duel-client`; this file is
// the screen around them. While a match is on, nothing here is rendered by React more than a few
// times: the clock, the counts and the cards are written straight to the page every frame.
//
// A visitor plays practice matches against the computer on their own device. A signed-in student
// plays for a rank. The computer is always called the computer, and a result never leads to a shop.
// Keyboard: 1 to 4 send a squirrel, the arrows pick one on your lawn, Space taps it.
import './squirrels.css';
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { duel, squirrels as sq } from '@quad/core';
import { useApi } from './api';
import { AWAY_SAID, Away, missedLine } from './duel-away';
import { Duel, duelUrl } from './duel-client';
import { feel, play } from './feed-juice';
import { How } from './howto';
import { QuitKey, useInPlay } from './in-play';
import { Avatar } from './pixels';
import { usePlayer } from './player';
import type { LawnScene, SceneEvent } from './squirrels-scene';
import { Notice, SignInLink, roomStyle } from './ui';

type Match = Duel<sq.State, sq.Cmd, sq.Deck>;
/** The match as the screen shows it: copied off the live one each time it says something changed. */
type Shown = Pick<Match, 'phase' | 'match' | 'result' | 'away' | 'missed' | 'gone' | 'full'> & { readonly final: sq.Side | null };

const NAME: Readonly<Record<sq.Send, string>> = { sprinter: 'Sprinter', chonk: 'Chonk', hoodie: 'Hoodie', gang: 'Gang', mustard: 'Mustard', digger: 'Digger' };
const LINE: Readonly<Record<sq.Send, string>> = {
  sprinter: 'Fast. One tap.',
  chonk: 'Takes five taps. Eats four fries.',
  hoodie: 'A student. Tapping it costs them fries.',
  gang: 'Four babies at once.',
  mustard: 'Gets through and their screen is mustard.',
  digger: 'Comes up right next to their tray.',
};
const REASON: Readonly<Record<string, readonly [win: string, loss: string]>> = {
  empty: ['Their tray is empty.', 'Your tray is empty.'],
  time: ['More fries at the bell.', 'Fewer fries at the bell.'],
  overtime: ['They lost a fry first.', 'You lost a fry first.'],
  forfeit: ['They walked off.', 'You walked off.'],
};
/** A campus with no color on file, and a visitor with no campus. */
const ANY_CAMPUS = '#2743ff';
const DECK_KEY = 'ac.squirrels.deck';
/** Where the lobby's match is held for a player who asked for less motion: three squirrels on the run. */
const HELD_MS = 39_100;

const tierName = (id: string): string => duel.TIERS.find((t) => t.id === id)?.name ?? id;
const clock = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const inOrder = (deck: readonly sq.Send[]): sq.Deck => sq.SENDS.filter((s) => deck.includes(s));

/** The deck last played with, as this device kept it, in the order it was picked. */
const keptRaw = (): string | null => {
  try {
    return window.localStorage.getItem(DECK_KEY);
  } catch {
    return null;
  }
};
const never = (): (() => void) => () => undefined;

function readDeck(raw: string | null): readonly sq.Send[] {
  try {
    const kept = JSON.parse(raw ?? 'null') as unknown;
    return sq.isDeck(kept) ? kept : sq.DEFAULT_DECK;
  } catch {
    return sq.DEFAULT_DECK;
  }
}

/** Two computers playing each other, for the lawn behind the lobby. It starts over when it ends. */
function attract(): (now: number) => sq.State {
  const decks: readonly [sq.Deck, sq.Deck] = [sq.DEFAULT_DECK, ['sprinter', 'gang', 'mustard', 'digger']];
  let state = sq.start(1, decks);
  let t0: number | null = null;
  let stepped = 0;
  let round = 1;
  return (now) => {
    t0 ??= now;
    let at = now - t0;
    // A tab left in the background comes back to a fresh lawn, not to a minute of catching up.
    if (at - stepped > 5_000 || (state.outcome && at > state.outcome.at + 2_500)) {
      round += 1;
      state = sq.start(round, decks);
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

/** The game's own cards need to know one thing: that it can be played here (docs/FRONTEND.md §9b-3). */
const OPEN = { open: true } as const;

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

  const kept = useSyncExternalStore(never, keptRaw, () => null);
  const [picked, setPicked] = useState<readonly sq.Send[] | null>(null);
  const order = picked ?? readDeck(kept);
  const deck = inOrder(order);
  const [shown, setShown] = useState<sq.Send>('sprinter');
  const [portraits, setPortraits] = useState<Readonly<Record<sq.Kind, string>> | null>(null);
  const [drawn, setDrawn] = useState(true);
  const [d, setD] = useState<Shown | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const hudRef = useRef<Partial<Record<'clock' | 'mine' | 'theirs' | 'myBar' | 'theirBar' | 'acorns' | 'income' | 'count' | 'wait' | 'smear', HTMLElement | null>>>({});
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const sceneRef = useRef<LawnScene | null>(null);
  const matchRef = useRef<Match | null>(null);
  const stateRef = useRef<sq.State | null>(null);
  /** Whether the last match was asked for against the computer. */
  const askedRef = useRef(false);
  const aimRef = useRef<number | null>(null);
  const deckRef = useRef(deck);
  const skill = useRef<number>(duel.FIRST_MATCH_SKILL);
  const seen = useRef(new Map<HTMLElement, string>());
  const was = useRef<{ phase: string; combo: number }>({ phase: '', combo: 0 });
  const missedBefore = useRef(false);
  const reload = useRef(home.reload);

  const m = d?.match ?? null;
  // In a match, the four it is played with: another device, or a tap just after Play, may have picked others since.
  const hand = m ? m.loadouts[m.seat] : deck;
  useEffect(() => {
    deckRef.current = hand;
    reload.current = home.reload;
  });

  const phase = d?.phase ?? (mode === 'shut' ? 'closed' : mode === 'practice' ? 'idle' : 'connecting');
  const live = phase === 'queued' || phase === 'playing' || phase === 'over';
  // A match being looked for or played is not left by accident (docs/FRONTEND.md §9h). While one is looked
  // for the way out is Cancel, and the browser's back presses it.
  useInPlay(phase === 'queued' || phase === 'playing', () => {
    if (matchRef.current?.phase === 'queued') matchRef.current.leave();
  });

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

  const onEvent = useRef<(e: SceneEvent) => void>(() => undefined);
  useEffect(() => {
    onEvent.current = (e) => {
      // The lobby's lawn is two computers: it makes no noise and says nothing.
      if (!matchRef.current?.match) return;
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
          reload.current();
        }
        const { phase, match, result, away, missed, gone, full } = next;
        // A match that ended while the page was away changed the record as much as one seen to its end.
        if (missed && !missedBefore.current) reload.current();
        missedBefore.current = missed;
        setD({ phase, match, result, away, missed, gone, full, final: (phase === 'over' && match && next.frame()?.sides[match.seat]) || null });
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
    let held: sq.State | null = null;
    if (still) for (let at = 0; at <= HELD_MS; at += 100) held = demo(at);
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
    const frame = (): void => {
      raf = requestAnimationFrame(frame);
      const duelNow = matchRef.current;
      const match = duelNow?.match ?? null;
      const now = held && !match ? shownAt : (shownAt = Math.max(shownAt, performance.now()));
      const state = match && duelNow ? duelNow.frame() : (held ?? demo(now));
      stateRef.current = match ? state : null;
      const at = match && duelNow ? duelNow.at() : 0;
      const lawn = sceneRef.current;
      const size = `${canvasRef.current?.clientWidth}x${canvasRef.current?.clientHeight}`;
      if (match || !held || lawn !== drawnBy || size !== drawnSize) drawn = 0;
      drawnBy = lawn;
      drawnSize = size;
      drawn += 1;
      if (drawn <= 30 || drawn % 60 === 0) lawn?.frame({
        now,
        state,
        seat: match?.seat ?? 0,
        mode: match ? 'play' : 'lobby',
        aim: aimRef.current,
        party: Boolean(match && state?.outcome),
        top: match ? (topRef.current?.offsetHeight ?? 0) : 0,
        bottom: match ? (dockRef.current?.offsetHeight ?? 0) : 0,
      });
      if (duelNow?.queued) {
        const { since, computerAt } = duelNow.queued;
        hud.wait?.style.setProperty('--sq-part', String(Math.max(0, Math.min(1, (duelNow.now() - since) / Math.max(1, computerAt - since)))));
      }
      if (!match || !state) return;
      const me = state.sides[match.seat];
      const them = state.sides[duel.other(match.seat)];
      write(hud.mine, String(me.fries), true);
      write(hud.theirs, String(them.fries), true);
      hud.myBar?.style.setProperty('--sq-part', String(me.fries / sq.FRIES));
      hud.theirBar?.style.setProperty('--sq-part', String(them.fries / sq.FRIES));
      write(hud.acorns, String(me.acorns), true);
      const over = at >= sq.REGULATION_MS;
      const rush = at >= sq.RUSH_MS;
      write(hud.income, `+${sq.income(me) * (rush ? 2 : 1)}`);
      // The clock stops where the match did.
      const until = state.outcome ? state.outcome.at : at;
      const extra = Math.floor((until - sq.REGULATION_MS) / 1000);
      write(hud.clock, extra >= 0 ? `+0:${String(extra).padStart(2, '0')}` : clock(sq.REGULATION_MS - Math.max(0, until)));
      mark(stageRef.current, 'tempo', state.outcome ? null : over ? 'over' : rush ? 'rush' : null);
      mark(stageRef.current, 'low', !state.outcome && me.fries <= 5 ? '' : null);
      // What to do next, said until it is done once: tap one, then (with acorns for any card) send one.
      const cue = state.outcome || over ? null : me.tapped === 0 ? 'tap' : me.sends === 0 && deckRef.current.every((send) => me.acorns >= sq.SEND[send].cost) ? 'send' : null;
      mark(stageRef.current, 'cue', cue);
      write(hud.count, at >= 700 || state.outcome ? '' : at >= 0 ? 'Go' : at > -2_700 ? String(Math.ceil(-at / 900)) : '');
      deckRef.current.forEach((send, i) => {
        const el = cardRefs.current[i];
        if (!el) return;
        const cost = sq.SEND[send].cost;
        el.style.setProperty('--sq-part', String(Math.min(1, me.acorns / cost)));
        mark(el, 'ready', me.acorns >= cost ? '' : null);
      });
      const smear = Math.max(0, Math.min(1, (me.smearUntil - Math.max(0, at)) / 700));
      if (hud.smear) hud.smear.style.opacity = state.outcome ? '0' : String(smear);
      // Every fifth tap in a row pays extra, and says so over the tray.
      if (me.combo !== was.current.combo) {
        const bonus = me.combo > was.current.combo ? sq.comboBonus(me.combo) : 0;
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

  function send(i: number): void {
    const which = deckRef.current[i];
    if (!which) return;
    if (!matchRef.current?.act({ t: 'send', send: which })) cardRefs.current[i]?.animate([{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 140 });
  }

  function tapAt(e: ReactPointerEvent<HTMLCanvasElement>): void {
    const duelNow = matchRef.current;
    if (!duelNow?.match || duelNow.phase !== 'playing') return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    const id = sceneRef.current?.pick(e.clientX - box.left, e.clientY - box.top);
    if (id !== null && id !== undefined) duelNow.act({ t: 'tap', id });
  }

  // On a phone a drag in from the screen's edge goes back a page. Not from the lawn, mid-match.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const hold = (e: TouchEvent): void => {
      if (matchRef.current?.match) e.preventDefault();
    };
    canvas.addEventListener('touchstart', hold, { passive: false });
    return () => canvas.removeEventListener('touchstart', hold);
  }, []);

  // The keyboard plays the whole match: 1 to 4 send, the arrows aim, Space taps.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const duelNow = matchRef.current;
      const state = stateRef.current;
      if (!duelNow?.match || duelNow.phase !== 'playing' || !state || e.metaKey || e.ctrlKey || e.altKey) return;
      const slot = '1234'.indexOf(e.key);
      if (slot >= 0) {
        e.preventDefault();
        return send(slot);
      }
      const tap = e.key === ' ' || e.key === 'Enter';
      const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if ((!tap && !step) || (tap && e.target instanceof HTMLButtonElement)) return;
      e.preventDefault();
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

  function choose(which: sq.Send): void {
    setShown(which);
    if (order.includes(which)) return;
    // Four go to the lawn: a fifth takes the place of the one picked longest ago.
    const next = [...order.slice(1), which];
    setPicked(next);
    try {
      window.localStorage.setItem(DECK_KEY, JSON.stringify(next));
    } catch {
      // A browser that keeps nothing still plays; the deck then lasts for the visit.
    }
  }

  function start(computer: boolean): void {
    askedRef.current = computer;
    aimRef.current = null;
    was.current.combo = 0;
    seen.current.clear();
    matchRef.current?.queue(deck, computer);
  }

  const result = d?.result ?? null;
  const won = result && m ? (result.outcome.winner === null ? null : result.outcome.winner === m.seat) : null;
  const them = m ? m.sides[duel.other(m.seat)] : null;
  const final = d?.final ?? null;
  const standing = lobby ?? null;
  const next = standing?.next ?? null;
  const said =
    phase === 'queued' ? 'Looking for a student to play.' : phase === 'playing' && d?.away ? AWAY_SAID : phase === 'playing' && them ? `Match on, against ${them.computer ? 'the computer' : `@${them.card?.handle ?? 'a student'}`}.` : phase === 'over' ? (won === null ? 'Draw.' : won ? 'You won.' : 'You lost.') : '';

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
              <p>Guard your fries. Send squirrels.</p>
            </div>
            {mode === 'practice' || mode === 'ranked' ? <How id="squirrels" data={OPEN} unasked={mode === 'ranked' && phase === 'idle'} corner /> : null}
          </>
        )}

        {m && them ? (
          <>
            <div className="sq-top" ref={topRef}>
              <div className="sq-who">
                {them.card ? <Avatar card={them.card} size={32} /> : <span className="sq-chip">CPU</span>}
                <span className="sq-who-text">
                  <b>{them.card ? (them.card.displayName ?? `@${them.card.handle}`) : 'Computer'}</b>
                  <small>{m.practice ? 'Practice' : tierName(them.tier)}</small>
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
                <p className="sq-sudden">Next fry loses</p>
                {d?.away && phase === 'playing' ? <Away className="sq-away" left={() => matchRef.current?.awayLeft() ?? null} /> : null}
              </div>
            </div>

            <div className="sq-dock" ref={dockRef}>
              <p className="sq-cue">
                <span>Tap squirrels before they reach your fries</span>
                <span>Spend acorns to send one</span>
              </p>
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
                <div className="sq-count-of" aria-label="Your acorns">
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
                {phase === 'playing' ? (
                  <QuitKey className="sq-quit" label="Give up" cost={m?.practice ? 'Practice. It counts nowhere.' : 'This match counts as a loss.'} onQuit={() => matchRef.current?.act({ t: 'forfeit' })} />
                ) : null}
              </div>
              <div className="sq-hand">
                {hand.map((which, i) => (
                  <button
                    key={which}
                    type="button"
                    className="sq-send"
                    ref={(el) => {
                      cardRefs.current[i] = el;
                    }}
                    disabled={phase !== 'playing'}
                    aria-label={`Send ${NAME[which]}, ${sq.SEND[which].cost} acorns`}
                    aria-keyshortcuts={String(i + 1)}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      send(i);
                    }}
                    onClick={(e) => {
                      // A press from the keyboard: the pointer has already sent it.
                      if (e.detail === 0) send(i);
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- drawn on this page: a data address */}
                    {portraits ? <img src={portraits[sq.SEND[which].kind]} alt="" draggable={false} /> : null}
                    {sq.SEND[which].count > 1 ? <em>×{sq.SEND[which].count}</em> : null}
                    <span>
                      <AcornIcon />
                      {sq.SEND[which].cost}
                    </span>
                  </button>
                ))}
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

        {phase === 'queued' ? (
          <div className="sq-over">
            <p className="sq-over-title">Finding a student</p>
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
            {result.rating ? (
              <p className="sq-rating">
                <b>{result.rating.after}</b>
                <span data-way={result.rating.after >= result.rating.before ? 'up' : 'down'}>
                  {result.rating.after >= result.rating.before ? '+' : '−'}
                  {Math.abs(result.rating.after - result.rating.before)}
                </span>
                <small>{duel.tierOf(result.rating.after).name}</small>
              </p>
            ) : (
              <p className="sq-over-line">{m.practice ? 'Practice. It counts nowhere.' : 'This one was not counted.'}</p>
            )}
            {final ? (
              <dl className="sq-stats">
                <div>
                  <dt>Tapped</dt>
                  <dd>{final.tapped}</dd>
                </div>
                <div>
                  <dt>Best run</dt>
                  <dd>{final.bestCombo}</dd>
                </div>
                <div>
                  <dt>Sent</dt>
                  <dd>{final.sends}</dd>
                </div>
              </dl>
            ) : null}
            <div className="sq-keys">
              <button
                type="button"
                className="ac-btn"
                onClick={() => {
                  // As they asked last time: a computer that only filled an empty seat does not get the next one too.
                  const again = m.practice || askedRef.current;
                  matchRef.current?.done();
                  start(again);
                }}
              >
                Again
              </button>
              <button type="button" className="ac-btn ac-btn--quiet" onClick={() => matchRef.current?.done()}>
                Done
              </button>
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
              <div className="sq-deck" role="group" aria-label="The four squirrels you bring">
                {sq.SENDS.map((which) => (
                  <button key={which} type="button" className="sq-card" aria-pressed={deck.includes(which)} aria-label={`${NAME[which]}, ${sq.SEND[which].cost} acorns`} onClick={() => choose(which)}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- drawn on this page: a data address */}
                    {portraits ? <img src={portraits[sq.SEND[which].kind]} alt="" draggable={false} /> : <i />}
                    {sq.SEND[which].count > 1 ? <em>×{sq.SEND[which].count}</em> : null}
                    <span>
                      <AcornIcon />
                      {sq.SEND[which].cost}
                    </span>
                  </button>
                ))}
              </div>
              <p className="sq-line">
                <b>{NAME[shown]}.</b> {LINE[shown]}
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
                <div className="sq-keys">
                  <button type="button" className="ac-btn sq-play" disabled={phase !== 'idle' || !drawn} onClick={() => start(mode === 'practice')}>
                    {phase === 'idle' || mode === 'wait' ? 'Play' : 'Connecting…'}
                  </button>
                  {mode === 'ranked' ? (
                    <button type="button" className="ac-btn ac-btn--quiet sq-play" disabled={phase !== 'idle' || !drawn} onClick={() => start(true)}>
                      vs computer
                    </button>
                  ) : null}
                </div>
              )}
              {mode === 'practice' ? (
                <p className="sq-foot">
                  This is practice against the computer. <SignInLink className="ac-link" /> to play students and keep a rank.
                </p>
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  );
}
