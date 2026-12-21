'use client';

// apps/web — the quick match card (docs/FEED.md §7.6): three throws picked in place, locked, and
// judged against another player's stored hand. The art is the two hands, throw against throw; the
// one line under it says how it went. When no hand was there to meet, the card says the hand waits.
import { useState, type ReactElement } from 'react';
import { rps, type feed, type quick } from '@quad/core';
import { api } from './api';
import { Avatar, runs } from './pixels';

/** The three throws, drawn in the icon family's 9x9 grid. */
const THROW: Readonly<Record<rps.Move, readonly string[]>> = {
  rock: ['.........', '..####...', '.######..', '########.', '####.####', '#########', '#########', '.#######.', '..#####..'],
  paper: ['.######..', '.#....##.', '.#.....#.', '.#.###.#.', '.#.....#.', '.#.###.#.', '.#.....#.', '.#.....#.', '.#######.'],
  scissors: ['.#.....#.', '.##...##.', '..##.##..', '...###...', '....#....', '...###...', '.##.#.##.', '#.#...#.#', '.##...##.'],
};
const NAME: Readonly<Record<rps.Move, string>> = { rock: 'Rock', paper: 'Paper', scissors: 'Scissors' };

function Throw({ move }: { readonly move: rps.Move }): ReactElement {
  return (
    <svg className="fd-throw" viewBox="0 0 9 9" shapeRendering="crispEdges" aria-hidden="true" focusable="false">
      <path d={runs(THROW[move], (ch) => ch === '#')} fill="currentColor" />
    </svg>
  );
}

/** "You beat @sam, 2 to 1" / "@sam beat you, 2 to 1" / "Level with @sam, 1 to 1". */
export function matchLine(result: Extract<quick.QuickResponse, { state: 'played' }>): string {
  const { mine, theirs, outcome } = result.score;
  const who = `@${result.opponent.handle}`;
  if (outcome === 'won') return `You beat ${who}, ${mine} to ${theirs}`;
  if (outcome === 'lost') return `${who} beat you, ${theirs} to ${mine}`;
  return `Level with ${who}, ${mine} to ${theirs}`;
}

/** "3 hands left today" / "1 hand left today" / "That's every hand for today". */
export function leftLine(left: number): string {
  if (left <= 0) return "That's every hand for today";
  return `${left.toLocaleString('en-US')} ${left === 1 ? 'hand' : 'hands'} left today`;
}

/** Which side took one throw: the mark each tile wears. */
const took = (mine: rps.Move, theirs: rps.Move): 'mine' | 'theirs' | 'none' => (rps.beats(mine, theirs) ? 'mine' : rps.beats(theirs, mine) ? 'theirs' : 'none');

export function Match({ card, onDone }: { readonly card: feed.MatchMixCard; /** The hand was locked: the card's own thing was done. */ readonly onDone: () => void }): ReactElement {
  const [hand, setHand] = useState<readonly rps.Move[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<quick.QuickResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const lock = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const res = await api<quick.QuickResponse>('POST', '/api/v1/quick', { moves: hand });
    setBusy(false);
    if (res.ok && res.data) {
      setResult(res.data);
      onDone();
    } else setError(res.status === 409 ? leftLine(0) : 'That did not go through. Try again.');
  };

  if (result) {
    const theirs = result.state === 'played' ? result.theirs : null;
    return (
      <>
        <div className="fd-art fd-hands" data-state={result.state}>
          {result.state === 'played' && theirs ? (
            <>
              <Avatar card={result.opponent} size={48} />
              <ol className="fd-row">
                {theirs.map((move, i) => (
                  <li key={i} data-took={took(result.mine[i] as rps.Move, move) === 'theirs'}>
                    <Throw move={move} />
                    <span className="ac-sr">{NAME[move]}</span>
                  </li>
                ))}
              </ol>
            </>
          ) : null}
          <ol className="fd-row fd-mine">
            {result.mine.map((move, i) => (
              <li key={i} data-took={theirs ? took(move, theirs[i] as rps.Move) === 'mine' : false}>
                <Throw move={move} />
                <span className="ac-sr">{NAME[move]}</span>
              </li>
            ))}
          </ol>
        </div>
        <h2 className="fd-line" role="status">
          {result.state === 'played' ? matchLine(result) : 'Locked in. The next player meets it.'}
        </h2>
        <p className="fd-when">{leftLine(result.left)}</p>
      </>
    );
  }

  return (
    <>
      <div className="fd-art fd-hands">
        <ol className="fd-row fd-mine">
          {[0, 1, 2].map((i) => {
            const move = hand[i];
            return (
              <li key={i} data-empty={move === undefined}>
                {move ? (
                  <button type="button" className="fd-undo" disabled={busy} onClick={() => setHand(hand.slice(0, i))} aria-label={`Take back throw ${i + 1}, ${NAME[move]}`}>
                    <Throw move={move} />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ol>
      </div>
      <h2 className="fd-line">{error ?? 'Pick three throws.'}</h2>
      {hand.length < 3 ? (
        <div className="fd-throws">
          {rps.MOVES.map((move) => (
            <button key={move} type="button" className="fd-pick" onClick={() => setHand([...hand, move])} aria-label={NAME[move]}>
              <Throw move={move} />
            </button>
          ))}
        </div>
      ) : (
        <button type="button" className="fd-key" disabled={busy} onClick={() => void lock()}>
          Throw
        </button>
      )}
      <p className="fd-when">{leftLine(card.left)}</p>
    </>
  );
}
