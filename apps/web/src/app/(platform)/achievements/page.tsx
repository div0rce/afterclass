'use client';

// Achievements: everything you can unlock, how far along you are, and what each one pays. The
// server decides what is unlocked; a secret arrives here as a blank until it is yours.
import type { ReactElement } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import '@/platform/achievements.css';
import { useApi } from '@/platform/api';
import { ItemArt, Sprite, type SpriteName } from '@/platform/pixels';
import { usePlayer } from '@/platform/player';
import { Gate, Room, Section, Tickets } from '@/platform/ui';

// The medal each group wears. A group this page has not met yet gets the star.
const MEDALS: Readonly<Record<string, SpriteName>> = { quad: 'pad', social: 'heart', invites: 'mail', shop: 'ticket', events: 'flag', platform: 'star' };

// Where a group's achievements are earned. A group this page has not met yet leads to the arcade.
const PLACES: Readonly<Record<string, { readonly label: string; readonly href: string }>> = {
  social: { label: 'Friends', href: '/friends' },
  invites: { label: 'Invite', href: '/invite' },
  shop: { label: 'Shop', href: '/shop' },
  events: { label: 'Events', href: '/events' },
};
const ARCADE = { label: 'Play', href: '/arcade' };

const count = (n: number): string => n.toLocaleString('en-US');

function share(holders: number, players: number): string {
  const percent = Math.round((holders / players) * 100);
  return percent < 1 ? 'under 1%' : `${percent}%`;
}

function Tile({ entry, players }: { readonly entry: platform.AchievementEntry; readonly players: number }): ReactElement {
  if (entry.secret) {
    return (
      <li className="ac-card av-tile av-tile--secret">
        <span className="av-medal">
          <Sprite name="lock" size={30} />
        </span>
        <div className="av-text">
          <h3>Secret</h3>
          <p className="ac-dim ac-small">Keep playing to find out what this is.</p>
        </div>
      </li>
    );
  }
  const done = entry.unlockedAt !== undefined;
  return (
    <li className={done ? 'ac-card av-tile av-tile--done' : 'ac-card av-tile'}>
      <span className="av-medal">
        <Sprite name={MEDALS[entry.group] ?? 'star'} size={30} />
        {done ? (
          <span className="av-check">
            <Sprite name="check" size={12} />
          </span>
        ) : null}
      </span>
      <div className="av-text">
        <h3>
          {entry.name}
          {done ? <span className="ac-sr"> (unlocked)</span> : null}
        </h3>
        {entry.description ? <p className="ac-small">{entry.description}</p> : null}
        <p className="av-reward">
          {entry.tickets ? <Tickets amount={entry.tickets} sign /> : null}
          {entry.points ? <span>{`${count(entry.points)} points`}</span> : null}
          {entry.item ? (
            <span className="av-item">
              {entry.item.art ? (
                <span className="av-item-art">
                  <ItemArt art={entry.item.art} />
                </span>
              ) : null}
              {entry.item.name ?? 'A collectible'}
            </span>
          ) : null}
        </p>
        {entry.unlockedAt ? (
          <p className="ac-dim ac-small">
            {'Unlocked '}
            <time dateTime={entry.unlockedAt}>{new Date(entry.unlockedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</time>
            {entry.holders ? ` · held by ${share(entry.holders, players)} of players` : null}
          </p>
        ) : entry.progress ? (
          <div className="av-progress">
            <progress max={entry.progress.need} value={entry.progress.have} aria-label={`${entry.name}: progress`} />
            <span className="ac-small">{`${count(entry.progress.have)} / ${count(entry.progress.need)}`}</span>
          </div>
        ) : null}
      </div>
    </li>
  );
}

export default function AchievementsPage(): ReactElement {
  const { player } = usePlayer();
  const { data, error } = useApi<platform.AchievementsResponse>(player ? '/api/v1/achievements' : null);
  return (
    <Room
      room="achievements"
      lede="Play, make friends and bring people in. Every unlock pays tickets once."
      aside={
        // Its place is kept while it loads, so the title never moves.
        player !== null && !error ? (
          <dl className="av-totals" aria-busy={!data}>
            <div>
              <dt>Points</dt>
              <dd>{data ? count(data.points) : '–'}</dd>
            </div>
            <div>
              <dt>Unlocked</dt>
              <dd>{data ? `${data.unlocked} of ${data.total}` : '–'}</dd>
            </div>
          </dl>
        ) : null
      }
    >
      <Gate loading={player === undefined || (player !== null && data === undefined)} error={error} signedOut={player === null}>
        {data?.groups.map((group) => {
          const entries = data.achievements.filter((a) => a.group === group.id);
          if (entries.length === 0) return null;
          const place = PLACES[group.id] ?? ARCADE;
          return (
            <Section key={group.id} title={group.name} action={
                <span className="av-go">
                  <span className="ac-dim ac-small">{`${entries.filter((a) => a.unlockedAt).length} of ${entries.length}`}</span>
                  <Link className="ac-btn ac-btn--small" href={place.href} aria-label={`${group.name}: ${place.label}`}>
                    {place.label}
                  </Link>
                </span>
              }
            >
              <ul className="ac-grid av-grid">
                {entries.map((entry) => (
                  <Tile key={entry.id} entry={entry} players={data.players} />
                ))}
              </ul>
            </Section>
          );
        })}
      </Gate>
    </Room>
  );
}
