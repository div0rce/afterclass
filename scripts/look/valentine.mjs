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
/**
 * The card a pool needs for each day, which has been the same first card since the game's first bank: the build
 * before a change is photographed with these too.
 */
const KEY_MOMENTS = ['tempo', 'text-first', 'crowd', 'study-for', 'twenty', 'space', 'rain', 'ex-texted', 'after-fight', 'rough-day', 'sick', 'night', 'would-move', 'pace'];
/** Mina's place in the cast (packages/core/src/valentine/story.ts). */
const MINA = 1;
/** Two players in the pool who played the whole short version the same way. */
async function pool({ db, tenant, page }, firstDay) {
  const people = [
    [await idOf({ db }, PEOPLE.active), 'woman', 'man', 'instagram', 'look.active'],
    [await idOf({ db }, PEOPLE.pal), 'man', 'woman', 'instagram', 'look.pal'],
  ];
  for (const [id, gender, into, kind, value] of people) {
    await db.query('INSERT INTO valentine_entries (id, tenant_id, user_id, season, gender, "into", goal, contact_kind, contact_value, joined_at, updated_at) VALUES ($1, $2, $1, $3, $4, $5, $6, $7, $8, now(), now())', [id, tenant, seasonOf(firstDay), gender, [into], 'open', kind, value]);
    for (const card of KEY_MOMENTS) await db.query('INSERT INTO valentine_answers (user_id, season, card_id, tenant_id, option, at) VALUES ($1, $2, $3, $4, 0, now())', [id, seasonOf(firstDay), card, tenant]);
  }
  await page.reload();
  return people.map(([id]) => id);
}
/** The pairing of that pool, as the server would have stored it. */
async function paired({ db, tenant }, firstDay, [one, other]) {
  await db.query('INSERT INTO valentine_runs (id, tenant_id, season, engine, bank, pool, pairs, nobody, low, taken, ran_at) VALUES ($1, $2, $3, $4, 1, 3, 1, 1, 0, 0, $5)', ['lookrun', tenant, seasonOf(firstDay), 'look', `${addDays(firstDay, 14)}T15:00:00Z`]);
  for (const [me, them] of [[one, other], [other, one]]) {
    await db.query('INSERT INTO valentine_results (user_id, season, tenant_id, run_id, matched, partner_user_id, shared, agreed, alike) VALUES ($1, $2, $3, $4, true, $5, $6, $6, $7)', [me, seasonOf(firstDay), tenant, 'lookrun', them, KEY_MOMENTS.length, KEY_MOMENTS.slice(0, 3)]);
  }
}

/** The second morning after the last day: matches came out yesterday, unless a later moment is pinned. */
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

const listening = (page, selector) => page.locator(`${selector}:not([aria-disabled]):not([disabled])`);
const press = (page, name) => listening(page, 'button').filter({ hasText: new RegExp(`^(${name})$`) });
/** Whether this build has the story: the one before it has a day of cards here. */
const hasStory = async (page) => (await (await api(page, '/api/v1/valentine')).json()).seat !== undefined;

/** Which side a player's story is told from comes from the account's id, new with every database: it is set here. */
const sideOf = (page, seat) => page.route('**/api/v1/valentine', async (route) => {
  const response = await route.fetch();
  const body = await response.json();
  await route.fulfill({ response, json: body.seat ? { ...body, seat } : body });
});
/** What the signed-in player has done so far, put in by hand. */
async function told({ db, tenant }, firstDay, answers) {
  const id = await idOf({ db }, PEOPLE.active);
  for (const [card, option] of Object.entries(answers)) await db.query('INSERT INTO valentine_answers (user_id, season, card_id, tenant_id, option, at) VALUES ($1, $2, $3, $4, $5, now())', [id, seasonOf(firstDay), card, tenant, option]);
}

/** The first day's four endings, by what is picked. The first is looked at all the way, and the second from the other side. */
const FIRST_DAY = [
  { seat: 'on', ending: 'getting off together', picks: [0, 0, 1, 1, 0, 1], every: true },
  { seat: 'sat', ending: 'a wave', picks: [1, 1, 2, 0, 2, 2], every: true },
  { seat: 'sat', ending: 'a number', picks: [0, 0, 0, 1, 1, 0] },
  { seat: 'on', ending: 'the stop missed', picks: [2, 0, 1, 1, 0, 3] },
];

