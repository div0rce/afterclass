'use client';

// apps/web — the door of Drunk Deadline (docs/DEADLINE.md §5, ADR-0050). The game is only for players who
// have said they are 18 or over, and the server decides that on every request. So this page carries
// nothing of it: not its name, not a picture, not a word. A player who may come in is sent the game as a
// piece of its own (`deadline-game`); everyone else is told who the door is for, and where else to go.
import './deadline.css';
import { useState, type ReactElement, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { runs } from '@quad/core';
import { api, useApi } from './api';
import { usePlayer } from './player';
import { Notice, SignInLink, roomStyle } from './ui';

const Game = dynamic(() => import('./deadline-game').then((m) => m.DeadlineGame), { ssr: false, loading: () => <div className="dl-stage" aria-busy="true" /> });

function Door({ title, children }: { readonly title: string; readonly children: ReactNode }): ReactElement {
  return (
    <section className="dl-door">
      <svg viewBox="0 0 220 250" className="dl-sign" aria-hidden="true">
        <path d="M110 6V52M40 52H180" stroke="#0b0d1c" strokeWidth="8" strokeLinecap="round" />
        <rect x="14" y="52" width="192" height="176" rx="22" fill="#0b0d1c" />
        <rect x="8" y="44" width="192" height="176" rx="22" fill="#b8c4ff" stroke="#0b0d1c" strokeWidth="8" />
        <text className="ac-art-display" x="104" y="158" fontSize="74" fill="#0b0d1c" textAnchor="middle">
          18+
        </text>
      </svg>
      <h1>{title}</h1>
      {children}
    </section>
  );
}

const Arcade = (): ReactElement => (
  <Link className="ac-btn ac-btn--quiet" href="/arcade">
    Back to the arcade
  </Link>
);

export function DeadlineRoom({ open }: { readonly open: boolean }): ReactElement {
  const { player, refresh } = usePlayer();
  const home = useApi<runs.RunHome>(open && player ? '/api/v1/runs/deadline' : null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // A player who is in stays in: asking again after a round must not take the result off the screen.
  const [within, setInside] = useState<runs.RunHome | null>(null);
  if (home.data && home.data !== within && (home.data.open || within)) setInside(home.data.open ? home.data : null);

  const answer = async (adult: boolean): Promise<void> => {
    setBusy(true);
    setProblem('');
    const res = await api('PATCH', '/api/v1/account', { adult });
    setBusy(false);
    if (!res.ok) return setProblem(res.message);
    void refresh();
    home.reload();
  };

  let inside: ReactElement;
  if (open && player === null) {
    inside = (
      <Door title="18 and over">
        <p>Sign in and say you are 18 or older.</p>
        <SignInLink />
      </Door>
    );
  } else if (open && home.data?.standing === 'age') {
    inside = (
      <Door title="Are you 18 or older?">
        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        <div className="dl-keys">
          <button type="button" className="ac-btn" disabled={busy} onClick={() => void answer(true)}>
            18 or older
          </button>
          <button type="button" className="ac-btn ac-btn--quiet" disabled={busy} onClick={() => void answer(false)}>
            Under 18
          </button>
        </div>
      </Door>
    );
  } else if (open && home.data?.standing === 'minor') {
    inside = (
      <Door title="18 and over">
        <p>The rest of the arcade is yours.</p>
        <Arcade />
      </Door>
    );
  } else if (open && player && within) inside = <Game home={within} reload={home.reload} />;
  else if (open && home.error) {
    inside = (
      <>
        <Notice tone="bad">{home.error}</Notice>
        <button type="button" className="ac-btn ac-btn--quiet" onClick={home.reload}>
          Try again
        </button>
      </>
    );
  } else if (!open || home.data) {
    inside = (
      <>
        <Notice>Nothing is open here yet.</Notice>
        <Arcade />
      </>
    );
  } else inside = <div className="dl-stage" aria-busy="true" />;

  return (
    <div className="dl" style={roomStyle('deadline')}>
      {inside}
    </div>
  );
}
