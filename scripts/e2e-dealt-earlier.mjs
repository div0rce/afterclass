// A solo run has to take as long as it was played for, or the server refuses it. A suite that runs the page's clock
// ahead says the run was dealt twenty minutes ago, and never on the day before: the campus's one run of the day
// belongs to the day it was dealt (docs/RUNS.md §5), so a suite at ten past midnight would find it on yesterday's board.
const ZONE = 'America/New_York';
export const DEALT_EARLIER = `UPDATE solo_runs SET began_at = greatest(began_at - interval '20 minutes', date_trunc('day', began_at AT TIME ZONE 'UTC' AT TIME ZONE '${ZONE}') AT TIME ZONE '${ZONE}' AT TIME ZONE 'UTC')
  WHERE tenant_id = $1 AND game = $2 AND ended_at IS NULL`;
