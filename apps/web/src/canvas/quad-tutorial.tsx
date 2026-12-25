'use client';

// apps/web — Quad's practice round. A small board that lives only in this component: nothing here is
// sent to the canvas, and nothing here is believed by it. It runs the SAME pure rules the server runs
// (`gameplay.decidePlacement` from @quad/core) and draws the same battery, slots and banner as the
// real screen, with a short practice cooldown so a charge is back while the player is still looking.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { gameplay } from '@quad/core';
import { getGame, getPaletteByKey } from '@quad/config';
import { SurfaceView } from '@/platform/surface-view';
import { Tutorial, type TutorialPlay, type TutorialStep } from '@/tutorial/tutorial';
import { formatCountdown } from './cooldown';
import { armedRect, banner, turn, type Game } from './game';
import { Battery, EventBanner, PowerupSlots } from './game-hud';
import { play, unlock } from './sound';

/** Quad's registry entry holds the version; the API reads the same one. */
export const QUAD_TUTORIAL_VERSION = getGame('quad')?.tutorialVersion ?? 1;

const SIZE = 10;
const COOLDOWN_MS = 15_000;
// The real rules with only what the practice round teaches: one power-up kind, one event.
const RULES: gameplay.Rules = {
  ...gameplay.DEFAULT_RULES,
  powerups: {
    ...gameplay.DEFAULT_RULES.powerups,
    secondWind: { ...gameplay.DEFAULT_RULES.powerups.secondWind, enabled: false },
    shield: { ...gameplay.DEFAULT_RULES.powerups.shield, enabled: false },
  },
};

export const QUAD_TUTORIAL_STEPS: readonly TutorialStep[] = [
  { id: 'place', title: 'Place a pixel', body: 'Pick a color, tap a square, then press Place pixel.', done: 'That is the whole game: one pixel, placed on purpose.' },
  {
    id: 'battery',
    title: 'Your battery',
    body: 'Every pixel spends a charge. Place another and watch a pip empty.',
    done: 'Charges come back one at a time, even while you are away. A full battery is a few pixels in a row.',
  },
  {
    id: 'powerup',
    title: 'Use a power-up',
    body: 'You were handed a Burst. Tap it to arm it, pick a square, then press the button.',
    done: 'A Burst paints a whole block for one charge. You earn power-ups by placing; nobody can buy one.',
  },
  {
    id: 'event',
    title: 'Catch an event',
    body: 'A Frenzy is starting: watch the banner. While it runs, place a pixel. It is free.',
    done: 'Events are for everyone at once and always show on this banner. Free pixels leave your battery alone.',
  },
];

interface Practice {
  readonly cells: ReadonlyArray<string | null>;
  readonly state: gameplay.PlayerState | null;
  readonly events: readonly gameplay.GameEvent[];
}

const START: Practice = { cells: Array.from({ length: SIZE * SIZE }, () => null), state: null, events: [] };

function facts(p: Practice, now: number): gameplay.PlayFacts {
  return { now, state: p.state, rally: null, cooldownMs: COOLDOWN_MS, canvas: { width: SIZE, height: SIZE }, events: p.events, shields: [] };
}

/** Set the practice board up for a step: the Burst to try, the Frenzy to catch. Pure. */
export function prepare(p: Practice, id: string, now: number): Practice {
  const me = gameplay.playerView(RULES, facts(p, now));
  const state: gameplay.PlayerState = p.state ?? { refills: [], spentAt: null, placements: 0, powerups: [], freeAt: null, supplyEventId: null };
  // The Burst needs a charge: if the first step spent them all, the one furthest off comes back.
  if (id === 'powerup') return { ...p, state: { ...state, refills: me.charges > 0 ? state.refills : state.refills.slice(0, -1), powerups: ['burst'] } };
  if (id === 'event') {
    const startsAt = now + 6000;
    return { ...p, events: [{ id: 'practice', kind: 'frenzy', source: 'admin', announcedAt: now, startsAt, endsAt: startsAt + 120_000, freeEverySec: 10 }] };
  }
  return p;
}

/** One press of the practice button: the rules decide, exactly as the server would. Pure. */
export function practicePlace(p: Practice, at: gameplay.Cell, hex: string, burst: boolean, now: number, rolls: readonly [number, number]): { readonly next: Practice; readonly result: ReturnType<typeof gameplay.decidePlacement> } {
  const result = gameplay.decidePlacement(RULES, facts(p, now), { at, burst, rolls });
  if (!result.ok) return { next: p, result };
  const cells = [...p.cells];
  for (const cell of result.cells) cells[cell.y * SIZE + cell.x] = hex;
  return { next: { ...p, cells, state: result.state }, result };
}

