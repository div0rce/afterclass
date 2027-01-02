'use client';
// apps/web — who a player is, as one card (docs/PROFILES.md §5): their room across the top, their face over
// its edge, their name with their crew and what they have won, and a figure for each game they play. The
// same card stands on You and at /u/<handle>, so a player sees of themselves what others see. Nothing on
// it says who is here right now, and there is nowhere on it to write to anybody.
import './room.css';
import './profile-card.css';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import Link from 'next/link';
import type { platform, room as rules } from '@quad/core';
import { useApi } from './api';
import { Face, tileOf } from './character';
import { COVERS } from './covers';
import { Avatar, Pixels, Sprite, patternStyle, type SpriteName } from './pixels';
import { ROOMS, type RoomKey } from './rooms';
import { RoomPicture } from './room-scene';
import { dayLabel, inkOn, monthOf, seg } from './social';

/** A profile's own color: its banner's when it flies one, otherwise the color its character stands on. */
export function accentOf(profile: platform.PlayerProfile): string {
  const fromBanner = profile.banner?.type === 'pattern' ? profile.banner.colors[0] : undefined;
  return fromBanner ?? tileOf(profile.card.look);
}

/** The medal a badge wears, by the part of Afterclass it was won in. */
export const MEDALS: Readonly<Record<string, SpriteName>> = { quad: 'pad', guild: 'banner', friend: 'heart', social: 'heart', invite: 'mail', event: 'flag', shop: 'ticket', room: 'bed', streak: 'flame', drop: 'flag' };
export const medalOf = (id: string): SpriteName => MEDALS[id.split('.')[0]!.replace(/s$/, '')] ?? 'star';

const count = (n: number): string => n.toLocaleString('en-US');

/** Across the top: a banner they wear; or their room, for whoever may come in; or their color with their face writ large. */
function Top({ profile, accent }: { readonly profile: platform.PlayerProfile; readonly accent: string }): ReactElement {
  const { banner, card } = profile;
  const shot = useApi<rules.RoomShot>(banner || profile.limited ? null : `/api/v1/rooms/${seg(card.handle)}/picture`).data;
  if (banner?.type === 'pixels') {
    return (
      <div className="pc-top" style={{ background: banner.palette[0] ?? '#141838' }}>
        <Pixels art={banner} cover />
      </div>
    );
  }
  if (banner?.type === 'pattern') return <div className="pc-top" style={patternStyle(banner)} />;
  if (shot) {
    return (
      <div className="pc-top">
        <RoomPicture room={{ ...shot.room, sky: shot.sky, owner: card }} people={[]} hall={shot.hall} close={1.5} />
      </div>
    );
  }
  return (
    <div className="pc-top pc-top--face" style={{ background: accent, color: inkOn(accent) }}>
      <Face look={card.look} />
    </div>
  );
}

function Mark({ icon, tone, says }: { readonly icon: SpriteName; readonly tone: string; readonly says: string }): ReactElement {
  return (
    <li style={{ background: tone, color: inkOn(tone) }} title={says}>
      <Sprite name={icon} size={16} />
      <span className="ac-sr">{says}</span>
    </li>
  );
}

/** What they have won and what they are, as small medals: the newest first. */
function Marks({ profile }: { readonly profile: platform.PlayerProfile }): ReactElement | null {
  const held = profile.achievements?.recent ?? [];
  const some = held.length > 0 || profile.ambassador || profile.plus || profile.prestige?.rank;
  if (!some) return null;
  return (
    <ul className="pc-marks" aria-label="Badges">
      {profile.ambassador ? <Mark icon="crown" tone="#3ddc84" says={`Campus ambassador, ${profile.ambassador.term}`} /> : null}
      {profile.plus ? <Mark icon="plus" tone="#a98bff" says="Afterclass+" /> : null}
      {profile.prestige?.rank ? <Mark icon="trophy" tone="#ffb35c" says={`${profile.prestige.rank}, earned by spending tickets`} /> : null}
      {held.slice(0, 5).map((a) => (
        <Mark key={a.id} icon={medalOf(a.id)} tone="#ffd635" says={a.name} />
      ))}
    </ul>
  );
}

