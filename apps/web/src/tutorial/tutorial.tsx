'use client';

// apps/web — the tutorial frame every game shares. A tutorial is a short list of steps, each finished
// by DOING the thing on a practice surface the game draws (never by reading); the frame keeps the
// place, lets the player leave at any point, and reports the finish to the platform
// (`POST /api/v1/tutorials/:gameId/complete`, paid once per game and version by the server).
import { useCallback, useEffect, useRef, useState } from 'react';
import type { platform } from '@quad/core';
import { api } from '@/platform/api';

export interface TutorialStep {
  readonly id: string;
  readonly title: string;
  /** What to do, in one or two lines. */
  readonly body: string;
  /** Said once the player has done it. */
  readonly done: string;
}

/** What the game's practice surface is told, and how it reports a step done. */
export interface TutorialPlay {
  readonly step: TutorialStep;
  readonly did: boolean;
  /** The player did `id`. Ignored unless it is the step on screen. */
  readonly complete: (id: string) => void;
}

const seenKey = (gameId: string, version: number): string => `afterclass:tutorial:${gameId}:${version}`;

/** A player who closed this version is not asked again on this device; the menu still replays it. */
export function tutorialSeen(gameId: string, version: number): boolean {
  try {
    return window.localStorage.getItem(seenKey(gameId, version)) !== null;
  } catch {
    return false;
  }
}

function markSeen(gameId: string, version: number): void {
  try {
    window.localStorage.setItem(seenKey(gameId, version), '1');
  } catch {
    // No storage: it is offered again next visit, which is the safe side.
  }
}

/** Offer it unprompted only to a signed-in player who has neither finished nor dismissed this version. */
export const shouldOffer = (status: platform.TutorialResponse | null, seen: boolean): boolean => status !== null && !status.completed && !seen;

/** Where a tutorial stands after the player presses the way on. Pure, so the rule is testable. */
export function advance(steps: readonly TutorialStep[], index: number, did: boolean): { readonly index: number; readonly finished: boolean } {
  if (!did) return { index, finished: false };
  return index + 1 >= steps.length ? { index, finished: true } : { index: index + 1, finished: false };
}

export function Tutorial({
  gameId,
  version,
  title,
  steps,
  report,
  onClose,
  children,
}: {
  readonly gameId: string;
  readonly version: number;
  readonly title: string;
  readonly steps: readonly TutorialStep[];
  /** Tell the platform at the end (a signed-in player). A visitor can still take the tutorial. */
  readonly report: boolean;
  readonly onClose: () => void;
  readonly children: (play: TutorialPlay) => React.ReactNode;
}): React.ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [index, setIndex] = useState(0);
  const [did, setDid] = useState(false);
  // null while playing; then what the finish said.
  const [ending, setEnding] = useState<{ readonly granted: number; readonly error: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const step = steps[index];

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);
  // A new step starts where the eye does.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [index, ending]);

  const close = useCallback(() => {
    markSeen(gameId, version);
    onClose();
  }, [gameId, onClose, version]);

  const complete = useCallback((id: string) => setDid((was) => was || id === steps[index]?.id), [index, steps]);

  const next = useCallback(async () => {
    const to = advance(steps, index, did);
    if (!to.finished) {
      if (to.index !== index) {
        setIndex(to.index);
        setDid(false);
      }
      return;
    }
    if (!report) {
      setEnding({ granted: 0, error: '' });
      return;
    }
    setBusy(true);
    const res = await api<platform.CompleteTutorialResponse>('POST', `/api/v1/tutorials/${encodeURIComponent(gameId)}/complete`, { version });
    setBusy(false);
    setEnding({ granted: res.data?.granted ?? 0, error: res.ok ? '' : res.message });
  }, [did, gameId, index, report, steps, version]);

  return (
    <dialog ref={dialog} className="quad-tutorial" aria-labelledby="quad-tutorial-title" onClose={close}>
      <header className="quad-tutorial__head">
        <span className="quad-eyebrow">{title}</span>
        <button type="button" className="quad-tutorial__skip" onClick={close}>
          {ending ? 'Close' : 'Skip'}
        </button>
      </header>
      {ending || !step ? (
        <div className="quad-tutorial__end">
          <h2 id="quad-tutorial-title" ref={heading} tabIndex={-1}>
            {ending?.error ? 'Practice done' : "You're ready"}
          </h2>
          <p role="status">
            {ending?.error ||
              (ending && ending.granted > 0 ? `+${ending.granted} tickets for finishing. The real canvas is waiting.` : 'The real canvas is waiting. You can replay this from the menu.')}
          </p>
          <button type="button" className="quad-place" data-state="ready" onClick={close}>
            Play
          </button>
        </div>
      ) : (
        <>
          <ol className="quad-tutorial__dots" aria-label={`Step ${index + 1} of ${steps.length}`}>
            {steps.map((s, i) => (
              <li key={s.id} data-state={i < index ? 'done' : i === index ? 'now' : undefined} />
            ))}
          </ol>
          <h2 id="quad-tutorial-title" ref={heading} tabIndex={-1}>
            {step.title}
          </h2>
          <p className="quad-tutorial__body" role="status" data-did={did ? '' : undefined}>
            {did ? step.done : step.body}
          </p>
          <div className="quad-tutorial__play">{children({ step, did, complete })}</div>
          {/* Next appears once the step is done; until then the game's own action is the way forward. */}
          {did ? (
            <button type="button" className="quad-tutorial__next quad-btn quad-btn--primary" disabled={busy} onClick={() => void next()}>
              {index + 1 >= steps.length ? 'Finish' : 'Next'}
            </button>
          ) : null}
        </>
      )}
    </dialog>
  );
}
