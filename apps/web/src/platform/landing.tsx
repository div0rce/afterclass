// apps/web — the arcade (served on the platform root host only): this week's game on its stage, today's
// game in its own band, and one shelf of covers for the rest of the season. There is no map and
// nowhere to walk: it is a plain arcade. Everything shown comes from the game registry and its
// schedule, and only a playable game is ever a link.
import './platform.css';
import './rooms.css';
import './arcade.css';
import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { LATER_GAMES } from '@quad/config';
import { PixelTimelapse } from '@/components/pixel-timelapse';
import { ArcadeShelf } from './arcade-shelf';
import { coverOf } from './covers';
import { PlayHere } from './daily-here';
import { DailyBandScene } from './daily-art';
import { arcade, type Lineup } from './games';
import { Countdown, DailyKey } from './landing-client';
import { LiveNow } from './live-client';
import { NextCard, NextProvider, StagePlaces } from './next-card';
import { Rivalry } from './rivalry';
import { SlotLine } from './sponsor-line';
import { StageHost } from './stage-host';
import { TopPlayed } from './top-played';
import { WhatsOnArt } from './club-art';

function gameColor(cover: string): CSSProperties {
  const { color = '#1b2052', ink = '#fff' } = coverOf(cover) ?? {};
  return { '--game': color, '--game-ink': ink } as CSSProperties;
}

/** This week's game: its art fills the stage, the one key plays it, and `host` is who stands on it. */
function Hero({ game, now, host }: { readonly game: platform.ArcadeTop; readonly now: number; /** The character on the stage (stage-host.tsx). */ readonly host?: ReactNode }) {
  const { cover, name, tagline, when, url, opensAt } = game;
  const { Art, Wordmark, Stage } = coverOf(cover) ?? {};
  // Quad's art is its own living canvas, behind the card. Any other game stands its scene above the
  // card, whole; a game with no scene yet stands its cover there. The character stands on the card's
  // edge beside it, and what they say opens a row between the art and the card.
  const art = cover === 'quad' ? 'mural' : Stage ? 'stage' : 'cover';
  return (
    <section className="ac-hero" aria-labelledby="ac-hero-name" style={gameColor(cover)} data-art={art} data-host={host ? '' : undefined}>
      <div className="ac-hero-art" aria-hidden="true">
        {art === 'mural' ? <PixelTimelapse /> : Stage ? <Stage /> : Art ? <Art /> : null}
      </div>
      {host}
      <div className="ac-hero-card">
        {when ? <p className="ar-early">{when}</p> : null}
        <h2 id="ac-hero-name" className="ac-hero-name" style={{ '--chars': name.length } as CSSProperties}>
          {Wordmark ? <span className="ac-sr">{name}</span> : name}
          {Wordmark ? <Wordmark /> : null}
        </h2>
        <p className="ac-hero-tagline">{tagline}</p>
        {url ? (
          <>
            <a href={url} className="ac-play">
              Play now
            </a>
            <LiveNow gameId={cover} className="ac-live ac-live--hero" />
          </>
        ) : opensAt ? (
          <p className="ac-hero-soon">
            Starts in <Countdown target={opensAt} serverNow={now} label={`${name} starts in`} />
          </p>
        ) : null}
      </div>
    </section>
  );
}

/** One cover on the shelf: the art, one line that says where the game stands, and its tagline. */
function ShelfCover({ game, now }: { readonly game: platform.ArcadeCover; readonly now: number }) {
  const { cover, name, tagline, when, url, startsAt, opensAt } = game;
  const Art = coverOf(cover)?.Art;
  if (!Art) return null; // a game without cover art is not ready to be shown
  return (
    <li className="ac-game" style={gameColor(cover)}>
      {/* Only a game that can be played is a link. */}
      {url ? (
        <a href={url} className="ac-cover" aria-label={`Play ${name}`}>
          <Art />
        </a>
      ) : (
        <div className="ac-cover">
          <Art />
        </div>
      )}
      <h3 className="ac-sr">{name}</h3>
      <p className="ac-when">{startsAt ? <time dateTime={startsAt}>{when}</time> : when}</p>
      <p className="ac-tagline">{tagline}</p>
      {opensAt ? (
        <p className="ac-next">
          <Countdown target={opensAt} serverNow={now} label={`${name} is out in`} />
        </p>
      ) : null}
    </li>
  );
}

