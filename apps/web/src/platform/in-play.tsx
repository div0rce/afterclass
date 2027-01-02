'use client';

// apps/web — what a game's page says and shows so that a round cannot be left by accident
// (docs/FRONTEND.md §9h). `useInPlay(on)` is the whole of it for the shell: while it is true the site's
// bars are away, the iPhone app's bar, back key and swipes are off, and the browser's back asks instead of
// leaving (in-play-guard.ts). `QuitKey` is the one way out that is always there: a key, then a question
// that says what leaving costs.
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { guard } from './in-play-guard';

/**
 * Say whether a round is in play: true from the moment leaving would cost the player something until the
 * result is on the screen. It lets go by itself when the page is left or the part that said it is gone.
 * `back` is what the browser's back does at a moment with no quit key on the screen: a queue's Cancel, a
 * room's own menu.
 */
export function useInPlay(on: boolean, back?: () => void): void {
  const out = useRef(back);
  useEffect(() => {
    out.current = back;
  });
  // A page reloaded in the middle of a round comes back standing on the guard's own history entry.
  useEffect(() => guard.tidy(), []);
  useEffect(() => (on ? guard.hold(() => out.current?.()) : undefined), [on]);
}

/**
 * For a game whose quit is leaving the page while the round stays on without the player (today's game
 * waits where it was): lets the page go and then runs `go`, which takes the player away. A game whose quit
 * ends the round (a forfeit, a run dropped) has no use for it: the round ending lets the page go.
 */
export function quitTo(go: () => void): void {
  guard.away(go);
}

export interface QuitKeyProps {
  /** What leaving does, in at most eight words, and true: "This match counts as a loss." */
  readonly cost: string;
  /** The game's own leave: a forfeit, a run dropped. It runs inside the press. */
  readonly onQuit: () => void;
  /** What the key is called. The question and its yes use the same word. */
  readonly label?: string;
  /** What the key shows where it is not its word: a game's own mark. The word is then its name for a screen reader. */
  readonly children?: ReactNode;
  /** The game's own class for the key, so it keeps the game's look. */
  readonly className?: string;
  /** Told when the question opens and closes: a solo run holds its clock on it, a live match does not. */
  readonly onAsk?: (open: boolean) => void;
  readonly disabled?: boolean;
  /**
   * A key on a menu of the game's own (a room's Leave and End game): it asks like any other, but the key
   * that opens the menu is the way out on the screen (`data-quit` there), and the browser's back opens
   * that menu, not this question.
   */
  readonly aside?: boolean;
}

/**
 * The way out of a round. The first press asks, with what leaving costs; "Keep playing" is where the
 * focus lands and what Escape and the browser's back do. A game in play shows exactly one.
 */
export function QuitKey({ cost, onQuit, label = 'Quit', children, className, onAsk, disabled = false, aside = false }: QuitKeyProps): ReactElement {
  const [asking, setAsking] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const said = useRef(false);
  const told = useRef(onAsk);
  const line = useId();
  useEffect(() => {
    told.current = onAsk;
  });
  // The browser's back, held by the guard, asks this question.
  useEffect(() => {
    if (aside) return undefined;
    guard.quitBy(() => setAsking(true));
    return () => guard.quitBy(null);
  }, [aside]);
  useEffect(() => {
    const box = dialog.current;
    if (asking && box && !box.open) box.showModal();
    if (asking !== said.current) {
      said.current = asking;
      told.current?.(asking);
    }
    if (!asking || !box) return undefined;
    // The game under the question hears no key pressed here: Enter and Space are for the two keys of the
    // question, not for a move. A key let go is still heard, so one that was held down when the question
    // came up is not held for the rest of the round.
    const mine = (event: Event): void => event.stopPropagation();
    box.addEventListener('keydown', mine);
    return () => box.removeEventListener('keydown', mine);
  }, [asking]);
  // Gone with the question still up (the round ended under it): the game is told it closed.
  useEffect(
    () => () => {
      if (said.current) told.current?.(false);
    },
    [],
  );
  return (
    <>
      <button type="button" className={className} {...(aside ? {} : { 'data-quit': '' })} aria-haspopup="dialog" {...(children === undefined ? {} : { 'aria-label': label })} disabled={disabled} onClick={() => setAsking(true)}>
        {children ?? label}
      </button>
      {/* Hung on the shell and not inside the game: the question looks the same over every game, whatever the game's own type and ink. */}
      {asking ? createPortal(
        <dialog ref={dialog} className="ac-dialog" aria-describedby={line} data-quit-ask="" onClose={() => setAsking(false)}>
          <div>
            <h2>{label}?</h2>
            <p id={line} className="ac-dim">
              {cost}
            </p>
            <div className="ac-actions">
              <button type="button" className="ac-btn ac-btn--quiet" data-quit-no="" autoFocus onClick={() => dialog.current?.close()}>
                Keep playing
              </button>
              <button
                type="button"
                className="ac-btn ac-btn--bad"
                data-quit-yes=""
                onClick={() => {
                  dialog.current?.close();
                  onQuit();
                }}
              >
                {label}
              </button>
            </div>
          </div>
        </dialog>,
        document.querySelector('.ac-root') ?? document.body,
      ) : null}
    </>
  );
}