/** From the first open to the end of day 1: the minute at the stop, who it is with, and the ride. */
async function dayOne(at) {
  const { page, settle, shoot } = at;
  const firstDay = await season(at, 1);
  const shot = async (name) => {
    await settle(page);
    await shoot(name);
  };
  await forget(at);
  await page.reload();
  await shot('the first open');
  await page.getByRole('button', { name: 'How to play' }).click();
  await listening(page, '.vr-act').first().waitFor();
  await shot('the minute at the stop');
  await page.locator('.vr-act').first().click();
  await press(page, 'Next').waitFor();
  await shot('the minute at the stop, how they took it');
  await press(page, 'Next').click();
  await listening(page, '.vr-act').first().click();
  await press(page, 'Get on the bus').waitFor();
  await shot('the minute at the stop, its end');
  await press(page, 'Get on the bus').click();
  await press(page, 'Women').waitFor();
  await shot('who, the question');
  for (const into of ['Women', 'Men', 'Nonbinary people']) await press(page, into).click();
  await press(page, 'Get on').click();
  await page.locator('.vr-who').nth(MINA).click();
  await shot('who, all nine');

  for (const ride of FIRST_DAY) {
    await forget(at);
    await told(at, firstDay, { who: MINA });
    await sideOf(page, ride.seat);
    await page.reload();
    await line(page, 'Day 1.');
    await press(page, 'Play').click();
    for (const [i, pick] of ride.picks.entries()) {
      await listening(page, '.vr-act').first().waitFor();
      const name = `day 1, ${ride.seat === 'on' ? 'getting on' : 'already there'}, moment ${i + 1}`;
      if (ride.every) await shot(name);
      await page.locator('.vr-act').nth(pick).click();
      if (i === ride.picks.length - 1) break;
      await press(page, 'Next').waitFor();
      if (ride.every) await shot(`${name}, done`);
      await press(page, 'Next').click();
    }
    await page.locator('.vr-hearts').waitFor();
    await shot(`day 1, ${ride.ending}`);
    await page.unroute('**/api/v1/valentine');
  }
}

/** Every other day, each from one side, with somebody else of the nine: all its moments and how it ends. */
async function otherDays(at) {
  const { page, settle, shoot } = at;
  const firstDay = await season(at, 14);
  for (let day = 2; day <= 14; day += 1) {
    await forget(at);
    await told(at, firstDay, { who: (day * 2) % 9 });
    await sideOf(page, day % 2 ? 'sat' : 'on');
    await page.reload();
    await page.locator('.vr--home').waitFor();
    // The days are on the front of the room once one of them is played: any one open can be picked there.
    await told(at, firstDay, Object.fromEntries(ONE_DAY.map((card) => [card, 0])));
    await page.reload();
    await page.locator('.vr-day').nth(day - 1).click();
    for (let n = 1; n <= 5; n += 1) {
      await listening(page, '.vr-act').first().waitFor();
      await settle(page);
      await shoot(`day ${day}, moment ${n}`);
      await page.locator('.vr-act').nth(n % 2).click();
      if (await press(page, 'Next').or(page.locator('.vr-hearts')).first().waitFor().then(() => press(page, 'Next').count())) await press(page, 'Next').click();
    }
    await page.locator('.vr-hearts').waitFor();
    await settle(page);
    await shoot(`day ${day}, its end`);
    await page.unroute('**/api/v1/valentine');
  }
}
/** The first day's cards. */
const ONE_DAY = ['tempo', 'ride-seat', 'ride-music', 'ride-turn', 'ride-drop', 'ride-last'];

async function story(at) {
  const { page } = at;
  if (!(await season(at, 1))) return;
  if (!(await hasStory(page))) return;
  await dayOne(at);
  await otherDays(at);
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
  const stories = await hasStory(page);
  await page.reload();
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
  if (stories) {
    // Two days in, and then the short version of the rest.
    await told(at, firstDay, { who: MINA, ...Object.fromEntries(ONE_DAY.map((card) => [card, 0])) });
    await page.reload();
    await looked('day 2 is next', 'Day 2.');
    await db.query("DELETE FROM valentine_answers WHERE card_id <> 'who'");
    await pool(at, firstDay);
    await db.query("DELETE FROM valentine_answers WHERE card_id = 'rain' AND user_id = $1", [await idOf(at, PEOPLE.active)]);
    await page.reload();
    await press(page, 'Short version').click();
    await listening(page, '.vr-act').first().waitFor();
    await settle(page);
    await shoot('the short version');
    await page.locator('.vr-act').first().click();
    await press(page, 'Done').waitFor();
    await settle(page);
    await shoot('the short version, done');
  }
  firstDay = await season(at, 3);
  await forget(at);
  if (stories) await told(at, firstDay, { who: MINA });
  await pool(at, firstDay);
  await page.getByText('You are in. Matches come out').waitFor();
  await settle(page);
  await shoot('in the pool');

  // The days are over: before the matches come out, and after.
  await forget(at);
  firstDay = await season(at, OVER, later());
  const people = await pool(at, firstDay);
  await looked('waiting', 'Matches come out');
  await paired(at, firstDay, people);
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
  await paired(at, firstDay, await pool(at, firstDay));
  await season(at, OVER);
  await page.reload();
  await page.locator('.ad-counts').nth(1).waitFor({ timeout: 10_000 });
  await settle(page);
  await shoot('after the pairing');
}

export const VALENTINE = [
  { path: '/valentine', as: 'out', walk: visitor },
  { path: '/valentine', as: 'active', walk: story },
  { path: '/valentine', as: 'active', walk: room },
  { path: '/admin/valentine', as: 'staff', walk: desk },
];
