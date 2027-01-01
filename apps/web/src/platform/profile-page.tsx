'use client';
// apps/web — a player's page (docs/PROFILES.md §5): their card, what can be done here, and what stands under
// it. /you and /u/<handle> both draw this, so your own page is the one everybody else sees, with your keys
// on it. What others see is the owner's choice (Settings, Privacy). An email address, a phone number or a
// ticket balance is never on it; the figures only the owner is sent each carry a lock.
import { useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { platform } from '@quad/core';
import { currentGame } from '@quad/config';
import { api, useApi } from './api';
import { leaveHere } from './app-install';
import { Sprite } from './pixels';
import { usePlayer, type Player } from './player';
import { ProfileCard, accentOf } from './profile-card';
import { EditTray, draftOf, lookAccent, withDraft, type ProfileDraft } from './profile-look';
import { FriendButton, Menu, MenuItem, Toast, inkOn, seg, useAct, useConfirm, useReport } from './social';
import { Empty, Gate } from './ui';

/** The game two friends are most likely to meet in: the first both have played, otherwise the one that is on. */
export function sharedGame(theirs: readonly platform.ProfileGame[] | undefined, yours: readonly platform.ProfileGame[] | undefined): { readonly id: string; readonly name: string } {
  const both = theirs?.find((g) => yours?.some((m) => m.gameId === g.gameId));
  return both ? { id: both.gameId, name: both.name } : currentGame();
}

/** Everything about the account, behind one gear: nothing here is seen by anybody else. */
function Gear({ player }: { readonly player: Player }): ReactElement {
  const { refresh } = usePlayer();
  const router = useRouter();
  async function signOut(): Promise<void> {
    await leaveHere();
    await api('POST', '/api/v1/auth/signout');
    await refresh();
    router.push('/');
  }
  return (
    <Menu label="Your account" icon="gear">
      <Link className="ac-menu-out ac-menu-item" href="/settings">
        <Sprite name="gear" size={18} /> Settings
      </Link>
      {player.role !== 'participant' ? (
        <Link className="ac-menu-out ac-menu-item" href="/admin">
          <Sprite name="shield" size={18} /> Staff desk
        </Link>
      ) : null}
      <MenuItem onClick={() => void signOut()}>Sign out</MenuItem>
    </Menu>
  );
}

export function ProfilePage({ handle, title, children }: { readonly handle: string; /** The page's own name, where it is not the player's. */ readonly title?: string; /** Under the card, on your own page. */ readonly children?: ReactNode }): ReactElement {
  const router = useRouter();
  const { player, refresh } = usePlayer();
  const loaded = useApi<platform.PlayerProfile>(player ? `/api/v1/players/${seg(handle)}` : null);
  const own = player?.card.handle === handle;
  // Your own numbers, to set beside another player's.
  const mine = useApi<platform.PlayerProfile>(player && !own ? `/api/v1/players/${seg(player.card.handle)}` : null);
  const { busy, said, act } = useAct(loaded.reload);
  const { ask, dialog: confirm } = useConfirm();
  const { report, dialog: reporting } = useReport();
  // What is being edited, on your own page only: it stands on the card until it is saved or dropped.
  const [draft, setDraft] = useState<ProfileDraft | null>(null);

  if (player && loaded.status === 404) {
    return (
      <div className="ac-room">
        <title>Player not found · Afterclass</title>
        <Empty
          icon="person"
          title={`Nobody here goes by @${handle}`}
          action={
            <Link className="ac-btn ac-btn--paper" href="/friends">
              Find players
            </Link>
          }
        >
          They may have changed their username.
        </Empty>
      </div>
    );
  }

  const kept = loaded.data;
  const profile = kept ? withDraft(kept, own ? draft : null) : undefined;
  const ownColor = kept ? accentOf(kept) : '#f7f4ea';
  const accent = lookAccent(profile?.look, ownColor);
  const name = profile ? (profile.card.displayName ?? `@${profile.card.handle}`) : `@${handle}`;
  const game = sharedGame(kept?.games, mine.data?.games);
  const room = (
    <Link className="pc-key" href={own ? '/room' : `/room/${seg(handle)}`}>
      <Sprite name="bed" size={16} /> Room
    </Link>
  );

  return (
    <div className="ac-room" style={{ '--room': accent, '--room-ink': inkOn(accent) } as CSSProperties}>
      <title>{`${title ?? name} · Afterclass`}</title>
      <Gate loading={player === undefined || (player !== null && profile === undefined)} signedOut={player === null} error={loaded.error}>
        {player && profile ? (
          <ProfileCard
            profile={profile}
            accent={accent}
            cut={profile.look?.card}
            own={own}
            unmade={own && !player.characterMade}
            mine={own ? null : mine.data}
            corner={
              own ? (
                <Gear player={player} />
              ) : (
                <Menu label={`@${handle}`}>
                  {profile.relation === 'friend' ? (
                    <MenuItem
                      onClick={() =>
                        ask({
                          title: `Remove @${handle}?`,
                          body: 'You both leave each other’s friends list. They are not told.',
                          action: 'Remove friend',
                          tone: 'bad',
                          run: () => act('remove', 'DELETE', `/api/v1/friends/${seg(handle)}`, undefined, `@${handle} removed.`),
                        })
                      }
                    >
                      Remove friend
                    </MenuItem>
                  ) : null}
                  <MenuItem onClick={() => report('player', handle, `@${handle}`)}>Report</MenuItem>
                  <MenuItem
                    tone="bad"
                    onClick={() =>
                      ask({
                        title: `Block @${handle}?`,
                        body: 'Neither of you can find, add or invite the other, and this profile disappears for you. They are not told. Unblock them from Friends.',
                        action: 'Block',
                        tone: 'bad',
                        run: async () => {
                          const res = await act('block', 'PUT', `/api/v1/blocks/${seg(handle)}`);
                          if (res.ok) router.push('/friends');
                        },
                      })
                    }
                  >
                    Block
                  </MenuItem>
                </Menu>
              )
            }
            keys={
              own ? (
                <>
                  <button type="button" className="pc-key pc-key--go" aria-expanded={draft !== null} onClick={() => setDraft(draft === null && kept ? draftOf(kept) : null)}>
                    <Sprite name="pencil" size={16} /> Edit profile
                  </button>
                  {room}
                </>
              ) : (
                <>
                  {profile.relation === 'friend' ? (
                    <button
                      type="button"
                      className="pc-key pc-key--go"
                      disabled={busy !== null}
                      aria-label={`Challenge @${handle} to ${game.name}`}
                      onClick={() =>
                        void act<{ status?: string }>('nudge', 'POST', `/api/v1/friends/${seg(handle)}/invite`, { gameId: game.id }, (answer) =>
                          answer?.status === 'already' ? `You already challenged @${handle} to ${game.name} today.` : `Challenged @${handle} to ${game.name}.`,
                        )
                      }
                    >
                      <Sprite name="pad" size={16} /> Challenge
                    </button>
                  ) : (
                    <FriendButton handle={handle} relation={profile.relation} act={act} busy={busy} />
                  )}
                  {room}
                </>
              )
            }
            tray={
              own && draft ? (
                <EditTray
                  draft={draft}
                  own={ownColor}
                  plus={kept?.plus === true}
                  onTry={setDraft}
                  onSaved={() => {
                    setDraft(null);
                    void loaded.reload();
                    void refresh();
                  }}
                  onClose={() => setDraft(null)}
                />
              ) : null
            }
          />
        ) : null}
        {own ? children : null}
      </Gate>
      <Toast said={said} />
      {confirm}
      {reporting}
    </div>
  );
}
