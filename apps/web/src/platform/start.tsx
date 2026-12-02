'use client';

// apps/web — first run. A new account has no name yet; picking one is the only thing a player must
// do before playing.
import { useState, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import { api } from './api';
import { Avatar } from './pixels';
import { usePlayer, type Player } from './player';
import { Gate, Notice, Room } from './ui';

const SHAPE = /^[a-zA-Z0-9_-]{3,24}$/;

function NameForm({ player, next }: { readonly player: Player; readonly next: string }): ReactElement {
  const { refresh } = usePlayer();
  // A brand-new account carries a placeholder name; nobody should have to delete it first.
  const [handle, setHandle] = useState(player.card.handle.startsWith('user_') ? '' : player.card.handle);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function save(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const wanted = handle.trim().replace(/^@/, '');
    if (!SHAPE.test(wanted)) {
      setProblem('Use 3 to 24 letters, numbers, underscores or hyphens.');
      return;
    }
    setBusy(true);
    setProblem('');
    const res = await api<platform.AccountResponse>('PATCH', '/api/v1/account', { handle: wanted });
    if (!res.ok) {
      setBusy(false);
      setProblem(res.status === 409 ? `@${wanted} is taken. Try another.` : res.message);
      return;
    }
    await refresh();
    // `next` was validated on the server before this page rendered; it may be a game's own site.
    window.location.assign(next);
  }

  return (
    <div className="ac-door">
      <form className="ac-card ac-form" onSubmit={(e) => void save(e)} noValidate>
        <label className="ac-field">
          <span>Username</span>
          <input
            className="ac-input"
            name="handle"
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={24}
            placeholder="scarletknight"
            required
          />
          <span className="ac-hint">3 to 24 letters, numbers, underscores or hyphens. You can change it later.</span>
        </label>
        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        <button type="submit" className="ac-btn ac-btn--wide" disabled={busy}>
          {busy ? 'Saving…' : 'Start playing'}
        </button>
      </form>
      <div className="ac-card" aria-hidden="true">
        <span className="ac-player">
          <Avatar card={{ handle: handle.trim() || 'you' }} size={72} />
          <span className="ac-player-text">
            <span className="ac-player-name">@{handle.trim() || 'you'}</span>
            <span className="ac-player-sub">Your mark, until you pick an avatar</span>
          </span>
        </span>
      </div>
    </div>
  );
}

export function Start({ next }: { readonly next: string }): ReactElement {
  const { player } = usePlayer();
  return (
    <Room room="account" title="Pick your name" icon="person" lede="This is how every player sees you, in every game.">
      <Gate loading={player === undefined} signedOut={player === null}>
        {player ? <NameForm player={player} next={next} /> : null}
      </Gate>
    </Room>
  );
}
