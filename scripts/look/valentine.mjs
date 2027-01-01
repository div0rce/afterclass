// Afterclass — Valentine's screens for the look check (docs/VALENTINE.md, docs/TESTING.md §5.3). The game is
// off until an operator turns it on, so its pages show only the announcement; these flows turn a season on in
// the games file the stack reads, set up each state it has, and photograph it. scripts/e2e-valentine.mjs
// plays the same season for real and checks what it does; this only looks.
import { PEOPLE } from './seed.mjs';

const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const seasonOf = (firstDay) => Number(firstDay.replaceAll('-', ''));
const api = async (page, path) => page.request.get(new URL(path, page.url()).href);

/**
 * A season in which today, by the campus's own clock, is the given day. Its first day, or null on a build
 * without the room, which has nothing to photograph (the base of the pull request that added it).
 */
async function season({ page, games }, day, more = {}) {
  const guess = addDays(new Date().toISOString().slice(0, 10), -4);
  games({ valentine: { enabled: true, firstDay: guess } });
  const res = await api(page, '/api/v1/valentine');
  if (res.status() === 404) return null;
  const firstDay = addDays(guess, (await res.json()).round - day);
  games({ valentine: { enabled: true, firstDay, ...more } });
  return firstDay;
}

const idOf = async ({ db }, handle) => (await db.query('SELECT id FROM "User" WHERE email = $1', [`${handle}@rutgers.edu`])).rows[0].id;
const forget = async ({ db }) => {
  for (const table of ['valentine_results', 'valentine_runs', 'valentine_answers', 'valentine_entries']) await db.query(`DELETE FROM ${table}`);
};
/** The short survey's card ids, as the signed-in player is sent them. */
const surveyOf = async (page) => (await (await api(page, '/api/v1/valentine')).json()).survey.map((card) => card.id);
/** Two players in the pool who answered the whole short survey the same way. */
async function pool({ db, tenant, page }, firstDay, survey) {
  const people = [
    [await idOf({ db }, PEOPLE.active), 'woman', 'man', 'instagram', 'look.active'],
    [await idOf({ db }, PEOPLE.pal), 'man', 'woman', 'instagram', 'look.pal'],
  ];
  for (const [id, gender, into, kind, value] of people) {
    await db.query('INSERT INTO valentine_entries (id, tenant_id, user_id, season, gender, "into", goal, contact_kind, contact_value, joined_at, updated_at) VALUES ($1, $2, $1, $3, $4, $5, $6, $7, $8, now(), now())', [id, tenant, seasonOf(firstDay), gender, [into], 'open', kind, value]);
    for (const card of survey) await db.query('INSERT INTO valentine_answers (user_id, season, card_id, tenant_id, option, at) VALUES ($1, $2, $3, $4, 0, now())', [id, seasonOf(firstDay), card, tenant]);
  }
  await page.reload();
  return people.map(([id]) => id);
}
/** The pairing of that pool, as the server would have stored it. */
async function paired({ db, tenant }, firstDay, survey, [one, other]) {
  await db.query('INSERT INTO valentine_runs (id, tenant_id, season, engine, bank, pool, pairs, nobody, low, taken, ran_at) VALUES ($1, $2, $3, $4, 1, 3, 1, 1, 0, 0, $5)', ['lookrun', tenant, seasonOf(firstDay), 'look', `${addDays(firstDay, 14)}T15:00:00Z`]);
  for (const [me, them] of [[one, other], [other, one]]) {
    await db.query('INSERT INTO valentine_results (user_id, season, tenant_id, run_id, matched, partner_user_id, shared, agreed, alike) VALUES ($1, $2, $3, $4, true, $5, $6, $6, $7)', [me, seasonOf(firstDay), tenant, 'lookrun', them, survey.length, survey.slice(0, 3)]);
  }
}

/** The second morning after the last game: matches came out yesterday, unless a later moment is pinned. */
const OVER = 16;
/** A moment still two days off, whatever time of day the run starts. */
const later = () => ({ revealAt: `${addDays(new Date().toISOString().slice(0, 10), 2)}T15:00:00Z` });
const line = (page, says) => page.locator('.vl-line', { hasText: says }).first().waitFor({ timeout: 10_000 });
const key = (page, name) => page.getByRole('button', { name, exact: true });

async function visitor(at) {
  const { page, settle, shoot } = at;
  if (!(await season(at, 3))) return;
  await page.reload();
  await line(page, 'Sign in to play.');
  await settle(page);
  await shoot('on, a visitor');
}

/**
 * Day 10, the date on the bus (docs/VALENTINE.md §3a): every moment from both seats, what came of each, and
 * the four endings. `done`: the picture after each choice is taken too.
 */
