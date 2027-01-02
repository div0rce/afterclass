'use client';

// apps/web — a game played on a card of the feed (docs/FEED.md §7.17). At rest the computer plays it; a tap
// on the picture and the reader does; the reel moves on a moment after the end. One thing to do, in two or
// three words, and nothing else to read.
import './round.css';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactElement, type RefObject } from 'react';
import Link from 'next/link';
import { getTenantBySlug } from '@quad/config';
import { feed as words, rounds } from '@quad/core';
import { busFor } from './bus-hands';
import { buzz, feel, play as sound } from './feed-juice';
import { AdvanceLine, useAdvance, useReelRun } from './feed-run';
import { gameCover, roomOf } from './game-cover';
import { Sprite } from './pixels';
import { usePlayer } from './player';
import { Round, type RoundPhase } from './round-play';
import type { StageLook } from './round-stage';

/** A visitor with no campus, and a campus with no color on file. */
const ANY_CAMPUS = '#2743ff';

/** A number out of a card's id. */
const seedOf = (id: string): number => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 99_991, 7);

/** How a round looks where this reader is. */
function useLook(campus: string | null): StageLook {
  const { player } = usePlayer();
  const slug = player ? player.university.slug : campus;
  const at = slug ? getTenantBySlug(slug) : undefined;
  return { campus: at?.theme.primary ?? ANY_CAMPUS, bus: busFor(at?.words?.buses), reduced: typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches };
}

export interface RoundProps {
  readonly game: rounds.RoundGame;
  /** What the game is called where the reader is. */
  readonly name: string;
  /** Another player's round to beat: its moment, and the card's own two lines. */
  readonly against?: { readonly moment: string; readonly line: string; readonly small: string | null } | undefined;
  /** The campus a visitor's link names. */
  readonly campus?: string | null;
  /** The card's id: the same card shows the same round at rest. */
  readonly id: string;
  readonly card: RefObject<HTMLElement | null>;
  readonly onPlayed?: (said: words.RoundSaid) => void;
}

export interface RoundView {
  readonly scene: ReactElement;
  readonly info: ReactElement;
  /** The color of the game's cover, which the card is lit in. */
  readonly style: CSSProperties | undefined;
  readonly state: RoundPhase;
  readonly said: words.RoundSaid | null;
  /** The game is on the card, and not its cover. */
  readonly drawn: boolean;
  /** Something under the picture is there to be pressed. */
  readonly needs: boolean;
}

