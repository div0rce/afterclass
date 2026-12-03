// apps/web — the Afterclass homepage (served on the platform root host only): the game that is out this
// week, then the season's covers. Everything shown comes from the game registry, and only a playable
// game is ever a link.
import './platform.css';
import './rooms.css';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import { PixelTimelapse } from '@/components/pixel-timelapse';
import { COVERS } from './covers';
import type { Lineup, ScheduledGame } from './games';
import { platformFonts } from './fonts';
import { Countdown } from './landing-client';
import { PlayerProvider } from './player';
import { BarEnd, TabBar } from './shell';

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
          <a href={game.url} className="ac-play">
            Play now
          </a>
        ) : (
          <p className="ac-hero-soon">
            Starts in <Countdown target={game.releaseAt} serverNow={now} label={`${game.name} starts in`} />
          </p>
        )}
      </div>
    </section>
  );
}

function ShelfGame({ game, isNext, now }: { readonly game: ScheduledGame; readonly isNext: boolean; readonly now: number }) {
  const Art = COVERS[game.id]?.Art;
  if (!Art) return null; // a game without cover art is not ready to be shown
  const released = Date.parse(game.releaseAt) <= now;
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
        {game.playable ? 'Out now' : game.status === 'archived' ? 'Ended' : released ? 'Soon' : <time dateTime={game.releaseAt}>{formatRelease(game.releaseAt)}</time>}
      </p>
      <p className="ac-tagline">{game.tagline}</p>
      {isNext ? (
        <p className="ac-next">
          <Countdown target={game.releaseAt} serverNow={now} label={`${game.name} is out in`} />
        </p>
      ) : null}
    </li>
  );
}

export function Landing({ lineup, now }: { readonly lineup: Lineup; readonly now: number }) {
  const { featured, next, games } = lineup;
  const hero = featured ?? next;
  return (
    <div className={`ac-root ${platformFonts}`}>
      <PlayerProvider>
        <header className="ac-mast">
          <h1 className="ac-wordmark">Afterclass</h1>
          <div className="ac-mast-end">
            <p className="ac-motto">New game every week.</p>
            {/* Your account, kept to one corner: the page stays about the games. */}
            <div className="ac-bar-end">
              {/* One quiet line for students somewhere else. It never outranks a game. */}
              <Link className="ac-campus" href="/schools">
                Don&apos;t see your school? <span>Bring Afterclass to your campus</span>
              </Link>
              <BarEnd />
            </div>
          </div>
        </header>

        <main className="ac-main">
          {hero ? <Hero game={hero} now={now} /> : null}
          <ol className="ac-shelf" aria-label="This season's games">
            {games.map((g) => (
              <ShelfGame key={g.id} game={g} isNext={next?.id === g.id && hero?.id !== g.id} now={now} />
            ))}
          </ol>
        </main>

        <footer className="ac-foot">
          <p>Afterclass is a student project. It is not affiliated with Rutgers University.</p>
        </footer>
        <TabBar always={false} />
      </PlayerProvider>
    </div>
  );
}
