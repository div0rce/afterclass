'use client';

// A player's profile: who they are in every game. What others see is the owner's choice (Settings,
// Privacy). An email address, a phone number or a ticket balance is never on anyone's profile; the
// owner's own view adds the private things from their account.
import type { CSSProperties, ReactElement } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { platform } from '@quad/core';
import { currentGame } from '@quad/config';
import { useApi } from '@/platform/api';
import { COVERS } from '@/platform/covers';
import { Avatar, Pixels, Sprite, identicon, patternStyle } from '@/platform/pixels';
import { usePlayer, type Player } from '@/platform/player';
import { FriendButton, Menu, MenuItem, Toast, dayLabel, inkOn, seg, useAct, useConfirm, useReport } from '@/platform/social';
import { Empty, Gate, Section, Tickets } from '@/platform/ui';

const GUILD_ROLE = { owner: 'Owner', officer: 'Officer', member: 'Member' } as const;

/** "Nov 2026" from a YYYY-MM-DD day. */
function monthOf(day: string): string {
  return new Date(day).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** A profile's own color: its banner's when it flies one, otherwise the color of its mark. */
function accentOf(profile: platform.PlayerProfile): string {
  const fromBanner = profile.banner?.type === 'pattern' ? profile.banner.colors[0] : undefined;
  return fromBanner ?? identicon(profile.card.handle).palette[0] ?? '#f7f4ea';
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
  // No banner yet: the player's own color with their mark writ large, so the page still belongs to them.
  return (
    <div className="ac-crest-banner ac-crest-banner--mark" style={{ background: accent, color: inkOn(accent) }}>
      <Pixels art={{ ...identicon(profile.card.handle), palette: ['currentColor'] }} />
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

/** What they have unlocked: the two totals and the newest few by name. */
function Trophies({ held, own }: { readonly held: NonNullable<platform.PlayerProfile['achievements']>; readonly own: boolean }): ReactElement {
  return (
    <Section
      title="Achievements"
      action={
        own ? (
          <Link className="ac-dim ac-small" href="/achievements">
            See all
          </Link>
        ) : null
      }
    >
      <div className="ac-card ac-played" style={{ '--game': 'var(--room)' } as CSSProperties}>
        <dl className="ac-stats" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
          <div>
            <dt>Unlocked</dt>
            <dd>
              {held.unlocked} <small>of {held.total}</small>
            </dd>
          </div>
          <div>
            <dt>Points</dt>
            <dd>{held.points.toLocaleString('en-US')}</dd>
          </div>
        </dl>
        {held.recent.length > 0 ? (
          <ul className="ac-facts">
            {held.recent.map((a) => (
              <li key={a.id}>
                <Sprite name="star" size={14} /> {a.name}
              </li>
            ))}
          </ul>
        ) : (
          <p className="ac-dim ac-small">{own ? 'Nothing unlocked yet. Your first pixel is the easy one.' : 'Nothing unlocked yet.'}</p>
        )}
      </div>
    </Section>
  );
}

/** The part of your own profile nobody else sees. */
function Private({ player }: { readonly player: Player }): ReactElement {
  return (
    <Section title="Only you see this">
      <div className="ac-tiles">
        <Link className="ac-card ac-tile" href="/shop" style={{ '--room': '#ffd635' } as CSSProperties}>
          <span className="ac-tile-big">
            <Tickets amount={player.tickets} />
          </span>
          <span className="ac-tile-name">Shop</span>
          <span className="ac-dim ac-small ac-wide">Spend your tickets</span>
        </Link>
        <Link className="ac-card ac-tile" href="/locker" style={{ '--room': '#51e9f4' } as CSSProperties}>
          <span className="ac-tile-big">
            <Sprite name="chest" size={24} />
          </span>
          <span className="ac-tile-name">Locker</span>
          <span className="ac-dim ac-small ac-wide">What you own and wear</span>
        </Link>
        <Link className="ac-card ac-tile" href="/invite" style={{ '--room': '#b6f03c' } as CSSProperties}>
          <span className="ac-tile-big">
            <Sprite name="mail" size={24} />
          </span>
          <span className="ac-tile-name">Invites</span>
          <span className="ac-dim ac-small ac-wide">Your link and what it earned</span>
        </Link>
      </div>
    </Section>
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

  const accent = profile ? accentOf(profile) : '#f7f4ea';
  const card = profile?.card;
  const name = card ? (card.displayName ?? `@${card.handle}`) : `@${handle}`;

  return (
    <div className="ac-room" style={{ '--room': accent, '--room-ink': inkOn(accent) } as CSSProperties}>
      <title>{`${name} · Afterclass`}</title>
      <Gate loading={player === undefined || (player !== null && profile === undefined)} signedOut={player === null} error={loaded.error}>
        {player && profile && card ? (
          <>
            <header className="ac-crest">
              <Banner profile={profile} accent={accent} />
              <div className="ac-crest-body">
                <Avatar card={card} size={96} />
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
                  {profile.prestige && 'spent' in profile.prestige ? (
                    <p className="ac-small ac-dim ac-prestige-line">
                      Prestige: {profile.prestige.spent.toLocaleString('en-US')} tickets spent.
                      {profile.prestige.next ? ` ${profile.prestige.next.name} at ${profile.prestige.next.spent.toLocaleString('en-US')}.` : ' The top rank.'} Only you see the amount.
                    </p>
                  ) : null}
                </div>
                <div className="ac-crest-actions">
                  {profile.relation === 'self' ? (
                    <>
                      <Link className="ac-btn" href="/locker">
                        Change your look
                      </Link>
                      <Link className="ac-btn ac-btn--quiet" href="/settings">
                        Edit profile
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
                    {profile.friends !== undefined ? (
                      <li>{own ? <Link href="/friends">{friendCount(profile.friends)}</Link> : friendCount(profile.friends)}</li>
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

            {profile.limited ? (
              <Empty icon="lock" title="The rest is private">
                @{card.handle} chose who sees their games and stats.
              </Empty>
            ) : (
              <>
                {own ? <Private player={player} /> : null}
                {own && profile.predictions ? (
                  <Section title="RPS calls">
                    <p>
                      {profile.predictions.points} {profile.predictions.points === 1 ? 'point' : 'points'}: {profile.predictions.correct} right of {profile.predictions.settled} called
                      {profile.predictions.settled ? ` (${Math.round((100 * profile.predictions.correct) / profile.predictions.settled)}%)` : ''}.
                    </p>
                    <p className="ac-dim ac-small">Only you see this. Points count right calls and have no other use.</p>
                  </Section>
                ) : null}
                {profile.achievements ? <Trophies held={profile.achievements} own={own} /> : null}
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

function friendCount(n: number): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'friend' : 'friends'}`;
}
