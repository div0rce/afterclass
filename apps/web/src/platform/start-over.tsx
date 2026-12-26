'use client';

// apps/web — Start over (docs/FRONTEND.md §9b): on a private test site, the player's own account
// deleted and this browser's notes cleared, so the next screen is the one a new player opens on. The
// server says whether the site is one (`canStartOver`); everywhere else nothing here is drawn. It adds
// no power: the request is the same one Settings, Delete account sends.
import { useState, type ReactElement } from 'react';
import { api } from './api';
import type { Player } from './player';
import { Notice, Section } from './ui';

/** Forgets what this browser kept for the last player: a step of first run, tutorials seen, drafts. */
export function clearNotes(): void {
  for (const store of ['localStorage', 'sessionStorage'] as const) {
    try {
      window[store].clear();
    } catch {
      /* storage is switched off: nothing was kept */
    }
  }
}

/** Deletes the account, then clears and leaves for first run. Returns what went wrong, or null once on the way. */
export async function startOver(handle: string): Promise<string | null> {
  const res = await api('DELETE', '/api/v1/account', { confirm: handle });
  if (!res.ok) return res.message;
  clearNotes();
  // A whole new page, not a client step: nothing the last player was shown stays in memory.
  window.location.replace('/start');
  return null;
}

export function StartOver({ player }: { readonly player: Pick<Player, 'card' | 'canStartOver'> }): ReactElement | null {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  if (!player.canStartOver) return null;
  async function go(): Promise<void> {
    setBusy(true);
    setProblem('');
    const wrong = await startOver(player.card.handle);
    if (wrong === null) return;
    setBusy(false);
    setProblem(wrong);
  }
  return (
    <Section title="Test site">
      <div className="ac-card">
        <p>Wipes your account here and opens the app as a new player.</p>
        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        <div className="ac-actions">
          {asking ? (
            <>
              <button type="button" className="ac-btn ac-btn--bad" disabled={busy} onClick={() => void go()}>
                {busy ? 'Wiping…' : 'Wipe it'}
              </button>
              <button type="button" className="ac-btn ac-btn--quiet" disabled={busy} onClick={() => setAsking(false)}>
                Keep it
              </button>
            </>
          ) : (
            <button type="button" className="ac-btn" onClick={() => setAsking(true)}>
              Start over
            </button>
          )}
        </div>
      </div>
    </Section>
  );
}
