// A solo run has to take as long as it was played for, or the server refuses it. A suite that runs the page's clock
// ahead says the run was dealt twenty minutes ago, and never on the day before: the campus's one run of the day
// belongs to the day it was dealt (docs/RUNS.md §5), so a suite at ten past midnight would find it on yesterday's board.
import { setTimeout as sleep } from 'node:timers/promises';

const ZONE = 'America/New_York';
/** Longer than any run a suite plays out. */
const LONGEST_MS = 3 * 60_000;
const SQL = `UPDATE solo_runs SET began_at = greatest(began_at - interval '20 minutes', date_trunc('day', began_at AT TIME ZONE 'UTC' AT TIME ZONE '${ZONE}') AT TIME ZONE '${ZONE}' AT TIME ZONE 'UTC')
  WHERE tenant_id = $1 AND game = $2 AND ended_at IS NULL`;

/** How long until the campus's day is old enough to have held a whole run: nothing, but for its first minutes. */
export function dayTooYoung(now = new Date()) {
  const [h, m, s] = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(now).split(':').map(Number);
  return Math.max(0, LONGEST_MS - ((h * 60 + m) * 60 + s) * 1000);
}

/** The game's open runs at this campus were dealt long enough ago to have been played. */
export async function dealtEarlier(sql, tenant, game) {
  await sleep(dayTooYoung());
  await sql(SQL, [tenant, game]);
}
