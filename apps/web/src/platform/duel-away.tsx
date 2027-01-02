'use client';

// apps/web — what a head-to-head game's page says when its player was not there (docs/DUELS.md §5): the
// seconds the seat is still held while the connection is being got back, and, for a player back too late,
// what became of the match. The words are the same in every such game; only the line for how a match was
// won is the game's own. The page styles the count: this file brings no sheet.
import { useEffect, useState, type ReactElement } from 'react';
import { duel } from '@quad/core';
import type { Duel } from './duel-client';

/** How a game says a match was won and lost, by the outcome's reason. */
export type ReasonLines = Readonly<Record<string, readonly [win: string, loss: string]>>;

/**
 * What became of a match that ended with nobody at the page for it: a call, the home bar or a lost signal,
 * and the ten seconds ran out or the match did. Said once, on the lobby, in the result's own words.
 */
export function missedLine(gone: NonNullable<Duel<unknown, duel.Timed, unknown>['gone']>, reasons: ReasonLines): string {
  const { winner, reason } = gone.outcome;
  if (winner === null) return 'That match ended level while you were away.';
  const won = winner === gone.seat;
  if (reason === 'forfeit' && won) return 'They walked off while you were away. You win.';
  // Their own ten seconds ran out, which is not the same as a match given up by the key and then left.
  if (reason === 'forfeit') return gone.away ? `You were away more than ${duel.AWAY_MS / 1000} seconds. That match is a loss.` : 'You gave that match up. It is a loss.';
  return `You ${won ? 'won' : 'lost'} that match while you were away. ${reasons[reason]?.[won ? 0 : 1] ?? ''}`.trim();
}

/** How often the count is read again: quick enough that a second never seems to be skipped. */
export const AWAY_TICK_MS = 250;

/**
 * What the page's own status line says while the connection is being got back. The line with the count is not
 * that status line: a number that changes every second would be read out every second.
 */
export const AWAY_SAID = 'Connection lost. Getting it back.';

/**
 * The connection is being got back in a match. `left` is the match's own `awayLeft`: how long the seat is
 * still held, which this counts down in whole seconds, rounded up so the last second shows as 1 and not 0.
 * The number moves by itself, so it is the one part the look check paints over, and a screen reader is told
 * of the lost connection once, by the page (`AWAY_SAID`), and not of each second.
 */
export function Away({ left, className }: { readonly left: () => number | null; readonly className: string }): ReactElement {
  const [, again] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => again((n) => n + 1), AWAY_TICK_MS);
    return () => window.clearInterval(id);
  }, []);
  const ms = left();
  const seconds = ms === null ? null : Math.ceil(ms / 1000);
  return (
    <p className={className} data-away={seconds ?? undefined}>
      Getting the connection back…
      {seconds === null ? null : (
        <b data-look="live" aria-hidden="true">
          {seconds}
        </b>
      )}
    </p>
  );
}
