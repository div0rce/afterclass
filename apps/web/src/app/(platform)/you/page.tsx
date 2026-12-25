'use client';

// You: the one page that holds everything that is yours, and every room the tab bar has no space
// for. Your avatar in the bar opens it, so nothing on Afterclass is behind a menu. Visitors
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
import { Section, SignInLink, roomStyle } from '@/platform/ui';

const YOURS: ReadonlyArray<readonly [RoomKey, string]> = [
  ['shop', 'Spend your tickets'],
  ['scores', 'The boards of every game'],
  ['friends', 'The people you play with'],
  ['locker', 'What you own and wear'],
  ['achievements', 'Badges and points'],
  ['wrapped', 'Your semester in numbers'],
  ['invite', 'Your link and what it earned'],
  ['workshop', 'Make art for the shop'],
  ['market', 'Trade Workshop items for tickets'],
  ['plus', 'Monthly tickets, no ads'],
  ['store', 'The season, the pass and drops'],
];

const CAMPUS: ReadonlyArray<readonly [RoomKey, string]> = [
  ['guilds', 'Your crew'],
  ['events', 'This week'],
  ['ambassadors', 'Bring your campus here'],
  ['schools', 'Add your campus'],
];

function Tile({ room, note }: { readonly room: RoomKey; readonly note: string }): ReactElement {
  return (
    <Link className="ac-card ac-tile ac-hub-tile" href={ROOMS[room].href} style={roomStyle(room)}>
      <span className="ac-hub-icon">
        <Sprite name={ROOMS[room].icon} size={24} />
      </span>
      <span className="ac-tile-name">{ROOMS[room].label}</span>
      <span className="ac-dim ac-small">{note}</span>
    </Link>
  );
}

function Card({ player }: { readonly player: Player }): ReactElement {
  const handle = player.card.handle;
  return (
    <header className="ac-card ac-hub-card">
      <Avatar card={player.card} size={72} />
      <div className="ac-hub-who">
        <h1>{player.card.displayName ?? `@${handle}`}</h1>
        <p className="ac-dim">
          @{handle}
          {player.card.title ? <span className="ac-hub-title"> {player.card.title}</span> : null}
        </p>
      </div>
      <div className="ac-hub-actions">
        <Link className="ac-btn ac-btn--small" href={`/u/${encodeURIComponent(handle)}`}>
          View profile
        </Link>
        <Link className="ac-btn ac-btn--small ac-btn--quiet" href="/settings">
          Edit profile
        </Link>
      </div>
    </header>
  );
}

function Visitor(): ReactElement {
  return (
    <header className="ac-card ac-hub-card">
      <span className="ac-hub-face">
        <Sprite name="person" size={40} />
      </span>
      <div className="ac-hub-who">
        <h1>Join Afterclass</h1>
        <p className="ac-dim">One account, one wallet, every game.</p>
      </div>
      <div className="ac-hub-actions">
        <SignInLink className="ac-btn ac-btn--small ac-btn--paper" />
      </div>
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

      <Section title="Yours">
        <div className="ac-tiles ac-tiles--4">
          {YOURS.map(([room, note]) => (
            <Tile key={room} room={room} note={player ? note : 'Sign in to open'} />
          ))}
        </div>
      </Section>

      <Section title="Around campus">
        <div className="ac-tiles">
          {CAMPUS.map(([room, note]) => (
            <Tile key={room} room={room} note={note} />
          ))}
        </div>
      </Section>

      {player ? (
        <nav className="ac-card ac-hub-rows" aria-label="Your account">
          <Link href="/settings" style={roomStyle('settings')}>
            <Sprite name="gear" size={18} />
            Settings
          </Link>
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
        <Link href="/terms">Terms</Link>
        <Link href="/privacy">Privacy</Link>
      </p>
    </div>
  );
}
