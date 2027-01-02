// apps/web — the arcade, as a server component: today's game, this week's game, the weeks ahead and
// the games that came before, read from the schedule on every request. It is the front door for a
// visitor (`/`) and the Arcade tab for a player (`/arcade`).
import type { ReactElement } from 'react';
import { cookies, headers } from 'next/headers';
import { announced, dailyGameEnabled, lineup, loadGames, loadWeeks, openArcade, openDuels, openRooms } from './games';
import { campusPartEnabled } from '@quad/config/games';
import { SESSION_COOKIE } from './host';
import { Landing } from './landing';
import { schemeFor, siteOrigins } from './routes';

/** Request time, read once per render (kept out of the component body for render purity). */
function requestTime(): number {
  return Date.now();
}

export async function Arcade(): Promise<ReactElement> {
  const now = requestTime();
  const head = await headers();
  // Game links follow the address this page was reached on (scheme and port included).
  const host = head.get('host') ?? '';
  const site = siteOrigins(host, schemeFor(host, head.get('x-forwarded-proto')));
  // Only a hint that somebody is signed in (the page asks the API who): with it the stage keeps the
  // player's place instead of standing a stranger in it first.
  const returning = (await cookies()).has(SESSION_COOKIE);
  return <Landing lineup={lineup(loadGames(process.env, site.game, site.platform), now, loadWeeks(), announced(now), [...openDuels(), ...openRooms()], openArcade())} now={now} daily={dailyGameEnabled('daily')} top={campusPartEnabled('top')} whatsOn={campusPartEnabled('clubs') || campusPartEnabled('halls')} returning={returning} />;
}
