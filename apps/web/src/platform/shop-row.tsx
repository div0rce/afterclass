'use client';
// apps/web — the row of counters across the top of every page of the shop (shop-counters.ts).
import './shop-row.css';
import { useEffect, useRef, type ReactElement } from 'react';
import Link from 'next/link';
import { Sprite } from './pixels';
import { usePlayer } from './player';
import { ROOMS, type RoomKey } from './rooms';
import { countersOpen } from './shop-counters';
import { roomStyle } from './ui';

export function ShopRow({ here }: { readonly here: RoomKey }): ReactElement {
  const { player } = usePlayer();
  const row = useRef<HTMLElement>(null);
  // The counter you are at is in sight, however narrow the phone.
  useEffect(() => {
    const at = row.current?.querySelector<HTMLElement>('[aria-current]');
    if (row.current && at) row.current.scrollLeft = at.offsetLeft - (row.current.clientWidth - at.offsetWidth) / 2;
  }, [here, player]);
  return (
    <nav ref={row} className="cn-row" aria-label="The shop's counters">
      {countersOpen({ market: player?.market === true }, here).map((c) => (
        <Link key={c.id} href={ROOMS[c.room].href} replace={c.room !== here} className="cn-key" style={roomStyle(c.room)} {...(c.room === here ? { 'aria-current': 'page' as const } : {})}>
          <Sprite name={ROOMS[c.room].icon} size={16} />
          {c.label}
        </Link>
      ))}
    </nav>
  );
}
