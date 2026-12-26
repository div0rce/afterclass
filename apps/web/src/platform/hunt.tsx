'use client';

// apps/web — The Hunt at /hunt and the season at /drops (docs/DROPS.md §9 and §11). Art first
// (docs/DESIGN.md): the street is the page. Every spot is a plinth with its item on it, in colour once
// found and a shape to find until then, with the place under it as the hint; the set's bonus stands at
// the end. There is nothing to press here: a spot is claimed by going to it. Below the street, the
// crews by their finds while a hunt is on, and the stored result once its week is settled.
import './hunt.css';
import type { ReactElement } from 'react';
import Link from 'next/link';
import type { drops } from '@quad/core';
import { useApi } from './api';
import { ItemArt } from './pixels';
import { usePlayer } from './player';
import { Notice, SignInLink, roomStyle } from './ui';

// A season's days are the campus's: a hunt that opens Monday at midnight there opens Monday on every
// phone, whatever clock the phone is on. A zone the browser does not know falls back to its own.
function fmt(zone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  try {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone: zone });
  } catch {
    return new Intl.DateTimeFormat('en-US', options);
  }
}

/** The days a season runs on the campus clock, as its stamp: "FEB 15 – FEB 19". The end is its last moment, so a close at midnight reads as the day before. */
export function span(startsAt: string, endsAt: string, zone: string): string {
  const day = fmt(zone, { month: 'short', day: 'numeric' });
  return `${day.format(new Date(startsAt))} \u2013 ${day.format(new Date(Date.parse(endsAt) - 1))}`.toUpperCase();
}

/** How much of the set the viewer holds, for the stamp. Nothing signed out: there is no "you" to count. */
export function foundStamp(season: Pick<drops.SeasonSet, 'spots'>, signedIn: boolean): string {
  return signedIn && season.spots.length > 0 ? `${season.spots.filter((s) => s.found).length} of ${season.spots.length}` : '';
}

/** The one line under the street. */
export function seasonLine(season: Pick<drops.SeasonSet, 'spots' | 'bonus' | 'startsAt' | 'hunt'> & { readonly state: drops.DropState }, signedIn: boolean, campus: string, zone: string): string {
  if (season.bonus.earned) return 'You found them all. The set is in your locker.';
  if (season.state === 'upcoming') return `Opens ${fmt(zone, { weekday: 'long', month: 'short', day: 'numeric' }).format(new Date(season.startsAt))}.`;
  if (season.state === 'ended') return season.hunt ? 'This hunt is over.' : 'This season is over.';
  if (season.spots.length === 0) return 'The spots go up soon.';
  if (!signedIn) return `Sign in with your ${campus} email, then go find them.`;
  return 'Go to a spot. Tap or scan what you find there.';
}

/** The settled week in three lines, each a stored count. */
export function resultLines(result: drops.HuntResult): readonly string[] {
  if (result.finders === 0) return ['Nobody found one this week.'];
  const lines = [`${result.finders.toLocaleString('en-US')} ${result.finders === 1 ? 'player' : 'players'} found a spot.`];
  if (result.fullSets > 0) lines.push(`${result.fullSets.toLocaleString('en-US')} found them all.`);
  if (result.topCrew) lines.push(`${result.topCrew.name} found the most: ${result.topCrew.finds.toLocaleString('en-US')}.`);
  return lines;
}

/** Where the season's one key leads. A visitor to a season still to finish gets the sign-in key instead. */
export function wayOn(season: { readonly state: drops.DropState; readonly bonus: { readonly earned: boolean } }, signedIn: boolean): { readonly label: string; readonly href: string } | null {
  if (season.bonus.earned) return { label: 'Open locker', href: '/locker' };
  if (signedIn && season.state === 'live') return { label: 'Your crew', href: '/guilds' };
  return signedIn || season.state === 'ended' ? { label: 'See what’s on', href: '/arcade' } : null;
}

function Plinth({ item, found, label, bonus = false }: { readonly item: drops.DropItem | null; readonly found: boolean; readonly label: string; readonly bonus?: boolean }): ReactElement {
  return (
    <li className="hunt-spot" data-found={found} data-bonus={bonus}>
      <div className="hunt-plinth">
        {item ? (
          <span className="hunt-item">
            <ItemArt art={item.art} label={found ? item.name : `${item.name}, not found yet`} />
          </span>
        ) : (
          <span className="hunt-none" aria-hidden="true">
            ?
          </span>
        )}
      </div>
      <p className="hunt-place">{label}</p>
    </li>
  );
}

