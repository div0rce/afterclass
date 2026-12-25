// apps/api — release alerts (docs/NOTIFICATIONS.md §13, ADR-0018). When a game in the weekly lineup
// comes out, each player who asked to hear about new games ("Tell me when a new game comes out",
// `consents.releaseEmail`) gets one inbox line and, where mail can go, one email. Every alert is
// claimed in the database first (`release_alerts`, one row per game and player), so a pass that runs
// twice or on two servers sends once. Players who turned on the "Weekly release" text switch also get
// one text (`weeklyRelease`), keyed per game by the text service.
import { promoPushesAllowed } from '@quad/config';
import { loadGames, type GameDefinition } from '@quad/config/games';
import type { Platform } from './platform.js';
import type { MailMessage } from '../auth/mail.js';
import { email, send, type Site } from './rivals.js';
import { weeklyRelease } from './texts/messages.js';

/** Alerts go out only this soon after a release; a pass that comes later (or a late opt-in) sends nothing stale. */
export const RELEASE_FRESH_MS = 24 * 3600_000;
/** Players taken per game per pass; the rest come on the next pass a minute later. */
export const RELEASE_BATCH = 500;

type Released = GameDefinition & { readonly releaseAt: string };

/** The games out now and still fresh: enabled, not archived, released within the last day, and not
 * released inside a break (a release pinned there gets no alerts, even once the break is over).
 * Before launch is set no game has a release date, so nothing is fresh and no alert goes out. */
export function freshReleases(games: readonly GameDefinition[], now: number): Released[] {
  return games.filter((g): g is Released => {
    if (g.releaseAt === null) return false;
    const at = Date.parse(g.releaseAt);
    return g.enabled && g.status !== 'archived' && at <= now && now - at < RELEASE_FRESH_MS
      && promoPushesAllowed(undefined, at);
  });
}

/** "A new game is out", to one player who asked to hear. */
export function releaseEmail(site: Site, secret: string, to: { readonly userId: string; readonly email: string }, game: Pick<GameDefinition, 'name' | 'tagline'>): MailMessage {
  const subject = `${game.name} is out on Afterclass`;
  return email(site, secret, to, 'release', {
    subject,
    preheader: game.tagline,
    heading: subject,
    lead: [`${game.name}: ${game.tagline}`],
    reason: 'You got this because you asked to hear when a new game comes out. One email per game.',
    button: { label: `Play ${game.name}`, href: site.siteUrl },
  });
}

/** The timed pass. `games` is read fresh each pass, so a games-file change needs no restart. */
export async function runReleaseAlerts(platform: Platform, games: readonly GameDefinition[] = loadGames()): Promise<void> {
  const { repo } = platform;
  const now = platform.now();
  // The schedule skips breaks; this holds a release an operator pinned inside one (LIVEOPS.md §3).
  if (!promoPushesAllowed(undefined, now.getTime())) return;
  const secret = platform.hashSecret;
  for (const game of freshReleases(games, now.getTime())) {
    for (const r of await repo.releases.recipients(game.id, RELEASE_BATCH)) {
      const claimed = await repo.releases.claim({
        gameId: game.id, userId: r.userId, releaseAt: new Date(game.releaseAt),
        inbox: { type: 'release.out', data: { gameId: game.id, name: game.name, tagline: game.tagline } },
      });
      // The inbox line is in; mail only with a signed unsubscribe link. No secret, no email.
      if (!claimed || !secret) continue;
      await send(platform, releaseEmail(platform, secret, r, game), () => repo.releases.emailed(game.id, r.userId, platform.now()));
    }
    // Texts go to the players who turned on the "Weekly release" text switch, a separate opt-in. The
    // text service keys each one by `dedupeKey`, so this too sends once however many passes run.
    if (!platform.texts.available) continue;
    const dedupeKey = `release:${game.id}`;
    const expiresAt = new Date(Date.parse(game.releaseAt) + RELEASE_FRESH_MS);
    for (const userId of await repo.releases.textRecipients(dedupeKey, RELEASE_BATCH)) {
      const asked = await platform.texts.request({ userId, ...weeklyRelease(game.name, game.tagline), dedupeKey, expiresAt });
      if (asked.reason === 'error') throw new Error('a release text could not be recorded');
    }
  }
}
