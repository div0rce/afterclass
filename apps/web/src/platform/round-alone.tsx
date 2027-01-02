'use client';

// apps/web — a round with no card round it (docs/IOS.md §1n): the iPhone app's feed draws the card, and holds
// this page where the picture goes. One page is kept for the whole reel. The app says which round it is to show,
// and the page says when one begins and what came of it.
import { useEffect, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { titleOf } from '@quad/config';
import { rounds } from '@quad/core';
import { pref, setPref } from './feed-juice';
import { useRound } from './feed-round';
import { inShell, ROUND_SHOW, roundSays } from './native';
import { usePlayer } from './player';

export interface Shown {
  readonly game: rounds.RoundGame;
  readonly moment: string | null;
}
/** Whether the reel makes a sound is the app's own switch, and this page does as it says. */
const heard = (detail: unknown): void => {
  const sound = (detail as { sound?: unknown } | null)?.sound;
  if (typeof sound === 'boolean' && sound !== pref('sound')) setPref('sound', sound);
};

/** What the app asked for, read out of its event. Null: nothing is to be shown. */
export function readShow(detail: unknown): (Shown & { readonly id: string }) | null {
  const raw = (detail ?? {}) as Record<string, unknown>;
  return rounds.isRoundGame(raw['game']) ? { game: raw['game'], moment: typeof raw['moment'] === 'string' ? raw['moment'] : null, id: String(raw['id'] ?? '') } : null;
}

function One({ game, moment, id }: Shown & { readonly id: string }): ReactElement {
  const card = useRef<HTMLElement>(null);
  const [now, setNow] = useState(false);
  const name = titleOf(game, inShell());
  const round = useRound({ game, name, id: `${id}:${game}`, card, against: moment ? { moment, line: '', small: null } : undefined, onPlayed: () => setNow(true) });
  const { state, said, drawn, needs } = round;
  useEffect(() => {
    roundSays({ id, phase: state, drawn, ...(said ? { line: said.line, sub: said.sub, mood: said.mood } : {}), ...(now && state === 'over' ? { settled: true } : {}) });
  }, [id, state, drawn, said, now]);
  return (
    <main ref={card} className="fd-card rd-alone" data-kind="round" data-game={game} data-state={state} style={{ '--room': '#2a3070', '--room-ink': '#f7f4ea' } as CSSProperties}>
      <h1 className="ac-sr">{name}</h1>
      <div className="fd-scene">{round.scene}</div>
      {state === 'live' || needs ? <div className="rd-strip">{round.info}</div> : null}
    </main>
  );
}

export function RoundAlone({ first }: { readonly first: Shown }): ReactElement | null {
  const { player } = usePlayer();
  const [shown, setShown] = useState<(Shown & { readonly id: string }) | null>({ ...first, id: '' });
  useEffect(() => {
    const show = (e: Event): void => {
      const { detail } = e as CustomEvent;
      heard(detail);
      setShown(readShow(detail));
    };
    window.addEventListener(ROUND_SHOW, show);
    return () => window.removeEventListener(ROUND_SHOW, show);
  }, []);
  // Who plays decides whether a round counts, so it waits to be known.
  return shown && player !== undefined ? <One key={`${shown.id}:${shown.game}:${shown.moment ?? ''}`} {...shown} /> : null;
}
