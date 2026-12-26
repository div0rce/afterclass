'use client';

// apps/web — the quick match card (docs/FEED.md §7.6): three throws picked in place, locked, and
// judged against another player's stored hand. Before the throw the scene is somebody across the
// counter; after it, it is them, by avatar, and the two hands throw against throw. When no hand was
// there to meet, the card says the hand waits.
import { useState, type ReactElement } from 'react';
import { rps, type feed, type platform, type quick } from '@quad/core';
import { api } from './api';
import { MatchScene, Throw } from './feed-art';

const NAME: Readonly<Record<rps.Move, string>> = { rock: 'Rock', paper: 'Paper', scissors: 'Scissors' };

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

export interface MatchView {
  readonly scene: ReactElement;
  readonly info: ReactElement;
  /** The other player, once there is one, for the card's rail. */
  readonly opponent: platform.PlayerCard | null;
}

/** The two halves of a quick match card: what stands in the scene, and what is under it. */
export function useMatch(card: Pick<feed.MatchMixCard, 'left'>, onDone: (result: quick.QuickResponse) => void): MatchView {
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
      onDone(res.data);
    } else setError(res.status === 409 ? leftLine(0) : 'That did not go through. Try again.');
  };

  if (result) {
    const played = result.state === 'played' ? result : null;
    return {
      opponent: played?.opponent ?? null,
      scene: (
        <>
          <MatchScene opponent={played?.opponent ?? null} mood={played ? (played.score.outcome === 'lost' ? 'glad' : played.score.outcome === 'won' ? 'out' : 'plain') : 'plain'} />
          {played ? (
            <ol className="fd-hand fd-theirs">
              {played.theirs.map((move, i) => (
                <li key={i} data-took={took(played.mine[i] as rps.Move, move) === 'theirs'}>
                  <Throw move={move} />
                </li>
              ))}
            </ol>
          ) : null}
        </>
      ),
      info: (
        <>
          <ol className="fd-hand fd-mine">
            {result.mine.map((move, i) => (
              <li key={i} data-took={played ? took(move, played.theirs[i] as rps.Move) === 'mine' : false}>
                <Throw move={move} />
                <span className="ac-sr">{NAME[move]}</span>
              </li>
            ))}
          </ol>
          {played ? <p className="ac-sr">{`@${played.opponent.handle} threw ${played.theirs.map((move) => NAME[move]).join(', ')}`}</p> : null}
          <h2 className="fd-line" role="status">
            {played ? matchLine(played) : 'Locked in. The next player meets it.'}
          </h2>
          <p className="fd-sub">{leftLine(result.left)}</p>
        </>
      ),
    };
  }

  return {
    opponent: null,
    scene: <MatchScene opponent={null} />,
    info: (
      <>
        <ol className="fd-hand fd-mine">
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
        <h2 className="fd-line">{error ?? 'Rock, paper, scissors. Best of three.'}</h2>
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
        <p className="fd-sub">{leftLine(card.left)}</p>
      </>
    ),
  };
}
