'use client';

// apps/web — "Call it" (docs/FEED.md §7.12): two answers of one settled prompt stand side by side,
// and the reader says which more of the campus gave. One tap. The two real counts then grow to
// their heights and the card says whether the call was right. Nothing is staked or paid, so the
// counts came with the card and the answer is there the moment it is asked for.
import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import { feed as words, type feed } from '@quad/core';

// The words are the server's too (packages/core/src/feed/words.ts): the iPhone app is sent the same ones.
export const { CLOSE, callOutcome, CALL_WORD, callLine } = words;


const n = (value: number): string => value.toLocaleString('en-US');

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
