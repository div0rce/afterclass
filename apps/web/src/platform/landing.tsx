// apps/web — the Afterclass homepage (served on the platform root host only): a signed-in player's "what
// next" card, the game that is out this week, then the season's covers. Everything shown comes from the
// game registry, and only a playable game is ever a link.
import './platform.css';
import './rooms.css';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import { PixelTimelapse } from '@/components/pixel-timelapse';
import { COVERS } from './covers';
import { isEarlyAccess, type Lineup, type ScheduledGame } from './games';
import { Countdown } from './landing-client';
import { LiveNow } from './live-client';
import { NextCard } from './next-card';
import { Rivalry } from './rivalry';
import { SlotLine } from './sponsor-line';

/** Afterclass launches at Rutgers, so release dates are shown in campus time. */
const CAMPUS_TZ = 'America/New_York';

/** "Dec 8" in campus time. */
export function formatRelease(iso: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: CAMPUS_TZ, month: 'short', day: 'numeric' }).format(new Date(iso));
}

/** How far into its painting Quad's mural already is when the page opens. */
const HEAD_START_MS = 14_000;

function gameColor(id: string): CSSProperties {
  const { color = '#1b2052', ink = '#fff' } = COVERS[id] ?? {};
  return { '--game': color, '--game-ink': ink } as CSSProperties;
}

function Hero({ game, now }: { readonly game: ScheduledGame; readonly now: number }) {
  const { Art, Wordmark } = COVERS[game.id] ?? {};
  return (
    <section className="ac-hero" aria-labelledby="ac-hero-name" style={gameColor(game.id)}>
      {/* Quad's art is its own living canvas; any other game shows its cover. */}
      <div className="ac-hero-art" aria-hidden="true">
        {game.id === 'quad' ? <PixelTimelapse headStart={HEAD_START_MS} /> : Art ? <Art /> : null}
      </div>
      <div className="ac-hero-card">
        <h2 id="ac-hero-name" className="ac-hero-name">
          {Wordmark ? <span className="ac-sr">{game.name}</span> : game.name}
          {Wordmark ? <Wordmark /> : null}
        </h2>
        <p className="ac-hero-tagline">{game.tagline}</p>
        {game.playable ? (
          <>
            <a href={game.url} className="ac-play">
              Play now
            </a>
            <LiveNow gameId={game.id} className="ac-live ac-live--hero" />
          </>
        ) : game.releaseAt ? (
          <p className="ac-hero-soon">
            Starts in <Countdown target={game.releaseAt} serverNow={now} label={`${game.name} starts in`} />
          </p>
        ) : null}
        {/* The game card's slot: a labelled sponsor line, or one of ours (docs/SPONSORS.md). */}
        <SlotLine slot="game" />
      </div>
    </section>
  );
}

/**
 * A shelf card's release line. Before launch is set there are no dates: the playable game says it is
 * in early access, the rest say which week of the lineup they are. Never "Out now" before launch.
 */
function whenLabel(game: ScheduledGame, released: boolean) {
  if (isEarlyAccess(game)) return 'Early access';
  if (game.playable) return 'Out now';
  if (game.status === 'archived') return 'Ended';
  if (game.releaseAt === null) return `Week ${game.week}`;
  return released ? 'Soon' : <time dateTime={game.releaseAt}>{formatRelease(game.releaseAt)}</time>;
}

function ShelfGame({ game, isNext, now }: { readonly game: ScheduledGame; readonly isNext: boolean; readonly now: number }) {
  const Art = COVERS[game.id]?.Art;
  if (!Art) return null; // a game without cover art is not ready to be shown
  const released = game.releaseAt !== null && Date.parse(game.releaseAt) <= now;
  return (
    <li className="ac-game" style={gameColor(game.id)}>
      {game.playable ? (
        <a href={game.url} className="ac-cover" aria-label={`Play ${game.name}`}>
          <Art />
        </a>
      ) : (
        <div className="ac-cover">
          <Art />
        </div>
      )}
      <h3 className="ac-sr">{game.name}</h3>
      <p className="ac-when">
        {whenLabel(game, released)}
      </p>
      <p className="ac-tagline">{game.tagline}</p>
      {game.playable && game.status === 'live' ? <LiveNow gameId={game.id} className="ac-live" /> : null}
      {isNext && game.releaseAt ? (
        <p className="ac-next">
          <Countdown target={game.releaseAt} serverNow={now} label={`${game.name} is out in`} />
        </p>
      ) : null}
    </li>
  );
}

export function Landing({ lineup, now, daily = false }: { readonly lineup: Lineup; readonly now: number; /** The daily game is on: link to it above the week's game. */ readonly daily?: boolean }) {
  const { featured, next, games } = lineup;
  const hero = featured ?? next;
  const quad = games.find((g) => g.id === 'quad' && g.playable);
  return (
    // Inside the Afterclass shell (app/(platform)/layout.tsx): the bar and tab bar come from there.
    <>
        <p className="ac-motto">New game every week.</p>

        {/* Signed in: one "what next" card the server chose (ADR-0021), or nothing at all. */}
        {/* The hero carries the game slot's sponsor line, so the card never repeats it. */}
        <NextCard quadUrl={quad?.url ?? null} slotShown={Boolean(hero)} />

        {daily ? (
          <aside className="ac-campus" aria-label="Daily game">
            <p>
              <strong>Today&apos;s five are up.</strong> Five prompts, twenty seconds each. Say what nobody else will.
            </p>
            <Link className="ac-btn ac-btn--small" href="/daily">
              Play today&apos;s five
            </Link>
          </aside>
        ) : null}

        <main className="ac-main">
          {hero ? <Hero game={hero} now={now} /> : null}
          <ol className="ac-shelf" aria-label="This season's games">
            {games.map((g) => (
              <ShelfGame key={g.id} game={g} isNext={next?.id === g.id && hero?.id !== g.id} now={now} />
            ))}
          </ol>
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
