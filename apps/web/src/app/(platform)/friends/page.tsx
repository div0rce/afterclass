'use client';

// Friends: one list on the Afterclass account, the same in every game. No chat, no feed and nobody
// is "online now": a friend who chose to share shows the game they last played, by day.
import { useEffect, useState, type ReactElement } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { currentGame, getGame } from '@quad/config';
import { useApi } from '@/platform/api';
import { usePlayer } from '@/platform/player';
import { FriendButton, Menu, MenuItem, Toast, dayLabel, seg, timeAgo, useAct, useConfirm, type Act } from '@/platform/social';
import { Sprite } from '@/platform/pixels';
import { Empty, Gate, PlayerChip, Room, Section } from '@/platform/ui';

/** Find a player by username and do the next thing about them. */
function Find({ act, busy, turn, campus }: { readonly act: Act; readonly busy: string | null; readonly turn: number; readonly campus: string }): ReactElement {
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim().replace(/^@/, '')), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const found = useApi<platform.PlayerSearchResponse>(q.length >= 2 ? `/api/v1/players?q=${encodeURIComponent(q)}` : null);
  const { reload } = found;
  // Something on the page changed how you stand with someone: ask again.
  useEffect(() => {
    if (turn > 0) reload();
  }, [turn, reload]);
  const players = found.data?.players ?? [];
  return (
    <div className="ac-stack">
      <label className="ac-find">
        <span className="ac-sr">Find a player by username</span>
        <input
          className="ac-input"
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Find a player by username"
          maxLength={25}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
        />
      </label>
      {q.length >= 2 ? (
        found.data === undefined ? (
          <p className="ac-hint" role="status">
            Searching…
          </p>
        ) : players.length === 0 ? (
          <p className="ac-hint" role="status">
            {found.error || `Nobody at ${campus} has a username starting with “${q}”.`}
          </p>
        ) : (
          <ul className="ac-rows" aria-label="Players found">
            {players.map(({ card, relation }) => (
              <li key={card.handle} className="ac-row ac-row--line">
                <PlayerChip card={card} />
                <span className="ac-row-end">
                  {relation === 'friend' ? <span className="ac-mark">Friends</span> : null}
                  {relation === 'self' ? <span className="ac-mark">You</span> : null}
                  <FriendButton handle={card.handle} relation={relation} act={act} busy={busy} small />
                </span>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}

export default function FriendsPage(): ReactElement {
  const { player } = usePlayer();
  const friends = useApi<platform.FriendsResponse>(player ? '/api/v1/friends' : null);
  const [turn, setTurn] = useState(0);
  const { busy, said, act } = useAct(() => {
    friends.reload();
    setTurn((t) => t + 1);
  });
  const { ask, dialog } = useConfirm();
  // Friends nudged in this visit; the server allows one invite per friend, per game, per day.
  const [nudged, setNudged] = useState<readonly string[]>([]);
  const game = currentGame();
  const data = friends.data;

  function remove(handle: string): void {
    ask({
      title: `Remove @${handle}?`,
      body: 'You both leave each other’s friends list. They are not told.',
      action: 'Remove friend',
      tone: 'bad',
      run: () => act('remove:' + handle, 'DELETE', `/api/v1/friends/${seg(handle)}`, undefined, `@${handle} removed.`),
    });
  }
  function block(handle: string): void {
    ask({
      title: `Block @${handle}?`,
      body: 'You stop being friends, and neither of you can find, add or invite the other. They are not told. You can unblock them here later.',
      action: 'Block',
      tone: 'bad',
      run: () => act('block:' + handle, 'PUT', `/api/v1/blocks/${seg(handle)}`, undefined, `@${handle} blocked.`),
    });
  }
  async function nudge(handle: string): Promise<void> {
    const res = await act<{ status?: string }>('nudge:' + handle, 'POST', `/api/v1/friends/${seg(handle)}/invite`, { gameId: game.id }, (answer) =>
      answer?.status === 'already' ? `You already invited @${handle} to ${game.name} today.` : `Invited @${handle} to ${game.name}.`,
    );
    if (res.ok) setNudged((list) => [...list, handle]);
  }

  return (
    <Room room="friends" lede="One friends list, in every game.">
      <Gate loading={player === undefined || (player !== null && data === undefined)} signedOut={player === null} error={friends.error}>
        {player && data ? (
          <>
            <Find act={act} busy={busy} turn={turn} campus={player.university.title} />

            {data.incoming.length > 0 ? (
              <Section title={`Wants to be friends (${data.incoming.length})`}>
                <ul className="ac-rows">
                  {data.incoming.map((r) => (
                    <li key={r.card.handle} className="ac-row ac-row--you">
                      <PlayerChip card={r.card} sub={`Asked ${timeAgo(r.at)}`} />
                      <span className="ac-row-end">
                        <FriendButton handle={r.card.handle} relation="incoming" act={act} busy={busy} small />
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            <Section title={data.friends.length > 0 ? `Your friends (${data.friends.length})` : 'Your friends'}>
              {data.friends.length === 0 ? (
                <Empty
                  icon="heart"
                  title="Nobody here yet"
                  action={
                    <Link className="ac-btn" href="/invite">
                      Get your invite link
                    </Link>
                  }
                >
                  Search for a username above, or send someone your invite link.
                </Empty>
              ) : (
                <ul className="ac-rows">
                  {data.friends.map((f) => {
                    const played = f.lastPlayed ? getGame(f.lastPlayed.gameId) : undefined;
                    const when = f.lastPlayed ? dayLabel(f.lastPlayed.at) : '';
                    const playing = f.lastPlayed?.gameId === game.id && when === 'today';
                    const sent = nudged.includes(f.card.handle);
                    return (
                      <li key={f.card.handle} className="ac-row ac-row--line">
                        <PlayerChip card={f.card} {...(played ? { sub: `Played ${played.name} ${when}` } : {})} />
                        <span className="ac-row-end">
                          {playing ? null : (
                            <button
                              type="button"
                              className="ac-btn ac-btn--small ac-btn--quiet"
                              disabled={busy !== null || sent}
                              aria-label={sent ? `Invited @${f.card.handle} to ${game.name}` : `Invite @${f.card.handle} to ${game.name}`}
                              onClick={() => void nudge(f.card.handle)}
                            >
                              {sent ? 'Invited' : <span>Invite<span className="ac-wide"> to {game.name}</span></span>}
                            </button>
                          )}
                          <Link className="ac-btn ac-btn--small ac-btn--quiet" href={`/room/${seg(f.card.handle)}`} aria-label={`@${f.card.handle}'s room`}>
                            <Sprite name="bed" size={16} />
                          </Link>
                          <Menu label={`@${f.card.handle}`}>
                            <Link className="ac-menu-out ac-menu-item" href={`/u/${seg(f.card.handle)}`}>
                              See profile
                            </Link>
                            <MenuItem onClick={() => remove(f.card.handle)}>Remove friend</MenuItem>
                            <MenuItem tone="bad" onClick={() => block(f.card.handle)}>
                              Block
                            </MenuItem>
                          </Menu>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>

            {data.outgoing.length > 0 ? (
              <Section title={`Waiting on them (${data.outgoing.length})`}>
                <ul className="ac-rows">
                  {data.outgoing.map((r) => (
                    <li key={r.card.handle} className="ac-row ac-row--line">
                      <PlayerChip card={r.card} sub={`Asked ${timeAgo(r.at)}`} />
                      <span className="ac-row-end">
                        <FriendButton handle={r.card.handle} relation="outgoing" act={act} busy={busy} small />
                      </span>
                    </li>
                  ))}
                </ul>
              </Section>
            ) : null}

            {data.blocked.length > 0 ? (
              <details className="ac-fold">
                <summary>Blocked ({data.blocked.length})</summary>
                <ul className="ac-rows">
                  {data.blocked.map((card) => (
                    <li key={card.handle} className="ac-row ac-row--line">
                      <PlayerChip card={card} link={false} />
                      <span className="ac-row-end">
                        <button
                          type="button"
                          className="ac-btn ac-btn--small ac-btn--quiet"
                          disabled={busy !== null}
                          onClick={() => void act('unblock:' + card.handle, 'DELETE', `/api/v1/blocks/${seg(card.handle)}`, undefined, `@${card.handle} unblocked.`)}
                        >
                          Unblock
                        </button>
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        ) : null}
      </Gate>
      <Toast said={said} />
      {dialog}
    </Room>
  );
}