/** One game: its cover, when it was last played, and the figure that says most. A press opens the rest of them. */
function Played({ game, mine }: { readonly game: platform.ProfileGame; readonly mine?: platform.ProfileGame | undefined }): ReactElement {
  const cover = COVERS[game.gameId];
  const [stat, ...rest] = game.stats;
  const yours = (label: string): string | undefined => mine?.stats.find((s) => s.label === label)?.value;
  const you = stat ? yours(stat.label) : undefined;
  const row = (
    <>
      <span className="pc-cover" style={{ background: cover?.color ?? ROOMS[game.gameId as RoomKey]?.color ?? '#f7f4ea' }}>
        {cover ? <cover.Art /> : <Sprite name={game.gameId === 'daily' ? 'clock' : 'pad'} size={24} />}
      </span>
      <span className="pc-game-name">
        <b>{game.name}</b>
        <span className="pc-dim">{game.lastPlayed ? `Last played ${dayLabel(game.lastPlayed)}` : `Since ${dayLabel(game.firstPlayed)}`}</span>
      </span>
      <span className="pc-game-n">
        <b>{stat ? stat.value : count(game.daysPlayed)}</b>
        <span className="pc-dim">{stat ? stat.label : game.daysPlayed === 1 ? 'day' : 'days'}</span>
        {you ? <span className="pc-dim">You: {you}</span> : null}
      </span>
    </>
  );
  if (rest.length === 0) return <li className="pc-game">{row}</li>;
  return (
    <li>
      <details className="pc-more">
        <summary className="pc-game">{row}</summary>
        <dl>
          {rest.map((s) => (
            <div key={s.label}>
              <dt className="pc-dim">{s.label}</dt>
              <dd>
                {s.color ? <span className="pc-swatch" style={{ background: s.color }} aria-hidden="true" /> : null}
                {s.value}
                {yours(s.label) ? <span className="pc-dim"> You: {yours(s.label)}</span> : null}
              </dd>
            </div>
          ))}
          <div>
            <dt className="pc-dim">Days played</dt>
            <dd>{count(game.daysPlayed)}</dd>
          </div>
        </dl>
      </details>
    </li>
  );
}

export interface ProfileCardProps {
  readonly profile: platform.PlayerProfile;
  /** The color the page is in. */
  readonly accent: string;
  /** The cut of the card, from Afterclass+. */
  readonly cut?: string | undefined;
  /** Your own numbers, to set beside another player's. */
  readonly mine?: platform.PlayerProfile | null | undefined;
  /** On the banner's corner: the gear on your own, the menu on anyone else's. */
  readonly corner?: ReactNode;
  /** What can be done here, in a row under the name. */
  readonly keys?: ReactNode;
  /** Opens under the keys: the tray of colors. */
  readonly tray?: ReactNode;
  /** The face is the key to the character maker. */
  readonly own?: boolean;
  /** Nobody has made this face yet: the key says so. */
  readonly unmade?: boolean;
}

