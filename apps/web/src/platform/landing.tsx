// apps/web — the arcade (served on the platform root host only): this week's game on its stage, today's
// game in its own band, and one shelf of covers for the rest of the season. There is no map and
// nowhere to walk: it is a plain arcade. Everything shown comes from the game registry and its
// schedule, and only a playable game is ever a link.
import './platform.css';
import './rooms.css';
import './arcade.css';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import Link from 'next/link';
import { PixelTimelapse } from '@/components/pixel-timelapse';
import { ArcadeMotion } from './arcade-motion';
import { COVERS, ENCORE, LATER, type LaterGame } from './covers';
import { PlayHere } from './daily-here';
import { DailyBandScene } from './daily-art';
import { isEarlyAccess, shelf, type ComingWeek, type DuelGame, type Lineup, type ScheduledGame, type SoonGame } from './games';
import { Countdown, DailyKey } from './landing-client';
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

function gameColor(id: string | undefined): CSSProperties {
  const { color = '#1b2052', ink = '#fff' } = (id ? COVERS[id] : ENCORE) ?? {};
  return { '--game': color, '--game-ink': ink } as CSSProperties;
}

/** This week's game: its art fills the stage, and the one key plays it. */
function Hero({ game, now }: { readonly game: ScheduledGame; readonly now: number }) {
  const { Art, Wordmark, Stage } = COVERS[game.id] ?? {};
  // Quad's art is its own living canvas, behind the card. Any other game stands its scene above the
  // card, whole; a game with no scene yet stands its cover there.
  const art = game.id === 'quad' ? 'mural' : Stage ? 'stage' : 'cover';
  return (
    <section className="ac-hero" aria-labelledby="ac-hero-name" style={gameColor(game.id)} data-art={art}>
      <div className="ac-hero-art" aria-hidden="true">
        {art === 'mural' ? <PixelTimelapse headStart={HEAD_START_MS} /> : Stage ? <Stage /> : Art ? <Art /> : null}
      </div>
      <div className="ac-hero-card">
        {/* Before launch is set nothing is "out": the game already open is in early access (ADR-0018). */}
        {isEarlyAccess(game) ? <p className="ar-early">Early access</p> : null}
        <h2 id="ac-hero-name" className="ac-hero-name" style={{ '--chars': game.name.length } as CSSProperties}>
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
      </div>
    </section>
  );
}

/** One cover on the shelf: the art, one line that says where the game stands, and its tagline. */
function ShelfCover({
  name,
  tagline,
  when,
  color,
  Art,
  href,
  children,
}: {
  readonly name: string;
  readonly tagline: string;
  readonly when: ReactNode;
  readonly color: CSSProperties;
  readonly Art: (() => ReactElement) | undefined;
  /** Only a game that can be played is a link. */
  readonly href?: string | undefined;
  readonly children?: ReactNode;
}) {
  if (!Art) return null; // a game without cover art is not ready to be shown
  return (
    <li className="ac-game" style={color}>
      {href ? (
        <a href={href} className="ac-cover" aria-label={`Play ${name}`}>
          <Art />
        </a>
      ) : (
        <div className="ac-cover">
          <Art />
        </div>
      )}
      <h3 className="ac-sr">{name}</h3>
      <p className="ac-when">{when}</p>
      <p className="ac-tagline">{tagline}</p>
      {children}
    </li>
  );
}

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

/** A head-to-head game: open at any hour, against another student or the computer. */
function Duel({ game }: { readonly game: DuelGame }) {
  return <ShelfCover name={game.name} tagline={game.tagline} when="1v1" color={gameColor(game.id)} Art={COVERS[game.id]?.Art} href={game.path} />;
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

export function Landing({ lineup, now, daily = false }: { readonly lineup: Lineup; readonly now: number; /** The daily game is on: it is today's game, in its own band. */ readonly daily?: boolean }) {
  const { featured, next, games, coming } = lineup;
  const hero = featured ?? next;
  const quad = games.find((g) => g.id === 'quad' && g.playable);
  // The hero already counts down to a game that is not out; the shelf counts down otherwise.
  const counted = hero && !hero.playable ? null : coming.find((w) => w.startsAt !== null);
  const season = shelf(lineup);
  const later = LATER.slice(0, laterCount(season.length, LATER.length));
  // Two rows at any width past a phone's: the shelf is as many covers across as half of them.
  const columns = Math.max(1, Math.ceil((season.length + later.length) / 2));
  return (
    // Inside the Afterclass shell (app/(platform)/layout.tsx): the bar and tab bar come from there.
    <>
      <main className="ar-page" style={{ '--shelf': columns } as CSSProperties}>
        <p className="ac-motto">New game every week.</p>

        {/* Signed in: one "what next" card the server chose (ADR-0021), or nothing at all. */}
        {/* The game slot's line stands under the hero, so the card never repeats it. */}
        <NextCard quadUrl={quad?.url ?? null} quadOnTop={hero?.id === 'quad'} slotShown={Boolean(hero)} />

        {hero ? (
          <div className="ar-lead">
            <Hero game={hero} now={now} />
            {/* The game slot: a labelled sponsor line, or one of ours (docs/SPONSORS.md). Room is kept for
                the line while it loads, so one of ours moves nothing under it when it arrives. */}
            <div className="ar-slot" data-look="live">
              <SlotLine slot="game" />
            </div>
          </div>
        ) : null}

        {daily ? (
          <PlayHere className="ac-daily" aria-label="Today's Daily">
            <DailyBandScene />
            <span className="ac-daily-name">Daily</span>
            <DailyKey />
          </PlayHere>
        ) : null}

        <ol className="ac-shelf" aria-label="This season's games">
          {season.map((entry) =>
            entry.kind === 'week' ? (
              <Week key={`week-${entry.week.week}`} week={entry.week} isNext={counted?.week === entry.week.week} now={now} />
            ) : entry.kind === 'soon' ? (
              <Soon key={entry.game.id} game={entry.game} />
            ) : entry.kind === 'duel' ? (
              <Duel key={entry.game.id} game={entry.game} />
            ) : (
              <OpenGame key={entry.game.id} game={entry.game} played={entry.kind === 'played'} />
            ),
          )}
          {later.map((g) => (
            <Later key={g.id} game={g} />
          ))}
        </ol>
        {/* Keyed by what is shown, so a cover that arrives when a week turns over is given turns too. */}
        <ArcadeMotion key={[hero?.id, ...season.map((e) => (e.kind === 'week' ? `week-${e.week.week}` : e.game.id))].join()} />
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
