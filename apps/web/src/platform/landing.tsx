// apps/web — the Afterclass platform landing page (served on the platform root host only).
// Everything shown comes from the game registry and Quad's real API; unbuilt features say so.
import './platform.css';
import Link from 'next/link';
import { Archivo } from 'next/font/google';
import { GameArt } from './game-art';
import type { Lineup, ScheduledGame } from './games';
import { Countdown, LiveQuad } from './landing-client';
import type { QuadLive } from './quad-live';

const ui = Archivo({ subsets: ['latin'], weight: ['400', '600', '800'], variable: '--font-ui', display: 'swap' });

/** Afterclass launches at Rutgers, so release times are shown in campus time. */
const CAMPUS_TZ = 'America/New_York';

export function formatRelease(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: CAMPUS_TZ,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso));
}

const PLATFORM_LABEL: Record<ScheduledGame['platform'], string> = { web: 'Web', mobile: 'Mobile app', both: 'Web + mobile app' };
const weekLabel = (week: number) => `WEEK ${String(week).padStart(2, '0')}`;

function stateLabel(g: ScheduledGame): string {
  if (g.status === 'live') return 'LIVE NOW';
  if (g.status === 'upcoming') return 'COMING SOON';
  return g.status === 'archived' ? 'ARCHIVED' : 'ENDED';
}

const FEATURES: readonly { readonly text: string; readonly ready: boolean }[] = [
  { text: 'A new campus-wide game every week', ready: true },
  { text: 'Free to play', ready: true },
  { text: 'One account across every game', ready: false },
  { text: 'Invite three friends to unlock game rewards', ready: false },
  { text: 'One currency, one shop, for every game', ready: false },
  { text: 'Cosmetics and collectibles made by players', ready: false },
  { text: 'Achievements that stay with you', ready: false },
  { text: 'Optional competitive events, once the rules are cleared', ready: false },
];

function Cartridge({ game }: { readonly game: ScheduledGame }) {
  const style = { '--g-primary': game.theme.primary, '--g-accent': game.theme.accent, '--g-bg': game.theme.background } as React.CSSProperties;
  const body = (
    <>
      <div className="ac-cart-art">
        <GameArt artwork={game.artwork} theme={game.theme} />
      </div>
      <div className="ac-cart-body">
        <p className="ac-cart-week">{weekLabel(game.week)}</p>
        <h3 className="ac-cart-name">{game.name}</h3>
        <p className="ac-cart-tagline">{game.tagline}</p>
        <p className="ac-cart-desc">{game.description}</p>
        <p className="ac-cart-meta">
          <span>{PLATFORM_LABEL[game.platform]}</span>
          <span>
            {formatRelease(game.releaseAt)}
            <em className={game.releaseConfirmed ? 'ac-date-confirmed' : 'ac-date-anticipated'}>
              {game.releaseConfirmed ? 'Confirmed' : 'Anticipated'}
            </em>
          </span>
        </p>
        <p className={`ac-cart-state ac-state-${game.status}`}>{stateLabel(game)}
          {game.playable ? <span className="ac-cart-play">Play</span> : null}</p>
      </div>
    </>
  );
  return (
    <li className={`ac-cart${game.playable ? ' ac-cart-playable' : ''}`} style={style}>
      {game.playable ? (
        <a href={game.url} className="ac-cart-link" aria-label={`Play ${game.name}`}>
          {body}
        </a>
      ) : (
        <div className="ac-cart-link" aria-disabled="true">
          {body}
        </div>
      )}
    </li>
  );
}

