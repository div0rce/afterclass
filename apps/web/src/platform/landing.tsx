// apps/web — the arcade (served on the platform root host only): today's game and this week's game on
// top, the weeks ahead, then the games that came before. There is no map and nowhere to walk: it is a
// plain arcade. Everything shown comes from the game registry and its schedule, and only a playable
// game is ever a link.
import './platform.css';
import './rooms.css';
import './arcade.css';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import { PixelTimelapse } from '@/components/pixel-timelapse';
import { COVERS, ENCORE, LATER, type LaterGame } from './covers';
import { PlayHere } from './daily-here';
import { DailyScene } from './daily-art';
import { isEarlyAccess, type ComingWeek, type Lineup, type ScheduledGame } from './games';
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

function gameColor(id: string | undefined): CSSProperties {
  const { color = '#1b2052', ink = '#fff' } = (id ? COVERS[id] : ENCORE) ?? {};
  return { '--game': color, '--game-ink': ink } as CSSProperties;
}

/** This week's game: its art fills the stage, and the one key plays it. */
function Hero({ game, now }: { readonly game: ScheduledGame; readonly now: number }) {
  const { Art, Wordmark } = COVERS[game.id] ?? {};
  return (
    <section className="ac-hero" aria-labelledby="ac-hero-name" style={gameColor(game.id)}>
      {/* Quad's art is its own living canvas; any other game shows its cover. */}
      <div className="ac-hero-art" aria-hidden="true">
        {game.id === 'quad' ? <PixelTimelapse headStart={HEAD_START_MS} /> : Art ? <Art /> : null}
      </div>
      <div className="ac-hero-card">
        {/* Before launch is set nothing is "out": the game already open is in early access (ADR-0018). */}
        {isEarlyAccess(game) ? <p className="ar-early">Early access</p> : null}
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

/** A week ahead: its game's cover, and the day it opens (its week number before launch is set). */
function Week({ week, isNext, now }: { readonly week: ComingWeek; readonly isNext: boolean; readonly now: number }) {
  const { game } = week;
  const Art = (game ? COVERS[game.id] : ENCORE)?.Art;
  if (!Art) return null; // a game without cover art is not ready to be shown
  const name = game ? game.name : 'ENCORE';
  return (
    <li className="ac-game" style={gameColor(game?.id)}>
      <div className="ac-cover">
        <Art />
      </div>
      <h3 className="ac-sr">{name}</h3>
      <p className="ac-when">{week.startsAt ? <time dateTime={week.startsAt}>{formatRelease(week.startsAt)}</time> : `Week ${week.week}`}</p>
      <p className="ac-tagline">{game ? (week.rerun ? `${game.name} is back.` : game.tagline) : 'One of these comes back.'}</p>
      {isNext && week.startsAt ? (
        <p className="ac-next">
          <Countdown target={week.startsAt} serverNow={now} label={`${name} is out in`} />
        </p>
      ) : null}
    </li>
  );
}

/** A game for later: its cover and its line. No day, no countdown, no link: nothing is promised. */
function Later({ game }: { readonly game: LaterGame }) {
  const { Art } = game;
  return (
    <li className="ac-game" style={{ '--game': game.color, '--game-ink': game.ink ?? '#fff' } as CSSProperties}>
      <div className="ac-cover">
        <Art />
      </div>
      <h3 className="ac-sr">{game.name}</h3>
      <p className="ac-tagline">{game.tagline}</p>
    </li>
  );
}

/** A game whose week is over. It stays open to anyone who wants another go. */
function PastGame({ game, now }: { readonly game: ScheduledGame; readonly now: number }) {
  const Art = COVERS[game.id]?.Art;
  if (!Art) return null;
  // The week it last ran, not one it is still to come back for.
  const last = game.runs.findLast((r) => Date.parse(r.endsAt) <= now);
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
      <p className="ac-when">{last ? <time dateTime={last.releaseAt}>{formatRelease(last.releaseAt)}</time> : 'Ended'}</p>
      <p className="ac-tagline">{game.tagline}</p>
    </li>
  );
}

export function Landing({ lineup, now, daily = false }: { readonly lineup: Lineup; readonly now: number; /** The daily game is on: it is today's game, above the week's. */ readonly daily?: boolean }) {
  const { featured, next, games, coming, past } = lineup;
  const hero = featured ?? next;
  const quad = games.find((g) => g.id === 'quad' && g.playable);
  // The hero already counts down to a game that is not out; the schedule counts down otherwise.
  const counted = hero && !hero.playable ? null : coming.find((w) => w.startsAt !== null);
  return (
    // Inside the Afterclass shell (app/(platform)/layout.tsx): the bar and tab bar come from there.
    <>
        <p className="ac-motto">New game every week.</p>

        {/* Signed in: one "what next" card the server chose (ADR-0021), or nothing at all. */}
        {/* The hero carries the game slot's sponsor line, so the card never repeats it. */}
        <NextCard quadUrl={quad?.url ?? null} slotShown={Boolean(hero)} />

        <main>
          <div className="ac-main ar-main">
          <div className="ar-top">
            {daily ? (
              <PlayHere className="ac-daily" aria-label="Play today's Daily">
                <DailyScene />
                <span className="ac-daily-name">Daily</span>
                <span className="ac-daily-play">Play</span>
              </PlayHere>
            ) : null}
            {hero ? <Hero game={hero} now={now} /> : null}
          </div>

          {coming.length > 0 ? (
            <section className="ar-next" aria-labelledby="ar-next-h">
              <h2 id="ar-next-h" className="ar-h">
                Next
              </h2>
              <ol className="ac-shelf ar-weeks">
                {coming.map((w) => (
                  <Week key={w.week} week={w} isNext={counted?.week === w.week} now={now} />
                ))}
              </ol>
            </section>
          ) : null}
          </div>

        <section className="ar-later" aria-labelledby="ar-later-h">
          <h2 id="ar-later-h" className="ar-h">
            Later
          </h2>
          <ol className="ac-shelf ar-shelf">
            {LATER.map((g) => (
              <Later key={g.id} game={g} />
            ))}
          </ol>
        </section>

        {past.length > 0 ? (
          <section className="ar-past" aria-labelledby="ar-past-h">
            <h2 id="ar-past-h" className="ar-h">
              Played
            </h2>
            <ol className="ac-shelf ar-shelf">
              {past.map((g) => (
                <PastGame key={g.id} game={g} now={now} />
              ))}
            </ol>
          </section>
        ) : null}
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
