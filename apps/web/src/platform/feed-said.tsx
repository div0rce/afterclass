'use client';

// apps/web — "What the campus said", voted on in the card (docs/FEED.md §7.9). Each answer is a bar
// as long as its share of the campus, with a key beside it: one upvote for each split, and it stands.
// Every number is one the API sent: how many gave the answer, and how many upvoted it since.
import { useState, type CSSProperties, type ReactElement } from 'react';
import type { feed } from '@quad/core';
import { api } from './api';

const n = (value: number): string => value.toLocaleString('en-US');

/** What a screen reader hears on an answer's key. */
export function upLabel(row: feed.SaidRow, mine: string | null): string {
  const votes = `${n(row.votes)} ${row.votes === 1 ? 'upvote' : 'upvotes'}`;
  if (mine === row.id) return `You upvoted ${row.answer}. ${votes}`;
  return mine === null ? `Upvote ${row.answer}. ${votes}` : `${row.answer}: ${votes}`;
}

/** The line under a split once the reader has upvoted: what they backed, in the card's own words. */
export function backedLine(split: readonly feed.SaidRow[], mine: string | null): string | null {
  const row = split.find((r) => r.id === mine);
  return row ? `You backed ${row.answer}` : null;
}

export interface SaidState {
  readonly split: readonly feed.SaidRow[];
  readonly mine: string | null;
  readonly failed: boolean;
}

/** The split of one card as it stands, and the upvote. `onVoted` runs once, when the reader's upvote is stored. */
export function useSaid(card: feed.SaidCard, onVoted?: () => void): SaidState & { readonly vote: (id: string) => Promise<void>; readonly busy: boolean } {
  const [state, setState] = useState<SaidState>({ split: card.split, mine: card.mine, failed: false });
  const [busy, setBusy] = useState(false);
  const vote = async (id: string): Promise<void> => {
    if (busy || state.mine !== null) return;
    setBusy(true);
    const res = await api<feed.SaidVote>('POST', '/api/v1/feed/said', { day: card.day, answer: id });
    setBusy(false);
    if (!res.ok || !res.data) {
      setState((s) => ({ ...s, failed: true }));
      return;
    }
    setState({ split: res.data.split, mine: res.data.mine, failed: false });
    onVoted?.();
  };
  return { ...state, vote, busy };
}

/** The bars. With `canVote` each has its key; without, the upvotes are shown as numbers only when there are any. */
export function SaidSplit({ said, canVote }: { readonly said: ReturnType<typeof useSaid>; readonly canVote: boolean }): ReactElement {
  const top = said.split[0]?.count ?? 1;
  const any = said.split.some((r) => r.votes > 0);
  return (
    <ol className={`fd-split${canVote || any ? ' fd-split--vote' : ''}`}>
      {said.split.map((row) => (
        <li key={row.id} style={{ '--share': row.count / top } as CSSProperties}>
          <span className="fd-bar">{row.answer}</span>
          <span className="fd-count">{n(row.count)}</span>
          {canVote ? (
            <button
              type="button"
              className="fd-up"
              data-done
              aria-pressed={said.mine === row.id}
              aria-label={upLabel(row, said.mine)}
              disabled={said.busy || (said.mine !== null && said.mine !== row.id)}
              onClick={() => void said.vote(row.id)}
            >
              <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                <path d="M6 1 L11 8 H8 V11 H4 V8 H1 Z" fill="currentColor" />
              </svg>
              {n(row.votes)}
            </button>
          ) : any ? (
            <span className="fd-up fd-up--still" aria-label={upLabel(row, 'x')}>
              <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false">
                <path d="M6 1 L11 8 H8 V11 H4 V8 H1 Z" fill="currentColor" />
              </svg>
              {n(row.votes)}
            </span>
          ) : null}
        </li>
      ))}
    </ol>
  );
}
