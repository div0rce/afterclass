'use client';

// A player's profile: who they are in every game. What others see is the owner's choice (Settings,
// Privacy). An email address, a phone number or a ticket balance is never on anyone's profile; the
// owner's own view adds the figures only they are sent, each under a lock, and the tray where they
// pick the page's color and cut (profile-look.tsx; keeping one is Afterclass+'s, the server decides).
import { useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { platform } from '@quad/core';
import { currentGame } from '@quad/config';
import { useApi } from '@/platform/api';
import { COVERS } from '@/platform/covers';
import { Face, tileOf } from '@/platform/character';
import { Avatar, Pixels, Sprite, patternStyle } from '@/platform/pixels';
import { usePlayer } from '@/platform/player';
import { LookTray, lookAccent } from '@/platform/profile-look';
import { FriendButton, Menu, MenuItem, Toast, dayLabel, inkOn, seg, useAct, useConfirm, useReport } from '@/platform/social';
import { Empty, Gate, Section } from '@/platform/ui';

const GUILD_ROLE = { owner: 'Owner', officer: 'Officer', member: 'Member' } as const;

/** "Nov 2026" from a YYYY-MM-DD day. */
function monthOf(day: string): string {
  return new Date(day).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** A profile's own color: its banner's when it flies one, otherwise the color its character stands on. */
function accentOf(profile: platform.PlayerProfile): string {
  const fromBanner = profile.banner?.type === 'pattern' ? profile.banner.colors[0] : undefined;
  return fromBanner ?? tileOf(profile.card.look);
}

function Banner({ profile, accent }: { readonly profile: platform.PlayerProfile; readonly accent: string }): ReactElement {
  const { banner } = profile;
  if (banner?.type === 'pixels') {
    return (
      <div className="ac-crest-banner" style={{ background: banner.palette[0] ?? '#141838' }}>
        <Pixels art={banner} cover />
      </div>
    );
  }
  if (banner?.type === 'pattern') return <div className="ac-crest-banner" style={patternStyle(banner)} />;
  // No banner yet: the player's own color with their face writ large, so the page still belongs to them.
  return (
    <div className="ac-crest-banner ac-crest-banner--face" style={{ background: accent, color: inkOn(accent) }}>
      <Face look={profile.card.look} />
    </div>
  );
}

function Game({ game, mine }: { readonly game: platform.ProfileGame; readonly mine?: platform.ProfileGame | undefined }): ReactElement {
  const cover = COVERS[game.gameId];
  const facts = [
    `Since ${dayLabel(game.firstPlayed)}`,
    `${game.daysPlayed} ${game.daysPlayed === 1 ? 'day' : 'days'} played`,
    ...(game.seasons > 1 ? [`${game.seasons} seasons`] : []),
    ...(game.lastPlayed ? [`Last played ${dayLabel(game.lastPlayed)}`] : []),
  ];
  return (
    <article className="ac-card ac-played" style={{ '--game': cover?.color ?? '#f7f4ea' } as CSSProperties}>
      <header className="ac-played-head">
        {cover ? (
          <span className="ac-played-cover">
            <cover.Art />
          </span>
        ) : null}
        <div>
          <h3>{game.name}</h3>
          <p className="ac-dim ac-small">{facts.join(' · ')}</p>
        </div>
      </header>
      {game.stats.length > 0 ? (
        <dl className="ac-stats">
          {game.stats.map((stat) => {
            const yours = mine?.stats.find((s) => s.label === stat.label);
            return (
              <div key={stat.label}>
                <dt>{stat.label}</dt>
                <dd>
                  {stat.color ? <span className="ac-swatch" style={{ background: stat.color }} aria-hidden="true" /> : null}
                  {stat.value}
                </dd>
                {yours ? (
                  <p className="ac-stat-you">
                    You: {yours.color ? <span className="ac-swatch ac-swatch--small" style={{ background: yours.color }} aria-hidden="true" /> : null}
                    {yours.value}
                  </p>
                ) : null}
              </div>
            );
          })}
        </dl>
      ) : null}
    </article>
  );
}

const count = (n: number): string => n.toLocaleString('en-US');

/** One figure and its name. A locked one is sent to its owner only, and a reader of the screen is told so. */
function Figure({ name, href, locked = false, children }: { readonly name: string; readonly href?: string | undefined; readonly locked?: boolean; readonly children: ReactNode }): ReactElement {
  return (
    <div className="pf-num" data-private={locked ? 'true' : undefined}>
      <dt>
        {locked ? (
          <>
            <Sprite name="lock" size={12} />
            <span className="ac-sr">Only you see this. </span>
          </>
        ) : null}
        {href ? (
          <Link className="pf-num-way" href={href}>
            {name}
          </Link>
        ) : (
          name
        )}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * What a player has, as figures: friends, badges and points for every reader the profile is open to,
 * and for the owner alone their prestige and their RPS calls. No sentence explains a number.
 */
function Numbers({ profile, own }: { readonly profile: platform.PlayerProfile; readonly own: boolean }): ReactElement | null {
  const held = profile.achievements;
  const prestige = profile.prestige && 'spent' in profile.prestige ? profile.prestige : null;
  const calls = own ? profile.predictions : undefined;
  if (profile.friends === undefined && !held && !prestige && !calls) return null;
  return (
    <dl className="pf-nums">
      {profile.friends !== undefined ? (
        <Figure name={profile.friends === 1 ? 'Friend' : 'Friends'} href={own ? '/friends' : undefined}>
          {count(profile.friends)}
        </Figure>
      ) : null}
      {held ? (
        <>
          <Figure name="Badges" href={own ? '/achievements' : undefined}>
            {held.unlocked} <small>of {held.total}</small>
          </Figure>
          <Figure name="Points">{count(held.points)}</Figure>
        </>
      ) : null}
      {prestige ? (
        <Figure name={prestige.next ? `To ${prestige.next.name}` : 'Tickets spent'} locked>
          {count(prestige.spent)}
          {prestige.next ? <small> of {count(prestige.next.spent)}</small> : null}
        </Figure>
      ) : null}
      {calls ? (
        <Figure name="RPS calls" locked>
          {calls.correct} <small>of {calls.settled}</small>
        </Figure>
      ) : null}
    </dl>
  );
}

/** The newest badges, by name. */
function Badges({ held }: { readonly held: NonNullable<platform.PlayerProfile['achievements']> }): ReactElement | null {
  if (held.recent.length === 0) return null;
  return (
    <ul className="pf-badges" aria-label="Newest badges">
      {held.recent.map((a) => (
        <li key={a.id}>
          <Sprite name="star" size={14} /> {a.name}
        </li>
      ))}
    </ul>
  );
}

export default function ProfilePage(): ReactElement {
  const params = useParams<{ handle: string }>();
  const router = useRouter();
  const handle = (params.handle ?? '').replace(/^(@|%40)/i, '').toLowerCase();
  const { player } = usePlayer();
  const loaded = useApi<platform.PlayerProfile>(player ? `/api/v1/players/${seg(handle)}` : null);
  const own = player?.card.handle === handle;
  // Your own numbers, to set beside another player's.
  const mine = useApi<platform.PlayerProfile>(player && !own ? `/api/v1/players/${seg(player.card.handle)}` : null);
  const { busy, said, act } = useAct(loaded.reload);
  const { ask, dialog: confirm } = useConfirm();
  const { report, dialog: reporting } = useReport();
  const profile = loaded.data;
  const game = currentGame();
  // A look being tried on in the tray (own page only): it paints the page until it is saved or dropped.
  const [trying, setTrying] = useState<platform.ProfileLook | null>(null);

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

  const ownColor = profile ? accentOf(profile) : '#f7f4ea';
  const look = (own ? trying : null) ?? profile?.look;
  const accent = lookAccent(look, ownColor);
  const card = profile?.card;
  const name = card ? (card.displayName ?? `@${card.handle}`) : `@${handle}`;

  return (
    <div className="ac-room" style={{ '--room': accent, '--room-ink': inkOn(accent) } as CSSProperties}>
      <title>{`${name} · Afterclass`}</title>
      <Gate loading={player === undefined || (player !== null && profile === undefined)} signedOut={player === null} error={loaded.error}>
        {player && profile && card ? (
          <>
            <header className="ac-crest pf-crest" {...(look?.card ? { 'data-card': look.card } : {})}>
              <Banner profile={profile} accent={accent} />
              <div className="ac-crest-body">
                {profile.relation === 'self' ? (
                  <Link className="pf-me" href="/character" aria-label="Style your character">
                    <Avatar card={card} size={96} />
                    <Sprite name="pencil" size={16} className="pf-pen" />
                  </Link>
                ) : (
                  <Avatar card={card} size={96} />
                )}
                <div className="ac-crest-id">
                  <h1>
                    {name}
                    {card.guildTag ? <span className="ac-tag">{card.guildTag}</span> : null}
                  </h1>
                  <p className="ac-crest-sub">
                    {card.displayName ? <span>@{card.handle}</span> : null}
                    {card.title ? <span className="ac-title">{card.title}</span> : null}
                    {profile.ambassador ? (
                      <Link className="ac-amb-badge" href="/ambassadors" title={`Campus ambassador, ${profile.ambassador.term}`}>
                        <Sprite name="crown" size={14} /> Ambassador
                      </Link>
                    ) : null}
                    {profile.plus ? (
                      <Link className="ac-amb-badge ac-plus-badge" href="/plus" title="Afterclass+ subscriber">
                        <Sprite name="plus" size={14} /> Plus
                      </Link>
                    ) : null}
                    {profile.prestige?.rank ? (
                      <span className="ac-amb-badge ac-prestige-badge" title={`Prestige rank ${profile.prestige.level}: earned by spending tickets`}>
                        <Sprite name="trophy" size={14} /> {profile.prestige.rank}
                      </span>
                    ) : null}
                  </p>
                </div>
                <div className="ac-crest-actions">
                  {profile.relation === 'self' ? (
                    <>
                      <button type="button" className="ac-btn" aria-expanded={trying !== null} onClick={() => setTrying(trying === null ? (profile.look ?? {}) : null)}>
                        Style
                      </button>
                      <Link className="ac-btn ac-btn--quiet" href="/locker">
                        Locker
                      </Link>
                      <Link className="ac-btn ac-btn--quiet" href="/settings" aria-label="Edit profile">
                        <Sprite name="pencil" size={16} />
                      </Link>
                    </>
                  ) : (
                    <>
                      {profile.relation === 'friend' ? (
                        <>
                          <span className="ac-mark">
                            <Sprite name="check" size={14} /> Friends
                          </span>
                          <button
                            type="button"
                            className="ac-btn"
                            disabled={busy !== null}
                            onClick={() =>
                              void act<{ status?: string }>('nudge', 'POST', `/api/v1/friends/${seg(card.handle)}/invite`, { gameId: game.id }, (answer) =>
                                answer?.status === 'already' ? `You already invited @${card.handle} to ${game.name} today.` : `Invited @${card.handle} to ${game.name}.`,
                              )
                            }
                          >
                            Invite to {game.name}
                          </button>
                        </>
                      ) : (
                        <FriendButton handle={card.handle} relation={profile.relation} act={act} busy={busy} />
                      )}
                      <Link className="ac-btn ac-btn--quiet" href={`/room/${seg(card.handle)}`}>
                        <Sprite name="bed" size={14} /> Room
                      </Link>
                      <Menu label={`@${card.handle}`}>
                        {profile.relation === 'friend' ? (
                          <MenuItem
                            onClick={() =>
                              ask({
                                title: `Remove @${card.handle}?`,
                                body: 'You both leave each other’s friends list. They are not told.',
                                action: 'Remove friend',
                                tone: 'bad',
                                run: () => act('remove', 'DELETE', `/api/v1/friends/${seg(card.handle)}`, undefined, `@${card.handle} removed.`),
                              })
                            }
                          >
                            Remove friend
                          </MenuItem>
                        ) : null}
                        <MenuItem onClick={() => report('player', card.handle, `@${card.handle}`)}>Report</MenuItem>
                        <MenuItem
                          tone="bad"
                          onClick={() =>
                            ask({
                              title: `Block @${card.handle}?`,
                              body: 'Neither of you can find, add or invite the other, and this profile disappears for you. They are not told. Unblock them from Friends.',
                              action: 'Block',
                              tone: 'bad',
                              run: async () => {
                                const res = await act('block', 'PUT', `/api/v1/blocks/${seg(card.handle)}`);
                                if (res.ok) router.push('/friends');
                              },
                            })
                          }
                        >
                          Block
                        </MenuItem>
                      </Menu>
                    </>
                  )}
                </div>
              </div>
              {profile.limited ? null : (
                <div className="ac-crest-more">
                  {profile.bio ? <p className="ac-crest-bio">{profile.bio}</p> : null}
                  <ul className="ac-facts">
                    {profile.university ? <li>{profile.university}</li> : null}
                    {profile.joinedAt ? <li>Here since {monthOf(profile.joinedAt)}</li> : null}
                    {profile.instagram ? (
                      <li>
                        <a href={`https://www.instagram.com/${profile.instagram}/`} target="_blank" rel="noopener noreferrer nofollow">
                          Instagram @{profile.instagram}
                        </a>
                      </li>
                    ) : null}
                    {profile.guild ? (
                      <li>
                        <Link href={`/guilds/${seg(profile.guild.slug)}`}>
                          {GUILD_ROLE[profile.guild.role]} of {profile.guild.name}
                        </Link>
                      </li>
                    ) : null}
                  </ul>
                </div>
              )}
            </header>

            {own && trying !== null ? (
              <LookTray
                look={trying}
                own={ownColor}
                plus={profile.plus === true}
                onTry={setTrying}
                onSaved={() => {
                  setTrying(null);
                  void loaded.reload();
                }}
                onClose={() => setTrying(null)}
              />
            ) : null}

            {profile.limited ? (
              <Empty icon="lock" title="The rest is private">
                @{card.handle} chose who sees their games and stats.
              </Empty>
            ) : (
              <>
                <Numbers profile={profile} own={own} />
                {profile.achievements ? <Badges held={profile.achievements} /> : null}
                <Section title="Games">
                  {profile.games && profile.games.length > 0 ? (
                    <div className="ac-stack">
                      {profile.games.map((g) => (
                        <Game key={g.gameId} game={g} mine={own ? undefined : mine.data?.games?.find((m) => m.gameId === g.gameId)} />
                      ))}
                    </div>
                  ) : (
                    <Empty
                      icon="pad"
                      title={own ? 'No games played yet' : 'Has not played yet'}
                      {...(own
                        ? {
                            action: (
                              <Link className="ac-btn" href="/arcade">
                                Pick a game
                              </Link>
                            ),
                          }
                        : {})}
                    >
                      {own ? 'Play something and your numbers land here.' : `When @${card.handle} plays, their numbers land here.`}
                    </Empty>
                  )}
                </Section>
              </>
            )}
          </>
        ) : null}
      </Gate>
      <Toast said={said} />
      {confirm}
      {reporting}
    </div>
  );
}