/** The two halves of a round's card: the game, and what is under it. */
export function useRound({ game, name, against, campus = null, id, card, onPlayed }: RoundProps): RoundView {
  const { player } = usePlayer();
  const { score, next } = useReelRun();
  const advance = useAdvance(card);
  const look = useLook(campus);
  const host = useRef<HTMLDivElement>(null);
  const pad = useRef<HTMLDivElement>(null);
  const said = useRef<HTMLDivElement>(null);
  const number = useRef<HTMLElement>(null);
  const left = useRef<HTMLElement>(null);
  const cue = useRef<HTMLHeadingElement>(null);
  const latest = useRef({ player, done: (_: words.RoundSaid): void => undefined });
  useEffect(() => {
    latest.current = {
      player,
      done: (what) => {
        score(what.mood);
        onPlayed?.(what);
        advance.go();
      },
    };
  });

  const [round] = useState(() => new Round({
    game, look, moment: against?.moment, seed: seedOf(id),
    practice: () => !latest.current.player,
    onDone: (what) => latest.current.done(what),
    tells: {
      feel: (kind) => (kind === 'turn' ? sound(kind) : feel(kind)),
      word: (text, tone, x, y) => {
        const layer = said.current;
        if (!layer) return;
        const el = document.createElement('span');
        el.className = 'rd-pop';
        el.dataset['tone'] = tone;
        el.textContent = text;
        el.style.translate = `${Math.round(Math.max(24, Math.min(layer.clientWidth - 24, x)))}px ${Math.round(y)}px`;
        // A few at a time: a storm of them says nothing.
        while (layer.childElementCount > 5) layer.firstElementChild?.remove();
        layer.append(el);
        window.setTimeout(() => el.remove(), 800);
      },
    },
  }, () => host.current));
  const snap = useSyncExternalStore(round.subscribe, round.read, round.read);
  const { phase, calm } = snap;

  useEffect(() => {
    const el = card.current;
    if (!el) return undefined;
    const root = el.closest('.fd');
    // The card after this one is got ready while this one is looked at.
    const about = new IntersectionObserver((entries) => round.near(entries[entries.length - 1]?.isIntersecting ?? false), { root, rootMargin: '60% 0px' });
    const on = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      round.show(last?.isIntersecting ? last.intersectionRatio : 0);
    }, { root, threshold: [0, 0.06, 0.5, 0.9] });
    about.observe(el);
    on.observe(el);
    const away = (): void => round.hold(document.hidden);
    document.addEventListener('visibilitychange', away);
    return () => {
      about.disconnect();
      on.disconnect();
      document.removeEventListener('visibilitychange', away);
      round.show(0);
      round.near(false);
    };
  }, [round, card]);

  // While it is played the picture takes the finger and the keys, and the reel gets neither.
  const live = phase === 'live';
  useEffect(() => {
    const el = pad.current;
    if (!live || !el) return undefined;
    round.hud = { number: number.current, left: left.current, cue: cue.current };
    el.focus({ preventScroll: true });
    const spot = (e: PointerEvent): { id: number; x: number; y: number } => {
      const box = el.getBoundingClientRect();
      return { id: e.pointerId, x: e.clientX - box.left, y: e.clientY - box.top };
    };
    const held = new Set<string>();
    const listen: { readonly [K in keyof HTMLElementEventMap]?: (e: HTMLElementEventMap[K]) => void } = {
      pointerdown: (e) => {
        if (e.button > 0) return;
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // A synthetic press has no pointer to hold on to.
        }
        round.press('down', spot(e));
      },
      pointermove: (e) => round.press('move', spot(e)),
      pointerup: (e) => round.press('up', spot(e)),
      pointercancel: (e) => round.press('drop', spot(e)),
      // On a phone a drag in from the edge goes back a page, and a long press picks text. Not from here.
      touchstart: (e) => e.preventDefault(),
      contextmenu: (e) => e.preventDefault(),
      keydown: (e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.repeat ? !held.has(e.code) : !round.key(e.code, true)) return;
        held.add(e.code);
        e.preventDefault();
        e.stopPropagation();
      },
      keyup: (e) => {
        if (held.delete(e.code)) round.key(e.code, false);
      },
    };
    const all = Object.entries(listen) as ReadonlyArray<[string, (e: Event) => void]>;
    for (const [type, to] of all) el.addEventListener(type, to, { passive: false });
    return () => {
      for (const [type, to] of all) el.removeEventListener(type, to);
    };
  }, [live, round]);

  const press = useCallback((): void => {
    buzz('tap');
    void round.play();
  }, [round]);

  const cover = gameCover(game, name);
  const say = rounds.ROUND_WORDS[game].cue;
  const over = phase === 'over';
  const waiting = phase === 'dealing';
  const key = over ? 'Again' : 'Play';
  const scene = (
    <>
      <span className="fd-cover" aria-hidden="true">{cover?.art}</span>
      <div ref={host} className="rd-stage" aria-hidden="true" data-look="live" {...(snap.drawn ? { 'data-drawn': '' } : {})} />
      <div ref={said} className="rd-said" aria-hidden="true" />
      {live ? (
        <>
          <div ref={pad} className="rd-pad" data-hands="" tabIndex={-1} role="application" aria-label={`${name}. ${say}.`} />
          <div className="rd-top" aria-hidden="true" data-look="live">
            <b ref={number}>0</b>
            <span className="rd-left">
              <i ref={left} />
            </span>
          </div>
        </>
      ) : null}
      {over && snap.said ? (
        <p className="rd-score" aria-hidden="true" data-mood={snap.said.mood}>
          {snap.said.number ? <b>{snap.said.number}</b> : null}
          <span>{snap.said.unit}</span>
        </p>
      ) : null}
      {live || snap.blank || (over && !calm) ? null : (
        <button type="button" className="rd-go" onClick={press} disabled={waiting} aria-label={over ? `Play ${name} again` : `Play ${name}. ${say}.`}>
          <span data-wait={waiting ? '' : undefined}>
            <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <path d="M4 2l13 8-13 8z" fill="currentColor" />
            </svg>
            {key}
          </span>
        </button>
      )}
    </>
  );
  const line = snap.problem || (over && snap.said ? snap.said.line : (against?.line ?? `${say}.`));
  const small = snap.problem ? null : over ? (snap.said?.sub ?? null) : against ? against.small : name;
  const info = live ? (
    <div className="rd-now">
      <h2 ref={cue} className="fd-line">{say}</h2>
      <button type="button" className="rd-skip" onClick={next} aria-label="Skip to the next card">
        <Sprite name="down" size={20} />
      </button>
    </div>
  ) : (
    <>
      <AdvanceLine going={advance.going} />
      <h2 className="fd-line" {...(over || snap.problem ? { role: 'status' } : {})}>{line}</h2>
      {small ? <p className="fd-sub">{small}</p> : null}
      {snap.unsent ? (
        <button type="button" className="fd-key" onClick={() => round.again()}>
          Send it again
        </button>
      ) : snap.blank ? (
        <Link className="fd-key" href={words.momentHref(game, null) ?? '/arcade'} data-done>
          Play {name}
        </Link>
      ) : null}
    </>
  );
  return { scene, info, style: cover ? roomOf(cover) : undefined, state: phase, said: over ? snap.said : null, drawn: snap.drawn, needs: snap.unsent || snap.blank || snap.problem !== '' };
}
