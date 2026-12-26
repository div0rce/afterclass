// apps/web — the arcade (served on the platform root host only): this week's game on its stage, today's
// game in its own band, and one shelf of covers for the rest of the season. There is no map and
// nowhere to walk: it is a plain arcade. Everything shown comes from the game registry and its
// schedule, and only a playable game is ever a link.
import './platform.css';
import './rooms.css';
import './arcade.css';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { PixelTimelapse } from '@/components/pixel-timelapse';
import { ArcadeMotion } from './arcade-motion';
import { coverOf } from './covers';
import { DailyBandScene } from './daily-art';
import { arcade, type Lineup } from './games';
import { Countdown, DailyKey } from './landing-client';
import { LiveNow } from './live-client';
import { NextCard } from './next-card';
import { Rivalry } from './rivalry';
import { SlotLine } from './sponsor-line';

/** How far into its painting Quad's mural already is when the page opens. */
const HEAD_START_MS = 14_000;

function gameColor(cover: string): CSSProperties {
  const { color = '#1b2052', ink = '#fff' } = coverOf(cover) ?? {};
  return { '--game': color, '--game-ink': ink } as CSSProperties;
}

/** This week's game: its art fills the stage, and the one key plays it. */
function Hero({ game, now }: { readonly game: platform.ArcadeTop; readonly now: number }) {
  const { cover, name, tagline, when, url, opensAt } = game;
  const { Art, Wordmark, Stage } = coverOf(cover) ?? {};
  // Quad's art is its own living canvas, behind the card. Any other game stands its scene above the
  // card, whole; a game with no scene yet stands its cover there.
  const art = cover === 'quad' ? 'mural' : Stage ? 'stage' : 'cover';
  return (
    <section className="ac-hero" aria-labelledby="ac-hero-name" style={gameColor(cover)} data-art={art}>
      <div className="ac-hero-art" aria-hidden="true">
        {art === 'mural' ? <PixelTimelapse headStart={HEAD_START_MS} /> : Stage ? <Stage /> : Art ? <Art /> : null}
      </div>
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

<<<<<<< HEAD
=======
/** A game already out: one whose week is over, or a second game open beside the one on top. */
function OpenGame({ game, played }: { readonly game: ScheduledGame; readonly played: boolean }) {
  const when = !game.playable ? 'Ended' : played ? 'Still open' : isEarlyAccess(game) ? 'Early access' : 'Out now';
  return (
    <ShelfCover name={game.name} tagline={game.tagline} when={when} color={gameColor(game.id)} Art={COVERS[game.id]?.Art} href={game.playable ? game.url : undefined} />
  );
}

/** A week ahead: its game's cover, and the day it opens (its week number before launch is set). */
function Week({ week, isNext, now }: { readonly week: ComingWeek; readonly isNext: boolean; readonly now: number }) {
  const { game } = week;
  const name = game ? game.name : 'ENCORE';
  return (
    <ShelfCover
      name={name}
      tagline={game ? (week.rerun ? `${game.name} is back.` : game.tagline) : 'One of these comes back.'}
      when={week.startsAt ? <time dateTime={week.startsAt}>{formatRelease(week.startsAt)}</time> : `Week ${week.week}`}
      color={gameColor(game?.id)}
      Art={(game ? COVERS[game.id] : ENCORE)?.Art}
    >
      {isNext && week.startsAt ? (
        <p className="ac-next">
          <Countdown target={week.startsAt} serverNow={now} label={`${name} is out in`} />
        </p>
      ) : null}
    </ShelfCover>
  );
}

/** A seasonal game: its cover and its line. No day and no link until it can be played; then the way into its room. */
function Soon({ game }: { readonly game: SoonGame }) {
  return <ShelfCover name={game.name} tagline={game.tagline} when={game.when ?? 'Coming soon'} color={gameColor(game.id)} Art={COVERS[game.id]?.Art} href={game.href} />;
}

/** A game for later: its cover and its line. No day, no countdown, no link: nothing is promised. */
function Later({ game }: { readonly game: LaterGame }) {
  return <ShelfCover name={game.name} tagline={game.tagline} when="Later" color={{ '--game': game.color, '--game-ink': game.ink ?? '#fff' } as CSSProperties} Art={game.Art} />;
}

/** The most covers the shelf holds once the games for later are counted in. */
const SHELF_FULL = 8;

/**
 * How many of the games for later the shelf shows beside `season` covers of its own: enough to fill it
 * to eight, and one fewer when that would leave an odd count, so the shelf is always two full rows.
 */
export function laterCount(season: number, available: number): number {
  const room = Math.min(available, Math.max(0, SHELF_FULL - season));
  return room > 0 && (season + room) % 2 === 1 ? room - 1 : room;
}

>>>>>>> origin/claude/project-thread-5n32du
export function Landing({ lineup, now, daily = false }: { readonly lineup: Lineup; readonly now: number; /** The daily game is on: it is today's game, in its own band. */ readonly daily?: boolean }) {
  // The page as the server words it, the same answer the iPhone app draws (GET /api/v1/arcade).
  const { top, shelf } = arcade(lineup, now, daily);
  const quad = lineup.games.find((g) => g.id === 'quad' && g.playable);
  // Two rows at any width past a phone's: the shelf is as many covers across as half of them.
  const columns = Math.max(1, Math.ceil(shelf.length / 2));
  return (
    // Inside the Afterclass shell (app/(platform)/layout.tsx): the bar and tab bar come from there.
    <>
      <main className="ar-page" style={{ '--shelf': columns } as CSSProperties}>
        <p className="ac-motto">New game every week.</p>

        {/* Signed in: one "what next" card the server chose (ADR-0021), or nothing at all. */}
        {/* The game slot's line stands under the hero, so the card never repeats it. */}
        <NextCard quadUrl={quad?.url ?? null} quadOnTop={top?.cover === 'quad'} slotShown={Boolean(top)} />

        {top ? (
          <div className="ar-lead">
            <Hero game={top} now={now} />
            {/* The game slot: a labelled sponsor line, or one of ours (docs/SPONSORS.md). Room is kept for
                the line while it loads, so one of ours moves nothing under it when it arrives. */}
            <div className="ar-slot" data-look="live">
              <SlotLine slot="game" />
            </div>
          </div>
        ) : null}

        {daily ? (
          <Link className="ac-daily" href="/daily" aria-label="Today's Daily">
            <DailyBandScene />
            <span className="ac-daily-name">Daily</span>
            <DailyKey />
          </Link>
        ) : null}

        <ol className="ac-shelf" aria-label="This season's games">
          {shelf.map((game) => (
            <ShelfCover key={game.key} game={game} now={now} />
          ))}
        </ol>
        {/* Keyed by what is shown, so a cover that arrives when a week turns over is given turns too. */}
        <ArcadeMotion key={[top?.key, ...shelf.map((game) => game.key)].join()} />
      </main>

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
