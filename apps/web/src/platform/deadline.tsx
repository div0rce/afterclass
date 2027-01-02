'use client';

// apps/web — the door of Drunk Deadline (docs/DEADLINE.md §5, ADR-0050). The game is only for players who
// are past the 18 and over line, and the server decides that on every request. So this page carries
// nothing of it: not its name, not a picture, not a word. A player who may come in is sent the game as a
// piece of its own (`deadline-game`); everyone else is told who the door is for, and where else to go.
import './deadline.css';
import { useState, type ReactElement, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { runs } from '@quad/core';
import { useApi } from './api';
import { usePlayer } from './player';
import { setupAddress } from './setup';
import { Notice, SignInLink, roomStyle } from './ui';

const Game = dynamic(() => import('./deadline-game').then((m) => m.DeadlineGame), { ssr: false, loading: () => <div className="dl-stage" aria-busy="true" /> });

function Door({ title, children }: { readonly title: string; readonly children: ReactNode }): ReactElement {
  return (
    <section className="dl-door">
      <svg viewBox="0 0 220 250" className="dl-sign" aria-hidden="true">
        <path d="M104 0V48" stroke="#4a5192" strokeWidth="8" strokeLinecap="round" />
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
  const { player } = usePlayer();
  const home = useApi<runs.RunHome>(open && player ? '/api/v1/runs/deadline' : null);
  // A player who is in stays in: asking again after a round must not take the result off the screen.
  const [within, setInside] = useState<runs.RunHome | null>(null);
  if (home.data && home.data !== within && (home.data.open || within)) setInside(home.data.open ? home.data : null);

  let inside: ReactElement;
  if (open && player === null) {
    inside = (
      <Door title="18 and over">
        <p>Sign in to come in.</p>
        <SignInLink />
      </Door>
    );
  } else if (open && home.data?.standing === 'age') {
    inside = (
      <Door title="18 and over">
        <p>Say so once, then you’re in.</p>
        <Link className="ac-btn" href={setupAddress('/deadline')}>
          Go on
        </Link>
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