export function ProfileCard({ profile, accent, cut, mine, corner, keys, tray, own = false, unmade = false }: ProfileCardProps): ReactElement {
  const { card } = profile;
  const name = card.displayName ?? `@${card.handle}`;
  const face = <Avatar card={card} size={96} />;
  const held = profile.achievements;
  const prestige = profile.prestige && 'spent' in profile.prestige ? profile.prestige : null;
  const calls = own ? profile.predictions : undefined;
  return (
    <article className="pc" {...(cut ? { 'data-card': cut } : {})} style={{ '--pc': accent, '--pc-ink': inkOn(accent) } as CSSProperties}>
      <Top profile={profile} accent={accent} />
      {corner ? <div className="pc-corner">{corner}</div> : null}
      <div className="pc-head">
        {own ? (
          <Link className="pc-face" href="/character" aria-label="Style your character">
            {face}
            {unmade ? <span className="pc-new">Make it you</span> : <Sprite name="pencil" size={16} className="pc-pen" />}
          </Link>
        ) : (
          <span className="pc-face">{face}</span>
        )}
        <Marks profile={profile} />
      </div>
      <div className="pc-id">
        <h1>{name}</h1>
        <p className="pc-sub">
          {card.displayName ? <span>@{card.handle}</span> : null}
          {card.title ? <span className="pc-title">{card.title}</span> : null}
          {profile.guild ? (
            <Link className="pc-crew" href={`/guilds/${seg(profile.guild.slug)}`} aria-label={`Crew: ${profile.guild.name}`}>
              <Sprite name="banner" size={12} /> {profile.guild.tag ?? profile.guild.name}
            </Link>
          ) : card.guildTag ? (
            <span className="pc-crew">
              <Sprite name="banner" size={12} /> {card.guildTag}
            </span>
          ) : null}
        </p>
      </div>
      {keys ? <div className="pc-keys">{keys}</div> : null}
      {tray}
      {profile.limited ? (
        <p className="pc-box pc-shut">
          <Sprite name="lock" size={16} /> The rest is for friends.
        </p>
      ) : (
        <>
          {profile.bio || profile.university || profile.joinedAt || profile.instagram ? <section className="pc-box" aria-label="About">
            {profile.bio ? <p className="pc-bio">{profile.bio}</p> : null}
            <ul className="pc-facts">
              {profile.university ? <li>{profile.university}</li> : null}
              {profile.joinedAt ? <li>Here since {monthOf(profile.joinedAt)}</li> : null}
              {profile.instagram ? (
                <li>
                  <a href={`https://www.instagram.com/${profile.instagram}/`} target="_blank" rel="noopener noreferrer nofollow">
                    Instagram @{profile.instagram}
                  </a>
                </li>
              ) : null}
            </ul>
          </section> : null}
          <dl className="pc-nums">
            {profile.friends !== undefined ? <Num name={profile.friends === 1 ? 'Friend' : 'Friends'} href={own ? '/friends' : undefined}>{count(profile.friends)}</Num> : null}
            {held ? <Num name="Badges" href={own ? '/achievements' : undefined}>{held.unlocked}<small>/{held.total}</small></Num> : null}
            {held ? <Num name="Points">{count(held.points)}</Num> : null}
            {prestige ? <Num name={prestige.next ? `To ${prestige.next.name}` : 'Tickets spent'} locked>{count(prestige.spent)}{prestige.next ? <small>/{count(prestige.next.spent)}</small> : null}</Num> : null}
            {calls ? <Num name="RPS calls" locked>{calls.correct}<small>/{calls.settled}</small></Num> : null}
          </dl>
          <section className="pc-box" aria-label="Games">
            {profile.games && profile.games.length > 0 ? (
              <ul className="pc-games">
                {profile.games.map((g) => (
                  <Played key={g.gameId} game={g} mine={mine?.games?.find((m) => m.gameId === g.gameId)} />
                ))}
              </ul>
            ) : (
              <p className="pc-dim">{own ? <Link href="/arcade">Play something and it lands here</Link> : 'No games yet.'}</p>
            )}
          </section>
        </>
      )}
    </article>
  );
}

/** One figure and its name. A locked one is sent to its owner only, and a reader of the screen is told so. */
function Num({ name, href, locked = false, children }: { readonly name: string; readonly href?: string | undefined; readonly locked?: boolean; readonly children: ReactNode }): ReactElement {
  return (
    <div data-private={locked ? 'true' : undefined}>
      <dt>
        {locked ? (
          <>
            <Sprite name="lock" size={12} />
            <span className="ac-sr">Only you see this. </span>
          </>
        ) : null}
        {href ? <Link href={href}>{name}</Link> : name}
      </dt>
      <dd>{children}</dd>
    </div>
  );
}