const RIDES = [
  { seat: 'on', ending: 'getting off together', into: 'Women', picks: [0, 0, 1, 1, 0, 2, 0, 1], moments: true, done: true },
  { seat: 'sat', ending: 'a wave', into: 'Men', picks: [0, 1, 2, 0, 2, 1, 2, 2], moments: true },
  { seat: 'sat', ending: 'a number', into: 'Nonbinary people', picks: [1, 0, 1, 1, 1, 0, 0, 0] },
  { seat: 'on', ending: 'the stop missed', into: 'Men', picks: [1, 1, 0, 1, 1, 0, 0, 3] },
];
async function bus(at) {
  const { page, settle, shoot } = at;
  if (!(await season(at, 10))) return;
  const listening = (selector) => page.locator(`${selector}:not([aria-disabled])`);
  for (const [n, ride] of RIDES.entries()) {
    await forget(at);
    // Which seat a first ride is in comes from the account's id, new with every database: it is set here.
    await page.route('**/api/v1/valentine', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({ response, json: body.ride ? { ...body, ride: { ...body.ride, seat: ride.seat } } : body });
    });
    await page.reload();
    await line(page, 'Day 10.');
    await key(page, 'Play').click();
    await page.locator('.vl-opt').first().waitFor();
    // The build before the bus has a day of cards here.
    if ((await key(page, ride.into).count()) === 0) break;
    await key(page, ride.into).click();
    if (n === 0) {
      await settle(page);
      await shoot('the bus, who sits across');
    }
    await key(page, 'Get on').click();
    const shots = async (what) => {
      await settle(page);
      await shoot(`the bus, ${ride.seat === 'on' ? 'getting on' : 'already there'}, ${what}`);
    };
    for (const [i, pick] of ride.picks.entries()) {
      await listening('.vr-act').first().waitFor();
      if (ride.moments) await shots(`moment ${i + 1}`);
      await page.locator('.vr-act').nth(pick).click();
      if (i === ride.picks.length - 1) break;
      const next = listening('.vl-key').filter({ hasText: 'Next' });
      await next.waitFor();
      if (ride.done) await shots(`moment ${i + 1}, done`);
      await next.click();
    }
    await listening('.vl-key').filter({ hasText: 'Ride again' }).waitFor({ timeout: 10_000 });
    await shots(ride.ending);
  }
  await page.unroute('**/api/v1/valentine');
}

async function room(at) {
  const { page, settle, shoot, db } = at;
  const looked = async (name, says) => {
    await line(page, says);
    await settle(page);
    await shoot(name);
  };
  let firstDay = await season(at, 3);
  if (!firstDay) return;
  await forget(at);
  const survey = await surveyOf(page);
  await page.reload();
  await looked('day 3', 'Day 3.');
  await key(page, 'Get matched').click();
  await key(page, 'Woman').click();
  await settle(page);
  await shoot('joining, the first question');
  await key(page, 'Next').click();
  for (const pick of ['Men', 'Open to either', 'Instagram']) {
    await key(page, pick).click();
    await key(page, 'Next').click();
  }
  await page.locator('#vl-contact').fill('look.active');
  await looked('joining, the contact', 'Only your match sees it.');
  await page.reload();
  await line(page, 'Day 3.');
  await key(page, 'Play').click();
  await page.locator('.vl-card').waitFor();
  await settle(page);
  await shoot('a card');
  await page.locator('.vl-opt').first().click();
  await page.getByRole('button', { name: /^(Next|Done)$/ }).waitFor();
  await settle(page);
  await shoot('a card, answered');
  await key(page, 'Back').click();
  await looked('playing without joining', 'Day 3.');
  await bus(at);
  firstDay = await season(at, 3);
  await forget(at);
  await pool(at, firstDay, survey);
  await page.getByText('You are in. Matches come out').waitFor();
  await settle(page);
  await shoot('in the pool');

  // The games are over: before the matches come out, and after.
  await forget(at);
  firstDay = await season(at, OVER, later());
  const people = await pool(at, firstDay, survey);
  await looked('waiting', 'Matches come out');
  await paired(at, firstDay, survey, people);
  await season(at, OVER);
  await page.reload();
  await looked('a match', `@${PEOPLE.pal}`);
  await db.query('DELETE FROM valentine_entries WHERE user_id = $1', [people[1]]);
  await page.reload();
  await looked('a match who left', 'Your match is no longer here.');
  await db.query("UPDATE valentine_results SET matched = false, partner_user_id = NULL, reason = 'nobody', shared = 0, agreed = 0, alike = '{}' WHERE user_id = $1", [people[0]]);
  await page.reload();
  await looked('no match', 'No match this year.');
}

async function desk(at) {
  const { page, settle, shoot } = at;
  await forget(at).catch(() => {});
  const firstDay = await season(at, OVER, later());
  if (!firstDay) return;
  const survey = await surveyOf(page);
  await paired(at, firstDay, survey, await pool(at, firstDay, survey));
  await season(at, OVER);
  await page.reload();
  await page.locator('.ad-counts').nth(1).waitFor({ timeout: 10_000 });
  await settle(page);
  await shoot('after the pairing');
}

export const VALENTINE = [
  { path: '/valentine', as: 'out', walk: visitor },
  { path: '/valentine', as: 'active', walk: room },
  { path: '/admin/valentine', as: 'staff', walk: desk },
];
