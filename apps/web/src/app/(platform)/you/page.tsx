'use client';

// You: the one page that holds everything that is yours, and every room the tab bar has no space
// for. Your avatar in the bar opens it, so nothing on Afterclass is behind a menu. It is a wall of
// doors with names and no captions: you, your streak, four big doors, the rest as keys. Visitors
// get the same map with a way in; rooms that need an account ask for one when opened.
import type { ReactElement } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/platform/api';
import { Avatar, Sprite } from '@/platform/pixels';
import { usePlayer, type Player } from '@/platform/player';
import { ROOMS, type RoomKey } from '@/platform/rooms';
import { leaveHere } from '@/platform/app-install';
import { MyCoupons } from '@/platform/sponsor-line';
import { StreakCard } from '@/platform/streak';
import { SignInLink, roomStyle } from '@/platform/ui';

/** The four doors a player opens most: each a full thumb, in its room's color. */
const MAIN: readonly RoomKey[] = ['shop', 'locker', 'friends', 'scores'];

/** Every other room, as a key with its name. The drop page lists what is out now; a tag opens /d. */
const MORE: ReadonlyArray<readonly [RoomKey, string?]> = [
  ['daily'],
  ['rps'],
  ['drop', '/drops'],
  ['hunt'],
  ['guilds'],
  ['events'],
  ['achievements'],
  ['wrapped'],
  ['invite'],
  ['workshop'],
  ['market'],
  ['store'],
];

function Door({ room, href, big = false }: { readonly room: RoomKey; readonly href?: string | undefined; readonly big?: boolean }): ReactElement {
  return (
    <Link className={big ? 'ac-way ac-way--big' : 'ac-way'} href={href ?? ROOMS[room].href} style={roomStyle(room)}>
      <span className="ac-way-icon">
        <Sprite name={ROOMS[room].icon} size={big ? 24 : 20} />
      </span>
      <span className="ac-way-name">{href === '/drops' ? 'Drops' : ROOMS[room].label}</span>
    </Link>
  );
}

/** You: your face opens the character maker, your name your profile, and the gear sits beside them. */
function Card({ player }: { readonly player: Player }): ReactElement {
  const handle = player.card.handle;
  return (
    <header className="ac-hub-card">
      <Link className="ac-hub-style" href={ROOMS.character.href} aria-label="Style your character">
        <Avatar card={player.card} size={72} />
        {/* Nobody made this face yet: say so on the key. After that, a pencil is enough. */}
        {player.characterMade ? <Sprite name="pencil" size={16} className="ac-hub-pen" /> : <span className="ac-hub-pen ac-hub-pen--new">Make it you</span>}
      </Link>
      <Link className="ac-hub-me" href={`/u/${encodeURIComponent(handle)}`} aria-label={`Your profile, @${handle}`}>
        <div className="ac-hub-who">
          <h1>{player.card.displayName ?? `@${handle}`}</h1>
          {/* A player with no display name is already called by their handle: it is not said twice. */}
          {player.card.displayName || player.card.title ? (
            <p className="ac-dim">
              {player.card.displayName ? `@${handle}` : null}
              {player.card.title ? <span className="ac-hub-title"> {player.card.title}</span> : null}
            </p>
          ) : null}
        </div>
      </Link>
      <Link className="ac-hub-gear" href="/settings" aria-label="Settings" style={roomStyle('settings')}>
        <Sprite name="gear" size={20} />
      </Link>
    </header>
  );
}

function Visitor(): ReactElement {
  return (
    <header className="ac-hub-card">
      <div className="ac-hub-me">
        <span className="ac-hub-face">
          <Sprite name="person" size={40} />
        </span>
        <div className="ac-hub-who">
          <h1>Afterclass</h1>
          <p className="ac-dim">One account, every game.</p>
        </div>
      </div>
      <SignInLink className="ac-btn ac-btn--small ac-btn--paper" />
    </header>
  );
}

export default function YouPage(): ReactElement | null {
  const { player, refresh } = usePlayer();
  const router = useRouter();
  if (player === undefined) return null;

  async function signOut(): Promise<void> {
    await leaveHere();
    await api('POST', '/api/v1/auth/signout');
    await refresh();
    router.push('/');
  }

  return (
    <div className="ac-room ac-hub" style={roomStyle('you')}>
      <title>You · Afterclass</title>
      {player ? <Card player={player} /> : <Visitor />}
      {player ? <StreakCard /> : null}
      {player ? <MyCoupons /> : null}

      <nav className="ac-ways" aria-label="Your rooms">
        {MAIN.map((room) => (
          <Door key={room} room={room} big />
        ))}
        {MORE.map(([room, href]) => (
          <Door key={room} room={room} href={href} />
        ))}
        <Link className="ac-way ac-way--wide" href={ROOMS.plus.href} style={roomStyle('plus')}>
          <span className="ac-way-icon">
            <Sprite name={ROOMS.plus.icon} size={24} />
          </span>
          <span className="ac-way-name">{ROOMS.plus.label}</span>
        </Link>
      </nav>

      {player ? (
        <nav className="ac-card ac-hub-rows" aria-label="Your account">
          {player.role !== 'participant' ? (
            <Link href="/admin" style={roomStyle('admin')}>
              <Sprite name="shield" size={18} />
              Staff desk
            </Link>
          ) : null}
          <button type="button" className="ac-hub-out" onClick={() => void signOut()}>
            Sign out
          </button>
        </nav>
      ) : null}

      <p className="ac-hub-legal ac-dim ac-small">
        <Link href={ROOMS.ambassadors.href}>Ambassadors</Link>
        <Link href={ROOMS.schools.href}>Add your campus</Link>
      </p>
    </div>
  );
}