/** While the answer is on its way: the street with nothing on it yet. */
function Waiting(): ReactElement {
  return (
    <section className="hunt-stage" data-state="loading" aria-busy="true">
      <p className="ac-loading" role="status">
        Loading…
      </p>
      <ol className="hunt-street" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <li key={i} className="hunt-spot" data-found="false">
            <div className="hunt-plinth" />
          </li>
        ))}
      </ol>
    </section>
  );
}

export function SeasonRoom({ hunt }: { readonly hunt: boolean }): ReactElement {
  const { player } = usePlayer();
  // A visitor's link may name a campus (?campus=rutgers); the server decides whether it is one.
  const campus = typeof window === 'undefined' ? '' : (new URLSearchParams(window.location.search).get('campus') ?? '');
  const base = hunt ? '/api/v1/hunt' : '/api/v1/drops/season';
  const loaded = useApi<drops.SeasonResponse>(player === undefined ? null : `${base}${!player && /^[a-z0-9-]{1,40}$/i.test(campus) ? `?campus=${campus.toLowerCase()}` : ''}`);
  const data = loaded.data;
  const season = data?.season ?? null;
  const title = hunt ? 'The Hunt' : 'Drops';
  const way = data && season ? wayOn(season, data.signedIn) : null;

  return (
    <div className="ac-room hunt" style={roomStyle(hunt ? 'hunt' : 'drop')}>
      <title>{`${season?.name ?? title} · Afterclass`}</title>
      {loaded.error ? (
        <section className="hunt-stage" data-state="none">
          <h1 className="hunt-name">{title}</h1>
          <Notice tone="bad">{loaded.error}</Notice>
          <button type="button" className="hunt-key" onClick={loaded.reload}>
            Try again
          </button>
        </section>
      ) : !data ? (
        <Waiting />
      ) : !season ? (
        <section className="hunt-stage" data-state="none">
          <ol className="hunt-street">
            <Plinth item={null} found={false} label="" />
          </ol>
          <h1 className="hunt-name">{hunt ? 'No hunt this week' : 'No drops right now'}</h1>
          <p className="hunt-line">{data.signedIn || data.campus ? 'The next one shows up here.' : 'Sign in to see your campus.'}</p>
          {data.signedIn || data.campus ? (
            <Link className="hunt-key" href="/arcade">
              See what&apos;s on
            </Link>
          ) : (
            <SignInLink className="hunt-key" />
          )}
        </section>
      ) : (
        <>
          <section className="hunt-stage" data-state={season.bonus.earned ? 'done' : season.state}>
            <p className="hunt-stamp">
              {span(season.startsAt, season.endsAt, data.zone)}
              {foundStamp(season, data.signedIn) ? <span>{foundStamp(season, data.signedIn)}</span> : null}
            </p>
            <h1 className="hunt-name">{season.name}</h1>
            <ol className="hunt-street">
              {season.spots.map((spot, i) => (
                <Plinth key={i} item={spot.item} found={spot.found} label={spot.place} />
              ))}
              <Plinth item={season.bonus.item} found={season.bonus.earned} label="All of them" bonus />
            </ol>
            <p className="hunt-line" role="status">
              {seasonLine(season, data.signedIn, data.campus, data.zone)}
            </p>
            {!data.signedIn && season.state !== 'ended' ? <SignInLink className="hunt-key" /> : null}
            {way ? (
              <Link className="hunt-key" href={way.href}>
                {way.label}
              </Link>
            ) : null}
          </section>
          {data.result ? (
            <section className="hunt-result" aria-label="How the week ended">
              <p className="hunt-result-n">{data.result.finds.toLocaleString('en-US')}</p>
              <h2 className="hunt-result-h">{data.result.finds === 1 ? 'find this week' : 'finds this week'}</h2>
              {resultLines(data.result).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </section>
          ) : null}
          {data.crews.length > 0 ? (
            <section className="hunt-crews" aria-label="Crews by finds">
              <h2 className="hunt-result-h">Crews</h2>
              <ol>
                {data.crews.map((crew) => (
                  <li key={crew.id} data-mine={crew.mine}>
                    {crew.tag ? <span className="hunt-tag">{crew.tag}</span> : null}
                    <span className="hunt-crew">{crew.name}</span>
                    <strong>{crew.finds.toLocaleString('en-US')}</strong>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
