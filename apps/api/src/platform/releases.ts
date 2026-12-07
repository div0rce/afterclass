// apps/api — release alerts (docs/NOTIFICATIONS.md §13, ADR-0018). When a game in the weekly lineup
// comes out, each player who asked to hear about new games ("Tell me when a new game comes out",
// `consents.releaseEmail`) gets one inbox line and, where mail can go, one email. Every alert is
// claimed in the database first (`release_alerts`, one row per game and player), so a pass that runs
// twice or on two servers sends once.
import { promoPushesAllowed } from '@quad/config';
import { loadGames, type GameDefinition } from '@quad/config/games';
import type { Platform } from './platform.js';
import { email, send } from './rivals.js';

/** Alerts go out only this soon after a release; a pass that comes later (or a late opt-in) sends nothing stale. */
export const RELEASE_FRESH_MS = 24 * 3600_000;
/** Players taken per game per pass; the rest come on the next pass a minute later. */
export const RELEASE_BATCH = 500;

/** The games out now and still fresh: enabled, not archived, released within the last day. */
export function freshReleases(games: readonly GameDefinition[], now: number): GameDefinition[] {
  return games.filter((g) => {
    const at = Date.parse(g.releaseAt);
    return g.enabled && g.status !== 'archived' && at <= now && now - at < RELEASE_FRESH_MS;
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
      const subject = `${game.name} is out on Afterclass`;
      await send(platform, email(platform, secret, r, 'release', {
        subject,
        preheader: game.tagline,
        heading: subject,
        lead: [`${game.name}: ${game.tagline}`],
        reason: 'You got this because you asked to hear when a new game comes out. One email per game.',
        button: { label: `Play ${game.name}`, href: platform.siteUrl },
      }), () => repo.releases.emailed(game.id, r.userId, platform.now()));
    }
  }
}