function Board({ play: tutorial, paletteKey }: { readonly play: TutorialPlay; readonly paletteKey: string }): React.ReactElement {
  const colors = useMemo(() => (getPaletteByKey(paletteKey) ?? getPaletteByKey('default'))?.colors.slice(0, 8) ?? [], [paletteKey]);
  const [practice, setPractice] = useState<Practice>(START);
  const [now, setNow] = useState(0);
  const [cell, setCell] = useState<gameplay.Cell | null>(null);
  const [hex, setHex] = useState<string | null>(null);
  const [armed, setArmed] = useState<number | null>(null);
  const [said, setSaid] = useState('');

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  // The frame names the step; the board is set up for it once, when it arrives.
  const stepId = tutorial.step.id;
  const [prepared, setPrepared] = useState('place');
  if (prepared !== stepId && now > 0) {
    setPrepared(stepId);
    setPractice((p) => prepare(p, stepId, now));
    setArmed(null);
    setSaid('');
  }

  const game: Game = useMemo(
    () => ({ now, canvasId: 'practice', rules: RULES, cooldownMs: COOLDOWN_MS, events: practice.events, shields: [], me: gameplay.playerView(RULES, facts(practice, now)) }),
    [now, practice],
  );
  const me = game.me;
  const armedKind = armed !== null ? (me?.powerups[armed] ?? null) : null;
  const burst = armedKind === 'burst';
  const can = turn(game, cell, now, burst);
  const preview = armedRect(game, armedKind, cell, SIZE, SIZE);

  const press = useCallback(() => {
    if (!cell || !hex) return;
    unlock();
    const at = Date.now();
    const { next, result } = practicePlace(practice, cell, hex, burst, at, [Math.random(), Math.random()]);
    setNow(at);
    if (!result.ok) {
      setSaid(result.reason === 'cooldown' ? `Out of charges. The next one is ${formatCountdown(result.retryAfterMs)} away.` : 'Not there. Try another square.');
      return;
    }
    setPractice(next);
    setCell(null);
    setArmed(null);
    setSaid(result.burst ? `Burst: ${result.cells.length} squares at once.` : result.free ? 'Free pixel: your battery did not move.' : '');
    play(result.earned.length > 0 ? 'earn' : 'place');
    const id = tutorial.step.id;
    if (id === 'place' || id === 'battery' || (id === 'powerup' && result.burst) || (id === 'event' && result.free)) tutorial.complete(id);
  }, [burst, cell, hex, practice, tutorial]);

  const shown = now > 0 ? banner(practice.events, now) : null;
  // The Frenzy step empties the battery on purpose: what unlocks the button is the event, not a charge.
  const waitingForEvent = stepId === 'event' && shown !== null && !shown.running;
  const label = !hex
    ? 'Pick a color'
    : !cell
      ? 'Pick a square'
      : !can.can
        ? waitingForEvent
          ? `Free in ${shown.countdown}`
          : `Next charge in ${formatCountdown(Math.max(1000, can.waitMs))}`
        : burst
          ? 'Burst here'
          : can.free
            ? 'Place free pixel'
            : 'Place pixel';

  return (
    <div className="quad-practice">
      <EventBanner banner={shown} />
      <div className="quad-practice__board" role="group" aria-label="Practice board. Nothing here touches the real canvas." style={{ '--size': SIZE } as React.CSSProperties}>
        {practice.cells.map((fill, i) => {
          const at = { x: i % SIZE, y: Math.floor(i / SIZE) };
          const picked = cell?.x === at.x && cell.y === at.y;
          return (
            <button
              key={i}
              type="button"
              className="quad-practice__cell"
              aria-label={`Square ${at.x + 1}, ${at.y + 1}`}
              aria-pressed={picked}
              data-preview={preview && gameplay.inRect(preview, at.x, at.y) ? '' : undefined}
              style={{ background: (picked && hex) || fill || undefined }}
              onClick={() => setCell(at)}
            />
          );
        })}
      </div>
      <p className="quad-practice__said" role="status">
        {said}
      </p>
      <div role="group" aria-label="Choose a color" className="quad-color-grid">
        {colors.map((c) => (
          <button key={c.index} type="button" aria-label={c.name} aria-pressed={hex === c.hex} className={hex === c.hex ? 'quad-swatch quad-swatch--selected' : 'quad-swatch'} style={{ background: c.hex }} onClick={() => setHex(c.hex)} />
        ))}
      </div>
      <div className="quad-act">
        {/* Once the step is done its Next takes this place: one action at a time, and it fits a short phone. */}
        {tutorial.did ? null : (
          <button type="button" className="quad-place" data-state={hex && cell && can.can ? 'ready' : 'pick-pixel'} disabled={!hex || !cell || !can.can} onClick={press}>
            <span className="quad-place__label">{label}</span>
            {me && now > 0 && <Battery me={me} now={now} />}
          </button>
        )}
        <PowerupSlots held={me?.powerups ?? []} armed={armed} disabled={false} onArm={setArmed} />
      </div>
    </div>
  );
}

export function QuadTutorial({ paletteKey, report, onClose }: { readonly paletteKey: string; readonly report: boolean; readonly onClose: () => void }): React.ReactElement {
  // Mounted only while open, so each count is one opening (screen.tutorial, ADR-0024).
  return (
    <>
      <SurfaceView id="screen.tutorial" />
      <Tutorial gameId="quad" version={QUAD_TUTORIAL_VERSION} title="Practice round" steps={QUAD_TUTORIAL_STEPS} report={report} onClose={onClose}>
        {(tutorial) => <Board play={tutorial} paletteKey={paletteKey} />}
      </Tutorial>
    </>
  );
}
