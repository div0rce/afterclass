'use client';

// apps/web — "Call it" (docs/FEED.md §7.12): two answers of one settled prompt stand side by side,
// and the reader says which more of the campus gave. One tap. The two real counts then grow to
// their heights and the card says whether the call was right. Nothing is staked or paid, so the
// counts came with the card and the answer is there the moment it is asked for.
import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import type { feed } from '@quad/core';

const n = (value: number): string => value.toLocaleString('en-US');

/** A miss this near (the gap as a share of both counts) is said as close: it was. */
export const CLOSE = 0.1;

export type CallOutcome = 'right' | 'close' | 'wrong';

/** How a call went. The two counts of a card always differ, so there is always a right side. */
export function callOutcome(card: Pick<feed.CallMixCard, 'sides'>, picked: string): CallOutcome {
  const [a, b] = card.sides;
  const mine = a.id === picked ? a : b;
  const other = a.id === picked ? b : a;
  if (mine.count > other.count) return 'right';
  return (other.count - mine.count) / Math.max(1, other.count + mine.count) <= CLOSE ? 'close' : 'wrong';
}

/** The poster word of a call, before and after. */
export const CALL_WORD: Readonly<Record<CallOutcome | 'open', string>> = { open: 'Call it', right: 'Right', close: 'Close', wrong: 'Miss' };

/** "Right. 74 said Pizza, 61 said Wings." The small line once the call is made: both real counts. */
export function callLine(card: Pick<feed.CallMixCard, 'sides'>, picked: string): string {
  const [a, b] = card.sides;
  const [top, low] = a.count > b.count ? [a, b] : [b, a];
  const lead = { right: 'Right', close: `Off by ${n(top.count - low.count)}`, wrong: 'Not this time' }[callOutcome(card, picked)];
  return `${lead}. ${n(top.count)} said ${top.answer}, ${n(low.count)} said ${low.answer}.`;
}

/** A number that runs up to its value once it is shown. With reduced motion it is just there. */
function CountUp({ to }: { readonly to: number }): ReactElement {
  // Drawn only after a tap, so the browser is there to ask.
  const still = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [shown, setShown] = useState(still ? to : 0);
  useEffect(() => {
    if (still) return;
    const start = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      const t = Math.min(1, (now - start) / 500);
      setShown(Math.round(to * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [to, still]);
  return <>{n(still ? to : shown)}</>;
}

/** The two answers as two blocks on the counter. Each is the key that calls it. */
export function CallScene({ card, picked, onPick }: { readonly card: feed.CallMixCard; readonly picked: string | null; readonly onPick: (id: string) => void }): ReactElement {
  const top = Math.max(card.sides[0].count, card.sides[1].count);
  return (
    <div className="fx-call" data-called={picked !== null}>
      {card.sides.map((side) => {
        const won = side.count === top;
        return (
          <button
            key={side.id}
            type="button"
            className="fx-side"
            data-done
            data-won={picked === null ? undefined : won}
            data-mine={picked === side.id ? true : undefined}
            style={{ '--share': side.count / top } as CSSProperties}
            disabled={picked !== null}
            aria-label={picked === null ? side.answer : `${side.answer}: ${n(side.count)} ${side.count === 1 ? 'player' : 'players'}`}
            onClick={() => onPick(side.id)}
          >
            {picked === null ? null : (
              <span className="fx-count">
                <CountUp to={side.count} />
              </span>
            )}
            <span className="fx-answer">{side.answer}</span>
          </button>
        );
      })}
    </div>
  );
}
