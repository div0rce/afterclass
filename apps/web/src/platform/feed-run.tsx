'use client';

// apps/web — the run and the reel's own motion (docs/FEED.md §7.10, §7.11). A run is how many
// calls and quick matches in a row the reader has got right on this visit. It is counted on the
// page, pays nothing and is gone when the page is: it is there to carry one card into the next.
// The reel moves on by itself a moment after a card is played, unless the reader has turned that off.
import './feed-fx.css';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode, type RefObject } from 'react';
import { feel, isCalm, pref, setPref, useCalm, usePref } from './feed-juice';
import { Sprite } from './pixels';

/** The marks a run is counted toward. Past the last, every tenth. */
export const MARKS: readonly number[] = [3, 5, 10, 15, 20, 30];

/** The next mark above a run. */
export function nextMark(run: number): number {
  return MARKS.find((m) => m > run) ?? (Math.floor(run / 10) + 1) * 10;
}

/** The mark below the next one: where the pips start counting from. */
export function lastMark(run: number): number {
  const next = nextMark(run);
  const at = MARKS.indexOf(next);
  if (at > 0) return MARKS[at - 1] as number;
  return at === 0 ? 0 : next - 10;
}

/** True when this run has just reached a mark. */
export const isMark = (run: number): boolean => run > 0 && (MARKS.includes(run) || (run > 30 && run % 10 === 0));

/** How long after a card is played the reel moves on. Long enough to read a result. */
export const AUTO_MS = 1800;

interface Reel {
  readonly run: number;
  /** A call or a match ended: right carries the run on, wrong ends it, a draw leaves it. */
  readonly score: (how: 'right' | 'wrong' | 'level') => void;
  /** Turns the reel one card on. */
  readonly next: () => void;
  /** True while this card is the one the reel rests on. */
  readonly resting: (card: HTMLElement) => boolean;
}

const none: Reel = { run: 0, score: () => undefined, next: () => undefined, resting: () => false };
const ReelContext = createContext<Reel>(none);
export const useReelRun = (): Reel => useContext(ReelContext);

export function ReelRun({ reel, turn, children }: { readonly reel: RefObject<HTMLElement | null>; readonly turn: (by: 1 | -1) => void; readonly children: ReactNode }): ReactElement {
  const [run, setRun] = useState(0);
  const count = useRef(0);
  const score = useCallback((how: 'right' | 'wrong' | 'level'): void => {
    if (how === 'level') {
      feel('tap');
      return;
    }
    // On the calm reel a result is still felt, but no run is counted, so no mark is ever reached.
    if (isCalm()) {
      feel(how);
      return;
    }
    count.current = how === 'right' ? count.current + 1 : 0;
    setRun(count.current);
    feel(how === 'wrong' ? 'wrong' : isMark(count.current) ? 'mark' : 'right');
  }, []);
  const next = useCallback(() => turn(1), [turn]);
  const resting = useCallback((card: HTMLElement): boolean => {
    const el = reel.current;
    return el !== null && Math.abs(card.offsetTop - el.scrollTop) < 8;
  }, [reel]);
  const value = useMemo(() => ({ run, score, next, resting }), [run, score, next, resting]);
  return <ReelContext.Provider value={value}>{children}</ReelContext.Provider>;
}

/** The run, pinned over the reel: the number and a pip for each step to the next mark. Nothing at zero. */
export function RunBadge(): ReactElement | null {
  const { run } = useReelRun();
  const calm = useCalm();
  if (run === 0 || calm) return null;
  const from = lastMark(run);
  const to = nextMark(run);
  return (
    <p className="fx-run" key={run} data-mark={isMark(run)} role="status" aria-label={`Run of ${run}. Next mark at ${to}.`}>
      <span className="fx-run-n">{run.toLocaleString('en-US')}</span>
      <span className="fx-run-w" aria-hidden="true">
        in a row
        <span className="fx-pips">
          {Array.from({ length: to - from }, (_, i) => (
            <i key={i} data-on={from + i < run} />
          ))}
        </span>
      </span>
    </p>
  );
}

/**
 * Moves the reel on a moment after `card` is played. `go()` starts the wait and returns nothing; the
 * line it draws is `line`. A touch on the card, a turn of the reel or the switch being off ends it.
 */
export function useAdvance(card: RefObject<HTMLElement | null>): { readonly go: () => void; readonly going: boolean } {
  const { next, resting } = useReelRun();
  const auto = usePref('auto');
  const [going, setGoing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const go = (): void => {
    const el = card.current;
    if (!el || !auto || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    clearTimeout(timer.current);
    setGoing(true);
    timer.current = setTimeout(() => {
      setGoing(false);
      // The switch may have been turned off, or the reel turned by hand, while the line ran.
      if (pref('auto') && card.current && resting(card.current)) next();
    }, AUTO_MS);
  };
  useEffect(() => {
    const el = card.current;
    if (!going || !el) return;
    // The touch that played the card is over by now; any touch after it means "wait".
    const wait = (): void => {
      clearTimeout(timer.current);
      setGoing(false);
    };
    const arm = setTimeout(() => el.addEventListener('pointerdown', wait), 120);
    // A reader who turns the reel themselves has taken over, even if they come straight back.
    const reel = el.closest('.fd');
    const left = (): void => {
      if (!resting(el)) wait();
    };
    reel?.addEventListener('scroll', left, { passive: true });
    return () => {
      clearTimeout(arm);
      el.removeEventListener('pointerdown', wait);
      reel?.removeEventListener('scroll', left);
    };
  }, [going, card, resting]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { go, going: going && auto };
}

/** The line that fills while the reel waits to move on. */
export function AdvanceLine({ going }: { readonly going: boolean }): ReactElement | null {
  return going ? <span className="fx-going" aria-hidden="true" /> : null;
}

/** The reader's two switches for the reel, behind one key on a card's rail. */
export function ReelSwitches(): ReactElement {
  const [open, setOpen] = useState(false);
  const sound = usePref('sound');
  const auto = usePref('auto');
  return (
    <>
      <button type="button" className="fd-tool" aria-expanded={open} aria-label="Sound and auto-advance" title="Sound and auto-advance" onClick={() => setOpen((on) => !on)}>
        <Sprite name={open ? 'cross' : 'gear'} size={20} />
      </button>
      {open ? (
        <div className="fx-switches">
          <button type="button" className="fd-hide" role="switch" aria-checked={sound} onClick={() => setPref('sound', !sound)}>
            <span className="fd-knob" aria-hidden="true" />
            Sound
          </button>
          <button type="button" className="fd-hide" role="switch" aria-checked={auto} onClick={() => setPref('auto', !auto)}>
            <span className="fd-knob" aria-hidden="true" />
            Next card by itself
          </button>
        </div>
      ) : null}
    </>
  );
}