export function Landing({ lineup, now, daily = false, top: topPlayed = false, whatsOn = false, returning = false }: { readonly lineup: Lineup; readonly now: number; /** The daily game is on: it is today's game, in its own band. */ readonly daily?: boolean; /** Top played this week is on (docs/CLUBS.md). */ readonly top?: boolean; /** What's on has a page to go to. */ readonly whatsOn?: boolean; /** The request came with a session: a player is likely on their way in, so the stage keeps their place (on-stage.ts). */ readonly returning?: boolean }) {
  // The page as the server words it, the same answer the iPhone app draws (GET /api/v1/arcade).
  const { top, shelf } = arcade(lineup, now, daily);
  const quad = lineup.games.find((g) => g.id === 'quad' && g.playable);
  const drawn = (game: platform.ArcadeCover) => <ShelfCover key={game.key} game={game} now={now} />;
  return (
    // Inside the Afterclass shell (app/(platform)/layout.tsx): the bar and tab bar come from there.
    <>
      <main className="ar-page">
        <p className="ac-motto">New game every week.</p>

        {/* Signed in: one thing the server chose to say this visit (ADR-0021), or nothing at all. The
            player's character says it from the stage, where they stand always (ADR-0066); NextCard is
            only what cannot be said from there. */}
        <NextProvider quadUrl={quad?.url ?? null} quadOnTop={top?.cover === 'quad'} stage={Boolean(top)} hint={returning}>
          <NextCard />

          {top ? (
            <div className="ar-lead">
              <Hero game={top} now={now} host={<StageHost />} />
              <StagePlaces />
              {/* The game slot: a labelled sponsor line, or one of ours (docs/SPONSORS.md). Room is kept for
                  the line while it loads, so one of ours moves nothing under it when it arrives. */}
              <div className="ar-slot" data-look="live">
                <SlotLine slot="game" />
              </div>
            </div>
          ) : null}
        </NextProvider>

        {daily ? (
          <PlayHere className="ac-daily" aria-label="Today's Daily">
            <DailyBandScene />
            <span className="ac-daily-name">Daily</span>
            <DailyKey />
          </PlayHere>
        ) : null}

        <ArcadeShelf
          season={shelf.filter((game) => game.when !== 'Later').map(drawn)}
          later={LATER_GAMES.map((g) => drawn({ key: g.id, cover: g.id, name: g.name, tagline: g.tagline, when: 'Later' }))}
          shown={[top?.key, ...shelf.map((game) => game.key)].join()}
        />
      </main>

      {/* Only once enough of the campus played enough games: the server says (GET /api/v1/arcade/top). */}
      {topPlayed ? <TopPlayed urls={Object.fromEntries([...(top?.url ? [[top.cover, top.url]] : []), ...shelf.flatMap((g) => (g.url ? [[g.cover, g.url]] : [])), ...(daily ? [['daily', '/daily']] : [])])} /> : null}

      {whatsOn ? (
        <Link className="ar-whats-on" href="/whats-on">
          <WhatsOnArt />
          <span>What&apos;s on</span>
        </Link>
      ) : null}

      {/* Only when two or more campuses played this week (GET /api/v1/rivalry). */}
      <Rivalry />

      {/* For students whose school is not here yet: after the games, never ahead of them. */}
      <aside className="ac-campus" aria-label="Your school">
        <p>
          <strong>Don&apos;t see your school?</strong> Ask for it. Every student who asks is counted.
        </p>
        <Link className="ac-btn ac-btn--small ac-btn--paper" href="/schools">
          Bring Afterclass to your campus
        </Link>
      </aside>
    </>
  );
}
