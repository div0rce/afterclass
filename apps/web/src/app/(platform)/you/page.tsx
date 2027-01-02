'use client';

// You: your profile as everybody sees it, with your keys on it, then your streak and the deals you hold.
// The rooms that used to be a wall of keys here stand in the dorm now (platform/room-doors.ts). A visitor
// has no room yet, so they get the same doors as a list, with a way in; one that needs an account asks.
import type { ReactElement } from 'react';
import Link from 'next/link';
import { DoorList } from '@/platform/room-places';
import { Sprite } from '@/platform/pixels';
import { usePlayer } from '@/platform/player';
import { ProfilePage } from '@/platform/profile-page';
import { ROOMS } from '@/platform/rooms';
import { MyCoupons } from '@/platform/sponsor-line';
import { StreakCard } from '@/platform/streak';
import { SignInLink, roomStyle } from '@/platform/ui';

function Visitor(): ReactElement {
  return (
    <div className="ac-room ac-hub" style={roomStyle('you')}>
      <title>You · Afterclass</title>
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
      <nav aria-label="What's here">
        <DoorList on={{}} />
      </nav>
      <Small />
    </div>
  );
}

const Small = (): ReactElement => (
  <p className="ac-hub-legal ac-dim ac-small">
    <Link href={ROOMS.ambassadors.href}>Ambassadors</Link>
    <Link href={ROOMS.schools.href}>Add your campus</Link>
  </p>
);

export default function YouPage(): ReactElement | null {
  const { player } = usePlayer();
  if (player === undefined) return null;
  if (player === null) return <Visitor />;
  return (
    // Keyed by whose it is: an edit not saved yet never follows another account that signs in here.
    <ProfilePage key={player.card.handle} handle={player.card.handle} title="You">
      <StreakCard />
      <MyCoupons />
      <Small />
    </ProfilePage>
  );
}