export function Landing({ lineup, live, now }: { readonly lineup: Lineup; readonly live: QuadLive | null; readonly now: number }) {
  const { featured, next, games } = lineup;
  const signIn = featured?.playable ? `${featured.url}/signin` : null;
  return (
    <div className={`ac-root ${ui.variable}`}>
      <header className="ac-nav">
        <Link href="/" className="ac-wordmark" aria-label="Afterclass home">
          AFTER<span>CLASS</span>
        </Link>
        <nav aria-label="Platform">
          <ul>
            <li>
              <a href="#games">Games</a>
            </li>
            <li>
              <span className="ac-soon" aria-disabled="true">
                Leaderboards <i>Soon</i>
              </span>
            </li>
            <li>
              <span className="ac-soon" aria-disabled="true">
                Shop <i>Soon</i>
              </span>
            </li>
            <li>
              {signIn ? (
                <a href={signIn} className="ac-nav-signin">
                  Sign in
                </a>
              ) : (
                <span className="ac-soon" aria-disabled="true">
                  Sign in <i>Soon</i>
                </span>
              )}
            </li>
          </ul>
        </nav>
      </header>

      <main>
        <section className="ac-marquee" aria-labelledby="ac-tagline">
          <h1 id="ac-tagline">COLLEGE HAS A MULTIPLAYER MODE.</h1>
          <p>
            <strong>NEW GAME. EVERY WEEK.</strong> A campus-wide game for Rutgers, a new one every week.
          </p>
        </section>

        {featured ? (
          <section
            className="ac-hero"
            aria-labelledby="ac-featured"
            style={{ '--g-primary': featured.theme.primary, '--g-accent': featured.theme.accent } as React.CSSProperties}
          >
            <div className="ac-hero-copy">
              <p className="ac-hero-week">
                {weekLabel(featured.week)} <span className={`ac-pill ac-state-${featured.status}`}>{stateLabel(featured)}</span>
              </p>
              <h2 id="ac-featured" className="ac-hero-name">
                {featured.name}
              </h2>
              <p className="ac-hero-tagline">{featured.tagline}</p>
              <p className="ac-hero-desc">{featured.description}</p>
              {featured.status === 'live' ? (
                <div className="ac-hero-timer">
                  <p>Ends in</p>
                  <Countdown target={featured.endsAt} serverNow={now} label={`${featured.name} ends in`} />
                </div>
              ) : null}
              <a href={featured.url} className="ac-play">
                PLAY NOW
              </a>
            </div>
            <div className="ac-cabinet">
              {featured.id === 'quad' && live ? (
                <LiveQuad initial={live} />
              ) : (
                <div className="ac-screen ac-screen-art">
                  <GameArt artwork={featured.artwork} theme={featured.theme} size={220} />
                  <p className="ac-screen-note">Live preview unavailable right now.</p>
                </div>
              )}
            </div>
          </section>
        ) : null}

        <section id="games" className="ac-library" aria-labelledby="ac-library-title">
          <h2 id="ac-library-title">Select a game</h2>
          <p className="ac-library-note">Anticipated dates move one week apart and are confirmed closer to release.</p>
          <ol className="ac-carts">
            {games.map((g) => (
              <Cartridge key={g.id} game={g} />
            ))}
          </ol>
        </section>

        <section className="ac-features" aria-labelledby="ac-features-title">
          <h2 id="ac-features-title">One arcade, many games</h2>
          <ul>
            {FEATURES.map((f) => (
              <li key={f.text} className={f.ready ? 'ac-feature-ready' : undefined}>
                {f.text}
                {f.ready ? null : <i>Soon</i>}
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="ac-footer">
        <p>Afterclass is a student project. It is not affiliated with Rutgers University.</p>
      </footer>

      {next ? (
        <aside className="ac-next" aria-label="Next release">
          <p className="ac-next-game">
            Next: <strong>{next.name}</strong> <span>{formatRelease(next.releaseAt)}</span>
            <em>{next.releaseConfirmed ? 'Confirmed' : 'Anticipated'}</em>
          </p>
          <Countdown target={next.releaseAt} serverNow={now} label={`${next.name} releases in`} />
          <span className="ac-soon ac-next-notify" aria-disabled="true">
            Release alerts <i>Soon</i>
          </span>
        </aside>
      ) : null}
    </div>
  );
}
