// Afterclass — screens no address reaches (docs/TESTING.md §5.3): a step of first run, a game in play,
// a menu open. Each flow opens `path` as one person and photographs the screens it walks to.
//
//   as:    'out' (a visitor), 'new', 'active', 'staff', 'app' (the active player in the iPhone app), or 'unnamed'
//          (signed in, no name picked yet)
//   walk:  ({ page, settle, shoot, db }) => ...; `await shoot('what this screen is')` takes the picture. `db` is
//          the stack's own fresh database, for a state no player can walk to in a minute.
//
// A game that is still switched off is turned on for its own flow: `games({ name: { enabled: true } })` is
// laid over the games file the stack reads, and taken off again when the flow ends. `db` and `tenant` are
// the stack's own fresh database, for a state no player can walk to in a minute (scripts/look/valentine.mjs).
//
// A feature with such screens adds its flow here in the pull request that adds them.
import { LESSON_MARK, beTaught, deal, drawHall, exam, holdClock } from '../e2e-exam.mjs';
import { withGames } from '../e2e-games-file.mjs';
import { HOW_TOS } from '../how-tos.mjs';
import { paintedPhoto } from '../painted-photo.mjs';
import { freshPaint } from './drawn.mjs';
import { PARTY } from './party.mjs';
import { PHONES } from './phones.mjs';
import { PREGAME } from './pregame.mjs';
import { LOOK, PEOPLE, SHOP_TOKEN } from './seed.mjs';
import { GROUND } from './ground.mjs';
import { VALENTINE } from './valentine.mjs';
import { DEADLINE } from './deadline.mjs';
import { SANDWICH } from './sandwich.mjs';
import { IN_PLAY, askedFirst } from './in-play.mjs';
import { NEXT_GAME, lookedAt, offered } from './next-game.mjs';

/** The screen first run is on, once it is the one named. The character maker fills the screen, so its heading is its own. */
const step = (page, name) => page.locator('.st-slide:not([inert]) .st-title, .ch-title h1').filter({ hasText: name }).waitFor({ timeout: 10000 });

/** Whether first run is the one flow it is now; a commit from before that had a tour here, and is left alone. */
const oneFlow = (page) => page.locator('.st-panel').waitFor({ timeout: 10000 }).then(() => true, () => false);

/** Whether first run opens on Afterclass, or still (a commit from before that) on a game's own step. */
const opening = async (page) => {
  const key = page.locator('.st-slide:not([inert])').getByRole('button', { name: /^(Hop on|Take your seat|I have an account)$/ });
  await key.waitFor({ timeout: 10000 });
  return /^(Hop on|Take your seat)$/.test(await key.textContent());
};

// ---- Playable moments (docs/MOMENTS.md) --------------------------------------------------------------
// Which card a player is dealt is a draw, so the reel is answered here with one of each: what is
// photographed is how each game's moment is drawn, before a try and after. That the real reel deals
// them, and that a try counts, is walked by scripts/e2e-platform.mjs.
const PAL = { handle: 'lookpal', look: LOOK };
const moment = (id, more) => ({ id, slot: 0, kind: 'moment', moment: id, owner: PAL, facts: {}, tally: { tried: 0, beat: 0 }, relation: null, hook: { kind: 'plain' }, play: {}, ...more });
const MOMENTS = [
  ['a daily score to beat', moment('m-daily', { game: 'daily', type: 'beat', facts: { score: 1240 }, tally: { tried: 7, beat: 0 }, hook: { kind: 'unbeaten', tried: 7 } })],
  ['ground on Quad', moment('m-quad', { game: 'quad', type: 'turf', facts: { held: 41 }, play: { part: 'top-left' } })],
  ['a winning hand', moment('m-quick', { game: 'quick', type: 'ghost', owner: { handle: 'W'.repeat(24), look: LOOK }, facts: { streak: 12 }, hook: { kind: 'streak', n: 12 } })],
  ['a match with seven throws left', moment('m-rps', { game: 'rps', type: 'replay', facts: { behind: 2 }, hook: { kind: 'comeback', behind: 2 }, play: { mine: 0, theirs: 2, need: 3, throws: 7 } })],
  ['a hundred and twenty days together', moment('m-ground', { game: 'ground', type: 'beat', facts: { score: 120 }, play: { how: 'together', computer: false } })],
];
// The place on Quad's board, from below the other player and from above: whoever is higher stands beside the keys.
const RANKS = [
  ['the next place up', { id: 'b-behind', kind: 'board', board: { id: 'quad.placed', name: 'Quad this week', unit: 'pixels' }, rank: 14, score: 90, gap: 3, ahead: false, other: PAL }],
  ['the first place kept', { id: 'b-ahead', kind: 'board', board: { id: 'quad.placed', name: 'Quad this week', unit: 'pixels' }, rank: 1, score: 90, gap: 1, ahead: true, other: PAL }],
];
const TRIES = {
  'm-quick': { outcome: 'beat', tally: { tried: 1, beat: 1 }, reveal: { theirs: ['rock', 'scissors', 'paper'] } },
  'm-rps': { outcome: 'missed', tally: { tried: 21, beat: 2 }, reveal: { met: ['rock', 'scissors', 'paper', 'rock', 'paper', 'rock', 'rock'] } },
};
const CAUGHT_UP = [
  { id: 'held:look', kind: 'held', game: 'daily', type: 'beat', facts: { score: 1240 }, play: {}, tried: 4, beat: 1, people: [PAL] },
  { id: 'tried:look', kind: 'tried', game: 'daily', type: 'beat', owner: PAL, facts: { score: 980 }, play: {}, outcome: 'beat' },
];
/**
 * Quad in play: a pixel picked, the color mixer open, then a hand of two power-ups beside a full battery and
 * beside one that is counting down (the widest it gets). A hand takes dozens of pixels to earn, so it is dealt.
 */
async function quadInPlay({ page, settle, shoot, db }) {
  const board = page.locator('canvas.quad-canvas');
  await page.locator('canvas.quad-canvas[aria-busy="false"]').waitFor({ timeout: 15000 });
  const box = await board.boundingBox();
  // Inside the seeded picture, so the tag on a phone has a painter's color to name.
  const [x, y] = [box.x + (19.5 / 40) * box.width, box.y + (14.5 / 30) * box.height];
  if (page.viewportSize().width < 600) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await page.locator('.quad-color-grid > .quad-swatch').nth(3).click();
  await page.locator('.quad-place[data-state="ready"]').waitFor({ timeout: 8000 });
  await settle(page);
  await shoot('a pixel picked');
  await page.getByRole('button', { name: /Mix a color|Custom color editor/ }).click(); // the second name is from before December 25
  await page.locator('#quad-mixer, #quad-custom-color-editor').waitFor({ timeout: 5000 });
  await settle(page);
  await shoot('the color mixer');

  const me = `${PEOPLE.active}@rutgers.edu`;
  try {
    for (const charges of [3, 1]) {
      await db.query(
        `INSERT INTO quad_player_state(canvas_id, user_id, tenant_id, powerups, spent_at, refills, updated_at)
         SELECT board.id, me.id, board."tenantId", ARRAY['second_wind', 'shield'], now(),
                (SELECT COALESCE(jsonb_agg(jsonb_build_array(ms, ms + 3600000)), '[]'::jsonb)
                 FROM (SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS ms FROM generate_series(1, 3 - $2::int)) AS spent), now()
         FROM "User" me, "Canvas" board WHERE me.email = $1 AND board.id = 'look_now'
         ON CONFLICT (canvas_id, user_id) DO UPDATE SET powerups = excluded.powerups, spent_at = excluded.spent_at, refills = excluded.refills`,
        [me, charges],
      );
      await page.reload();
      await page.locator('.quad-game-dock .quad-slot').nth(1).waitFor({ timeout: 10000 });
      await settle(page);
      await shoot(`two power-ups in hand, ${charges} of 3 charges`);
    }
  } finally {
    await db.query(`DELETE FROM quad_player_state WHERE canvas_id = 'look_now' AND user_id = (SELECT id FROM "User" WHERE email = $1)`, [me]);
  }
}

/**
 * Eyes Down, one moment of a run at a time (docs/EYES_DOWN.md §6). Each is the same run to the tick, played
 * beside the page by the game's own rules, and then the page's loop is stopped where it stands.
 */
const EXAM = [
  ['leaning over', (s) => s.act === 'peek' && s.arms[s.side].open],
  ['a mark', (s) => s.phase === 'graded' && exam.bot(s) !== null],
  ['filming', (s) => s.exam === 2 && s.act === 'film' && s.shots >= 2],
  ['a friend wrote back', (s) => s.exam === 3 && s.mail > 0],
  ['a straight face', (s) => s.phase === 'face' && s.wait < exam.FACE - 15, { bold: true }],
  ['caught', null, { bold: true }],
].map(([name, until, how]) => ({
  path: '/exam',
  as: 'out',
  async walk({ page, settle, shoot }) {
    const play = page.locator('.ex-doors').getByRole('button', { name: /^Play/ });
    if (!(await play.waitFor({ timeout: 10000 }).then(() => true, () => false))) return; // a commit from before the game had two ways in
    await holdClock(page);
    await page.reload();
    await play.waitFor({ timeout: 10000 });
    const run = await deal(page, play, { kit: {} });
    await drawHall(page, false);
    if (!(await run.play(until, how))) throw new Error(`Eyes Down never got to ${name}`);
    await drawHall(page, true);
    await run.frame();
    if (!until) await page.locator('.ex-gpa').waitFor({ timeout: 5000 });
    await page.evaluate(() => {
      globalThis.requestAnimationFrame = () => 0;
      // The hall holds still now, so it is compared like anything else, and so is what lies over it.
      globalThis.document.querySelector('.ex-canvas').removeAttribute('data-look');
    });
    await page.clock.runFor(1000); // a word on its way up is gone
    await page.clock.resume();
    await settle(page);
    await freshPaint(page);
    await shoot(name);
  },
}));

/** Eyes Down teaching itself: the first thing it says, the word after the first answer copied, and its last key. */
const EXAM_TAUGHT = [['the first thing it teaches', 'peek'], ['letting go, taught', 'again'], ['the end of its first play', 'end']].map(([name, step]) => ({
  path: '/exam',
  as: 'out',
  async walk({ page, settle, shoot }) {
    const play = page.locator('.ex-doors').getByRole('button', { name: /^Play/ });
    if (!(await play.waitFor({ timeout: 10000 }).then(() => true, () => false))) return; // a commit from before the game had two ways in
    await holdClock(page);
    await page.addInitScript((mark) => globalThis.localStorage.removeItem(mark), LESSON_MARK);
    await page.reload();
    await play.waitFor({ timeout: 10000 });
    await deal(page, play, { kit: {} });
    if (!(await page.locator('.fp').count())) return; // and from before it taught itself
    await drawHall(page, false);
    if (!(await beTaught(page, step))) throw new Error(`Eyes Down's first play never got to ${step}`);
    await drawHall(page, true);
    await page.clock.fastForward(100);
    await page.evaluate(() => {
      globalThis.requestAnimationFrame = () => 0;
      globalThis.document.querySelector('.ex-canvas').removeAttribute('data-look');
    });
    await page.clock.runFor(1000);
    await page.clock.resume();
    await settle(page);
    await shoot(name);
  },
}));

// ---- Home (docs/HOUSEHOLD.md) ------------------------------------------------------------------------
/** Whether this commit has the household's page at all. */
const atHome = (page) => page.locator('.hh-front').waitFor({ timeout: 10000 }).then(() => true, () => false);
/** A tap scrolls the page to it. The room is painted only while it is in sight, so the picture is taken from the top. */
const fromTheTop = async (page, settle) => {
  await page.evaluate(() => globalThis.scrollTo(0, 0));
  await settle(page);
};

async function homeOpened({ page, settle, shoot }) {
  if (!(await atHome(page))) return;
  await page.getByRole('button', { name: /^Dishes/ }).click();
  await page.locator('.hh-photo img').waitFor({ timeout: 10000 });
  await fromTheTop(page, settle);
  await shoot('a chore with its photo');
  await page.getByRole('button', { name: /^Trash/ }).click();
  await page.getByRole('button', { name: 'Swap', exact: true }).click();
  await page.getByRole('button', { name: 'Add a cost' }).click();
  await page.getByRole('button', { name: /^Food/ }).last().click();
  await page.getByRole('button', { name: 'Move out' }).click();
  await fromTheTop(page, settle);
  await shoot('a swap, a cost, a jar and moving out');
  await page.getByRole('button', { name: 'Edit' }).click();
  await fromTheTop(page, settle);
  await shoot('the list being changed');
}

/** What only days can bring, written into the tables and taken out again: a swap asked for, dust, a whole week. */
async function homeThroughTheWeek({ page, settle, shoot, db, games }) {
  if (!(await atHome(page))) return;
  const show = async (name) => {
    await page.reload();
    await atHome(page);
    await settle(page);
    await shoot(name);
  };
  const week = (await db.query('SELECT id, household_id, day, done_at, user_id, swap_for_id, swap_by_id FROM household_turns')).rows;
  const home = week[0].household_id;
  const back = async () => {
    for (const t of week) await db.query('UPDATE household_turns SET day = $2, done_at = $3, user_id = $4, swap_for_id = $5, swap_by_id = $6 WHERE id = $1', [t.id, t.day, t.done_at, t.user_id, t.swap_for_id, t.swap_by_id]);
    await db.query('UPDATE households SET buff_until = NULL WHERE id = $1', [home]);
  };
  try {
    await db.query("UPDATE household_turns mine SET swap_for_id = theirs.id, swap_by_id = theirs.user_id FROM household_turns theirs WHERE mine.common = 'dishes' AND theirs.common = 'trash'");
    await show('a swap to answer');
    await back();
    await db.query("UPDATE household_turns SET day = (day::date - 7)::text WHERE common IN ('trash', 'fridge', 'bathroom')");
    await show('dust where chores slipped');
    await back();
    await db.query('UPDATE household_turns SET done_at = now()');
    await db.query("UPDATE households SET buff_until = now() + interval '7 days', buff_percent = 10 WHERE id = $1", [home]);
    await show('a whole week');
    await back();
    games({ household: { enabled: false } });
    await page.reload();
    await page.getByText('Not open yet').waitFor({ timeout: 10000 });
    await settle(page);
    await shoot('switched off');
  } finally {
    await back();
  }
}

/** Nobody's roommate yet, then asked in. */
async function homeBefore({ page, settle, shoot, db }) {
  if (!(await atHome(page))) return;
  await db.query("INSERT INTO household_invites(household_id, user_id, by_user_id, created_at) SELECT household_id, $1, user_id, now() FROM household_members WHERE user_id = $2", [`look_${PEOPLE.fresh}`, `look_${PEOPLE.active}`]);
  try {
    await page.reload();
    await page.getByRole('button', { name: 'Move in' }).waitFor({ timeout: 10000 });
    await settle(page);
    await shoot('asked in');
  } finally {
    await db.query('DELETE FROM household_invites WHERE user_id = $1', [`look_${PEOPLE.fresh}`]);
  }
}

// ---- Not on the List and What's on (docs/HOUSE.md, docs/CLUBS.md) ------------------------------------
// A try is drawn by the server and the hall race is a week of the calendar, so both are answered here.
const HOUSE = { id: 'theta-nu-couch', name: 'Theta Nu Couch', real: false, keptOut: 41, tries: 2, best: 400, yours: false };
const RUN = { id: 'look', house: { id: HOUSE.id, name: HOUSE.name }, tries: 3, best: 400, guard: 'computer', phase: 'pick', left: 600_000, spot: 0, open: [0, 1, 2], items: [], trail: [], score: 0, result: null, hint: 2 };
const PAST = { pick: 1, guard: 0, moved: false };
const TRIES_AT_A_HOUSE = [
  ['the first spot', RUN],
  ['hands full at the way in', { ...RUN, spot: 2, items: ['pizza'], open: [0, 2], trail: [PAST, { ...PAST, pick: 0, guard: 2 }], score: 200, hint: 0 }],
  ['caught on the stairs', { ...RUN, phase: 'over', left: undefined, spot: 3, trail: [PAST, PAST, { ...PAST, pick: 2 }, { pick: 1, guard: 1, moved: true }], score: 300, result: 'caught', hint: null }],
  ['in', { ...RUN, phase: 'over', left: undefined, spot: 4, trail: [PAST, PAST, { ...PAST, pick: 2 }, PAST, { ...PAST, pick: 2 }], items: ['pizza'], score: 1000, best: 1000, result: 'in', hint: null }],
];
const DOOR = { id: 'look', phase: 'move', left: 600_000, spot: 1, open: [0, 1, 2], items: [], trail: [PAST], score: 100, result: null, post: 0, hint: 2, canMove: true };
const AT_THE_DOOR = [
  ['nobody at your door', { waiting: null, run: null }],
  ['someone at your door', { waiting: { id: 'look', left: 600_000 }, run: null }],
  ['you heard something', { waiting: null, run: DOOR }],
];
const answerWith = (page, path, body) => page.route(path, (route) => route.fulfill({ json: body }));
/** Whether this commit has the page at all. */
const has = async (page, selector) => page.locator(selector).first().waitFor({ timeout: 10000 }).then(() => true, () => false);

async function triesAtAHouse({ page, settle, shoot }) {
  if (!(await has(page, '.hs-house'))) return;
  for (const [name, run] of TRIES_AT_A_HOUSE) {
    await page.unrouteAll();
    await answerWith(page, '**/api/v1/list', { houses: [HOUSE], run });
    await answerWith(page, '**/api/v1/list/runs/look', run);
    await offered(page, 'ground');
    await page.reload();
    await page.locator('.hs-way').nth(2).waitFor({ timeout: 10000 });
    if (run.phase === 'over') await lookedAt(page);
    await settle(page);
    await shoot(name);
    // A try on its clock is not left by accident (docs/FRONTEND.md §9h): the cross asks, once, over the first spot.
    if (name === TRIES_AT_A_HOUSE[0][0]) await askedFirst({ page, settle, shoot }, page.locator('button.hs-quit'), `${name}, asked before leaving`);
  }
  for (const [name, door] of AT_THE_DOOR) {
    await page.unrouteAll();
    await answerWith(page, '**/api/v1/list', { houses: [{ ...HOUSE, id: 'crew:look', name: 'Look House', real: true, yours: true, tries: 0, best: 0 }, HOUSE], run: null });
    await answerWith(page, '**/api/v1/list/door', door);
    await page.reload();
    await page.locator(door.run ? '.hs-way' : '.hs-porch').first().waitFor({ timeout: 10000 });
    await settle(page);
    await shoot(name);
  }
}

const HALLS = [['Oak Hall', 18240, 64], ['Elm Hall', 15110, 71], ['The Quad', 9020, 22], ['Somewhere else', 4400, 12]].map(([name, total, players], i) => ({ id: `h${i}`, name, total, players, rank: i + 1 }));
const RACES = [
  ['the hall race', { state: 'on', firstDay: '2027-01-19', lastDay: '2027-01-25', halls: HALLS, mine: { hall: { id: 'h1', name: 'Elm Hall' }, counting: true, tickets: 340, place: 7 } }],
  ['the hall race, before a hall is picked', { state: 'soon', firstDay: '2027-01-19', lastDay: '2027-01-25', halls: [], mine: { hall: null, counting: false, tickets: 0, place: null } }],
];
async function whatsOn({ page, settle, shoot }) {
  if (!(await has(page, '.wo-card'))) return;
  await page.getByRole('button', { name: 'Post an event' }).click();
  await settle(page);
  await shoot('posting an event');
  const real = await (await page.request.get(new URL('/api/v1/whats-on', page.url()).href)).json();
  for (const [name, race] of RACES) {
    await page.unrouteAll();
    await answerWith(page, '**/api/v1/whats-on', { ...real, race, crew: { slug: 'look-crew', name: 'Look Crew', kind: 'house', door: true } });
    await page.reload();
    await page.locator('.wo-race').waitFor({ timeout: 10000 });
    await settle(page);
    await shoot(name);
  }
}

export const FLOWS = [
  { path: '/list', as: 'active', walk: triesAtAHouse },
  { path: '/whats-on', as: 'active', walk: whatsOn },
  // A visitor: the opening, the email and the code.
  {
    path: '/start',
    as: 'out',
    async walk({ page, settle, shoot }) {
      if (!(await oneFlow(page))) return;
      if (await opening(page)) {
        await settle(page);
        await shoot('the opening');
        await page.getByRole('button', { name: /^(Hop on|Take your seat)$/ }).click();
      } else {
        // A commit from before Dec 26 opened on a pixel to place.
        await page.getByRole('button', { name: 'I have an account' }).click();
      }
      await step(page, 'Your seat is open.');
      await settle(page);
      await shoot('the email');
      await page.getByLabel('University email').fill(`look${page.viewportSize().width}@rutgers.edu`);
      await page.getByRole('button', { name: 'Email me a code' }).click();
      await step(page, 'Check your email.');
      await settle(page);
      await shoot('the code');
      await page.getByLabel('Six-digit code from the email').fill('123');
      await shoot('the code, half typed');
    },
  },
  // An account from before Afterclass was 18 and over, and one that had said it is under 18 (ADR-0059). Nothing is saved.
  {
    path: '/start',
    as: 'active',
    async walk({ page, settle, shoot }) {
      for (const [name, age] of [['the 18 and over line', 'adult'], ['the 18 and over line, under 18', 'minor']]) {
        await page.unroute('**/api/v1/account');
        await page.route('**/api/v1/account', async (route) => {
          if (route.request().method() !== 'GET') return route.fallback();
          const real = await (await route.fetch()).json();
          return route.fulfill({ json: { ...real, details: { ...real.details, age, ageLine: false } } });
        });
        await page.goto(new URL('/start', page.url()).href);
        // A commit from before the line has no such step, and sends the account on.
        if (!(await page.locator('.st-title').filter({ hasText: '18 and over' }).waitFor({ timeout: 8000 }).then(() => true, () => false))) return;
        await settle(page);
        await shoot(name);
      }
    },
  },
  {
    path: '/feed',
    as: 'active',
    async walk({ page, settle, shoot }) {
      await page.route('**/api/v1/feed/mix**', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { cards: [...MOMENTS, ...RANKS].map(([, card], slot) => ({ ...card, slot })), next: null, opensAt: null } }) : route.fulfill({ status: 204 })));
      // The daily one is refused: a try that was not stored keeps the reader on the card, told why.
      await page.route('**/api/v1/moments/m-daily/try', (route) => route.fulfill({ status: 429, json: { error: { code: 'RATE_LIMITED', message: 'Too fast. Wait a moment and try again.' } } }));
      await page.route('**/api/v1/moments/*/try', (route) => route.request().url().includes('m-daily') ? route.fallback() : route.fulfill({ json: TRIES[route.request().url().split('/').at(-2)] ?? { outcome: 'open', tally: { tried: 0, beat: 0 } } }));
      await page.route('**/api/v1/feed', async (route) => {
        const real = await (await route.fetch()).json();
        await route.fulfill({ json: { ...real, cards: [...real.cards.slice(0, 1), ...CAUGHT_UP] } });
      });
      await page.reload();
      await settle(page);
      const onto = async (card) => {
        await card.waitFor({ timeout: 8000 });
        await card.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
        await settle(page);
      };
      await onto(page.locator('.fd-card[data-kind="held"]'));
      await shoot('players went for yours');
      await onto(page.locator('.fd-card[data-kind="tried"]'));
      await shoot('how your try ended');
      for (const [i, [name, { moment: id }]] of MOMENTS.entries()) {
        const card = page.locator('.fd-card[data-kind="moment"]').nth(i);
        await onto(card);
        await shoot(name);
        if (id === 'm-daily') {
          await card.locator('.fd-key').click();
          await card.locator('.fd-line[role="status"]').waitFor({ timeout: 8000 });
          await shoot(`${name}, not stored`);
        }
        if (!TRIES[id]) continue;
        for (let left = await card.locator('.fx-throws [data-empty="true"]').count(); left > 0; left -= 1) await card.locator('.fd-pick').nth(left % 3).click();
        await shoot(`${name}, picked`);
        await card.locator('.fd-key').click();
        await card.locator('.fx-met').waitFor({ timeout: 8000 });
        await settle(page);
        await shoot(`${name}, played`);
      }
      for (const [i, [name]] of RANKS.entries()) {
        await onto(page.locator('.fd-card[data-kind="board"]').nth(i));
        await shoot(name);
      }
    },
  },
  // A new account: setup, quitting halfway and coming back to the same step, and the seat at the end.
  {
    path: '/start',
    as: 'unnamed',
    async walk({ page, settle, shoot }) {
      if (!(await oneFlow(page))) return;
      await step(page, 'Pick your name');
      await settle(page);
      await shoot('name, empty');
      await page.locator('#st-handle').fill('W'.repeat(24));
      await page.locator('#st-name-hint').filter({ hasText: /yours|Taken/ }).waitFor({ timeout: 8000 });
      await settle(page);
      await shoot('name, 24 characters');
      await page.locator('#st-handle').fill('lookactive');
      await page.locator('#st-name-hint').filter({ hasText: 'Taken' }).waitFor({ timeout: 8000 });
      await settle(page);
      await shoot('name, taken');
      await page.locator('#st-handle').fill(`lookwalk${page.viewportSize().width}`);
      await page.locator('#st-name-hint').filter({ hasText: 'yours' }).waitFor({ timeout: 8000 });
      await page.getByRole('button', { name: 'Continue' }).click();

      await step(page, 'Pick your class');
      await settle(page);
      await shoot('Pick your class');
      // Quitting here and opening another page has to lead back here, not to the start and not past it.
      await page.goto(new URL('/arcade', page.url()).href);
      await step(page, 'Pick your class');
      await settle(page);
      await shoot('Pick your class, after quitting and coming back');
      await page.locator('.st-later').click();
      await page.locator('.st-year').last().click();
      // A commit from before the 18 and over line asked here.
      const age = page.locator('.st-age-key').last();
      if (await age.count()) await age.click();
      await shoot('Pick your class, answered');
      await page.locator('.st-step').getByRole('button', { name: 'Continue' }).click();

      await step(page, 'Make it you');
      await settle(page);
      await shoot('Make it you');
      await page.locator('.ch-maker').getByRole('button', { name: 'Skip' }).click();

      // This stack sends no texts, so there is no phone step (the platform suite walks it).
      // A commit from before Dec 26 taught the daily first.
      const before = page.getByRole('button', { name: 'Pineapple' });
      await page.locator('.st-picks').or(before).first().waitFor({ timeout: 10000 });
      if (await before.count()) await before.click();
      await step(page, 'This room is yours.');
      await settle(page);
      await shoot('the room, empty');
      await page.getByRole('button', { name: 'Desk' }).click();
      await page.getByRole('button', { name: 'Fern' }).click();
      await shoot('the room, two pieces in');
      await page.locator('.st-step').getByRole('button', { name: 'Done' }).click();

      await step(page, "You're in");
      await settle(page);
      await shoot('the last screen');
    },
  },
  // Each how-to: the picture cards behind the "?" key of its page. A game taught in a practice round has none, and a flow of its own.
  ...HOW_TOS.filter((how) => !how.played).map(({ title, page: path }) => ({
    path,
    as: 'active',
    async walk({ page, settle, shoot }) {
      const key = page.getByRole('button', { name: title });
      if ((await key.count()) === 0) return; // a commit from before there was a how-to
      await key.click({ timeout: 8000 });
      const cards = page.locator('dialog.ht[open] .fd-card');
      await cards.first().waitFor({ timeout: 8000 });
      for (let i = 0; i < (await cards.count()); i += 1) {
        if (i > 0) await cards.nth(i - 1).locator('.fd-key').click();
        await page.waitForTimeout(600);
        await settle(page);
        const word = await cards.nth(i).locator('.fd-word').textContent();
        // One card to a screen: the one named has to fill the row it is in.
        const off = await cards.nth(i).evaluate((el) => Math.round(el.getBoundingClientRect().left - el.parentElement.getBoundingClientRect().left));
        if (Math.abs(off) > 2) throw new Error(`the card "${word}" is not the one on the screen (${off}px off)`);
        await shoot(`${title[0].toLowerCase()}${title.slice(1)}, ${word}`);
      }
    },
  })),
  {
    // The arcade with each other game on its stage: before launch Quad is on top, so no address shows them.
    path: '/',
    as: 'out',
    async walk({ page, settle, shoot }) {
      const off = { enabled: false };
      const on = { enabled: true };
      for (const [name, games] of [
        ['Rock Paper Scissors', { quad: off, rps: on, bracket: off }],
        ['The Bracket', { quad: off, rps: off, bracket: on }],
      ]) {
        const changed = await withGames(games, async () => {
          await page.reload();
          await settle(page);
          await shoot(`${name} on top`);
        });
        if (!changed) throw new Error('AFTERCLASS_GAMES_FILE does not name a copy of the games file');
      }
    },
  },
  {
    // Each "what next" note a player can get (ADR-0021), said by their character on the stage (ADR-0066).
    // Which one is the server's choice, and a fresh database has nothing painted over and nothing on sale,
    // so the flow answers for it.
    path: '/arcade',
    as: 'active',
    async walk({ page, settle, shoot }) {
      let card = null;
      await page.route('**/api/v1/next', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ decisionId: 'look', card }) }));
      const place = (x, y, cells, painters) => ({ x, y, w: 16, h: 16, cells, painters, latestAt: Date.now() - 30_000 });
      for (const [name, next] of [
        ['nothing to say', null],
        ['no pixel today', { kind: 'play_quad' }],
        ['pixels painted over', { kind: 'territory', cells: 1200 }],
        ['Quad Pulse', { kind: 'territory', cells: 14, pulse: { regions: [place(104, 56, 8, 3), place(32, 192, 4, 2), place(224, 8, 1, 1)], more: 1 } }],
        ['the Afterclass+ offer', { kind: 'plus_offer' }],
        ['the store offer', { kind: 'store_offer' }],
        ['a next step in another game', { kind: 'play_game', game: 'bus', name: 'Last Bus', line: "You haven't caught today's bus.", sub: 'The whole campus gets the same one.', key: "Play today's", href: '/bus?run=today' }],
      ]) {
        card = next;
        await page.reload();
        if (card) {
          // The bubble on the stage, or the band over the games on the side of the check that still has one.
          // One that shows: Quad Pulse's places stand twice in the page, and a phone hides the first of them.
          const said = page.locator('.os-say:visible, .ac-whatnext:visible').first().waitFor({ timeout: 10000 });
          // A commit from before a game's next step was a note says nothing for it, and has nobody on a stage.
          if (card.kind === 'play_game' && (await page.locator('.os-host').count()) === 0) await said.catch(() => {});
          else await said;
        }
        await settle(page);
        await shoot(name);
      }
    },
  },
  {
    // Quad's stage where the campus's own board has enough on it (ADR-0061): its last placements, and the line
    // that says so. Nobody has painted that much of a fresh database, so the flow answers for it.
    path: '/arcade',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const width = 64, height = 64, blocks = 8;
      const board = Array.from({ length: width * height }, (_, i) => 1 + ((Math.floor((i % width) / blocks) * 3 + Math.floor(i / width / blocks) * 5) % 7));
      const placements = Array.from({ length: 1200 }, (_, n) => [(n * 2741) % board.length, 1 + (n % 7)]).flat();
      const war = { width, height, colors: ['#F4F4F4', '#e4003b', '#ffb800', '#2456ff', '#12a150', '#111111', '#ffffff', '#8a3ffc'], board, placements };
      await page.route('**/api/v1/quad/war', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ war }) }));
      await page.reload();
      await settle(page);
      await shoot("the campus's own war");
    },
  },
  {
    // The Style tray on your own profile, and each cut of the card tried on (docs/PROFILES.md §5b).
    path: `/u/${PEOPLE.active}`,
    as: 'active',
    async walk({ page, settle, shoot }) {
      const style = page.getByRole('button', { name: 'Style' });
      if ((await style.count()) === 0) return; // a commit from before there was a tray
      await style.click();
      await shoot('style tray');
      await page.getByRole('radio', { name: 'Ember' }).click();
      for (const cut of ['Ticket stub', 'Photo corners', 'Marquee']) {
        await page.getByRole('radio', { name: cut }).click();
        await settle(page);
        await shoot(cut);
      }
    },
  },
  {
    // The character maker, tab by tab (docs/CHARACTER.md §4).
    path: '/character',
    as: 'active',
    async walk({ page, settle, shoot }) {
      // The groups and their parts; one row of tabs in a commit from before there were groups.
      const groups = page.locator('.ch-tabs > button');
      if (!(await groups.first().waitFor({ timeout: 10000 }).then(() => true, () => false))) return; // a commit from before there was a maker
      const word = async (tab) => ((await tab.textContent()) ?? '').trim().toLowerCase();
      for (const group of await groups.all()) {
        await group.click();
        const parts = await page.locator('.ch-parts > button').all();
        if (parts.length === 0) {
          await settle(page);
          await shoot(`maker, ${await word(group)}`);
        }
        for (const part of parts) {
          await part.click();
          await settle(page);
          await shoot(`maker, ${await word(group)}: ${await word(part)}`);
        }
      }
      const open = async (...names) => {
        for (const name of names) await page.locator('.ch-tabs > button, .ch-parts > button').filter({ hasText: new RegExp(`^${name}$`) }).last().click();
      };
      const grouped = (await page.locator('.ch-parts').count()) > 0;
      await open(...(grouped ? ['Face', 'Mouth'] : ['Face']));
      const down = page.getByRole('button', { name: 'Mouth down' });
      if ((await down.count()) > 0) {
        await down.click();
        await down.click();
        await settle(page);
        await shoot('maker, the mouth as low as it goes');
      }
      await open(...(grouped ? ['Hair', 'Headwear'] : ['Headwear']));
      await page.locator('.ch-option', { hasText: /^Hijab$/ }).click();
      await open('Hair');
      await settle(page);
      await shoot('maker, hair under a hijab');
      await open('Start');
      const own = page.getByRole('button', { name: 'Your photo' });
      if ((await own.count()) === 0) return; // a commit from before a photo could start one
      await own.click();
      await page.locator('.ch-frame--ask').waitFor();
      await settle(page);
      await shoot('photo, the ask');
      await page.locator('.ch-selfie input[type=file]').last().setInputFiles({ name: 'painted.png', mimeType: 'image/png', buffer: paintedPhoto() });
      await page.locator('.ch-frame--fit').waitFor();
      await settle(page);
      await shoot('photo, in the oval');
      await page.getByRole('button', { name: 'Use this' }).click();
      await page.locator('.ch-offered').waitFor();
      await settle(page);
      await shoot('photo, who is closest');
    },
  },
  // The shop, aisle by aisle, and its tray (docs/FRONTEND.md §9d-3). Nothing is bought.
  {
    path: '/shop',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const keys = page.locator('.sp-aisles [role=tab]');
      if (!(await keys.first().waitFor({ timeout: 10000 }).then(() => true, () => false))) return; // a commit from before it had aisles
      const goTo = async (key) => {
        const aisle = await key.getAttribute('aria-controls');
        await key.click();
        await page.locator(`#${aisle}:not([inert])`).waitFor(); // the aisle at rest is the only one that can be reached
        await settle(page);
        return page.locator(`#${aisle} [data-item]`).first();
      };
      const tray = page.locator('.sp-tray[open]');
      const away = async () => {
        await page.keyboard.press('Escape');
        await tray.waitFor({ state: 'hidden' });
      };
      for (const key of await keys.all()) {
        const name = ((await key.textContent()) ?? '').trim();
        const first = await goTo(key);
        await shoot(name);
        await first.click();
        await tray.waitFor();
        await settle(page);
        await shoot(`${name}, the first thing up close`);
        await away();
      }
      await goTo(keys.first());
      await page.locator('[data-item="freezes"]').click();
      await tray.waitFor();
      await settle(page);
      await shoot('the streak freeze');
      await away();
      // The two presses, up to the one that would spend.
      await goTo(page.locator('#sp-key-paint'));
      await page.locator('#sp-paint .sp-slot').filter({ has: page.locator('[data-tone="price"]') }).first().click();
      await page.getByRole('button', { name: 'Buy', exact: true }).click();
      await settle(page);
      await shoot('asked before it spends');
      await away();
    },
  },
  // Blackout's card on the feed (docs/BLACKOUT.md): below the first screen, so the page's own picture never reaches it.
  ...['new', 'active'].map((as) => ({
    path: '/feed',
    as,
    async walk({ page, settle, shoot }) {
      const card = page.locator('.fd-card[data-kind="blackout"]');
      // The reel loads more cards as it is read.
      for (let turn = 0; turn < 12 && (await card.count()) === 0; turn += 1) {
        await page.locator('.fd').evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
        await page.waitForTimeout(400);
      }
      await card.first().waitFor({ timeout: 5000 });
      await card.first().evaluate((el) => el.closest('.fd').scrollTo({ top: el.offsetTop }));
      await settle(page);
      await shoot('Blackout card');
    },
  })),
  {
    // What a member's club has on, in their feed the day of it (docs/CLUBS.md §2).
    path: '/feed',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const card = page.locator('.fd-card[data-kind="club"]');
      for (let turn = 0; turn < 12 && (await card.count()) === 0; turn += 1) {
        await page.locator('.fd').evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
        await page.waitForTimeout(400);
      }
      if ((await card.count()) === 0) return; // a commit from before there were clubs
      await card.first().evaluate((el) => el.closest('.fd').scrollTo({ top: el.offsetTop }));
      await settle(page);
      await shoot("a club's event");
    },
  },
  {
    // A shop's deal: what it asks before it starts, and the cashier's screen (docs/SPONSORS.md §9.1). Nothing is
    // used here: the first is closed again, and the second was started by the seed.
    path: '/you',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const deals = page.locator('.ac-coupons');
      await deals.waitFor({ timeout: 10000 });
      const activate = deals.getByRole('button', { name: 'Activate' });
      if ((await activate.count()) === 0) return; // a commit from before a deal could be activated
      await activate.click();
      await page.locator('.shc[open] .shc-how').waitFor({ timeout: 5000 });
      await settle(page);
      await shoot('a deal, before it starts');
      await page.getByRole('button', { name: 'Not yet' }).click();
      await deals.getByRole('button', { name: 'Show it' }).click();
      await page.locator('.shc[open] .shc-clock').waitFor({ timeout: 5000 });
      await settle(page);
      await shoot('a deal, for the cashier');
    },
  },
  {
    // A shop's register before it counts: nothing connected, no discount yet, signed out (docs/SPONSORS.md §19).
    // Only the answer about the register is written here; the plan is the seed's.
    path: `/partners/plan/${SHOP_TOKEN}`,
    as: 'out',
    async walk({ page, settle, shoot }) {
      for (const [state, name] of [['off', 'before the register is connected'], ['no_discount', 'a register with no discount yet'], ['lost', 'a register that signed us out']]) {
        await page.route('**/api/v1/partners/plan/*', async (route) => {
          const real = await (await route.fetch()).json();
          if (!real.months) return route.fulfill({ json: real }); // a commit from before the register
          await route.fulfill({ json: { ...real, months: real.months.map((m) => ({ ...m, sales: null })), register: { kind: 'square', state } } });
        });
        await page.reload();
        await settle(page);
        await shoot(name);
        await page.unroute('**/api/v1/partners/plan/*');
      }
    },
  },
  // The room behind its keys (docs/ROOM.md §12). Nothing here is saved: a piece is picked, not moved.
  {
    path: '/room',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const dock = (name) => page.locator('.rm-dock-key', { hasText: name });
      await page.locator('.rm-view').waitFor({ timeout: 10000 });
      for (const row of ['Pieces', 'Paint', 'Door', 'Grow']) {
        await dock(row).click();
        await settle(page);
        await shoot(row);
        await page.getByRole('button', { name: 'Close' }).click();
      }
      await page.getByRole('button', { name: 'Desk Chair', exact: true }).click();
      await settle(page);
      await shoot('a piece picked');
      await page.getByRole('button', { name: 'Desk Chair', exact: true }).click();
      await page.getByRole('button', { name: 'See under the loft' }).click();
      await settle(page);
      await shoot('under the loft');
      await page.getByRole('button', { name: 'See under the loft' }).click();
      // Something from the shop, tried and put back: nothing is bought.
      await dock('Pieces').click();
      await page.getByRole('button', { name: /^Try / }).first().click();
      await settle(page);
      await shoot('trying a piece from the shop');
      await dock('Put back').click();
      await page.getByRole('button', { name: 'Close' }).click();
      await dock('Paint').click();
      await page.getByRole('button', { name: /^Try / }).first().click();
      await settle(page);
      await shoot('trying a floor from the shop');
      await page.getByRole('button', { name: 'Close' }).click();
      await page.getByRole('button', { name: 'See under the loft' }).click();
      await page.getByRole('button', { name: 'See the whole building' }).click();
      await settle(page);
      await shoot('the whole hall');
      await page.getByRole('button', { name: 'See the whole building' }).click();
      await dock('Door').click();
      await page.locator('.rm-slot--named', { hasText: 'Hall' }).click();
      await page.locator('.hl-hall .hl-name').first().waitFor({ timeout: 10000 });
      await settle(page);
      await shoot('Where do you live?');
      await page.getByRole('button', { name: 'Close' }).click();
      // What opens the rest of Afterclass (docs/ROOM.md §13), each with its row.
      const thing = (place) => page.locator(`.rm-view button[data-place="${place}"]`);
      if ((await thing('laptop').count()) === 0) return; // a commit from before the room opened anything
      for (const place of ['laptop', 'board', 'window', 'you']) {
        await thing(place).click();
        await settle(page);
        await shoot(`behind the ${place}`);
        await page.getByRole('button', { name: 'Close' }).click();
      }
      await page.getByRole('button', { name: "What's here" }).click();
      await settle(page);
      await shoot("What's here");
    },
  },
  {
    // Your own profile (docs/PROFILES.md §5b): edited on the card, with the account behind a gear. Nothing is saved.
    path: '/you',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const edit = page.getByRole('button', { name: 'Edit profile' });
      if (!(await edit.waitFor({ timeout: 10000 }).then(() => true, () => false))) return; // a commit from before the card was edited here
      await edit.click();
      await page.getByRole('radio', { name: 'Marquee' }).click();
      await settle(page);
      await shoot('editing, with a look tried');
      await page.getByRole('button', { name: 'Cancel' }).click();
      await page.getByRole('button', { name: 'Your account' }).click();
      await settle(page);
      await shoot('the gear');
    },
  },
  // Home, where roommates keep up a place (docs/HOUSEHOLD.md §7). The seed left them in the middle of their week.
  { path: '/home', as: 'active', walk: homeOpened },
  { path: '/home', as: 'app', walk: homeOpened },
  { path: '/home', as: 'active', walk: homeThroughTheWeek },
  { path: '/home', as: 'new', walk: homeBefore },
  {
    path: '/home/room',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const dock = page.locator('.rm-dock-key', { hasText: 'Pieces' });
      if (!(await dock.waitFor({ timeout: 10000 }).then(() => true, () => false))) return; // a commit from before it
      await dock.click();
      await settle(page);
      await shoot('Pieces');
      await page.getByRole('button', { name: 'Close' }).click();
      await page.locator('.rm-view .rm-piece').first().click();
      await settle(page);
      await shoot('a piece picked');
    },
  },
  ...VALENTINE,
  ...PARTY,
  ...PHONES,
  ...PREGAME,
  ...GROUND,
  { path: '/canvas', as: 'active', walk: quadInPlay },
  { path: '/canvas', as: 'app', walk: quadInPlay },
  {
    // The first play: the practice round stands still at its first step, and at the one with the guard's places.
    path: '/squirrels',
    as: 'out',
    async walk({ page, settle, shoot }) {
      const key = page.getByRole('button', { name: 'How to play' });
      if (!(await key.waitFor({ timeout: 10000 }).then(() => true, () => false)) || (await key.getAttribute('aria-haspopup'))) return; // a commit from before it was played
      // Who stands where depends on how many frames the lawn got, so here every frame is a fifth of a second,
      // and for a picture time stands still: the same lesson to the hair on any machine, and a slow one is through it in a quarter of the frames.
      await page.addInitScript(() => {
        const draw = globalThis.requestAnimationFrame.bind(globalThis);
        let at = 0;
        globalThis.heldAt = null;
        performance.now = () => globalThis.heldAt ?? at;
        globalThis.requestAnimationFrame = (step) => draw(() => step((at += 200)));
      });
      await page.reload();
      await key.waitFor();
      const hold = (on) => page.evaluate((to) => { globalThis.heldAt = to; }, on ? 1e7 : null);
      await key.click();
      const says = (line) => page.getByText(line, { exact: true }).waitFor({ timeout: 90000 });
      const press = async (name, line) => {
        for (let i = 0; i < 20 && (await page.getByText(line, { exact: true }).count()); i += 1) {
          const at = await page.locator(`[data-teach="${name}"]`).boundingBox();
          if (at) await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
          await page.waitForTimeout(250);
        }
      };
      await says('Tap it before it eats your fries');
      await page.waitForTimeout(3000); // the squirrel is out to where it waits
      await hold(true);
      await page.waitForTimeout(700);
      await settle(page);
      await shoot('the practice round, its first step');
      await hold(false);
      await press('target', 'Tap it before it eats your fries');
      await says('Acorns. Send a squirrel at theirs');
      await press('card-sprinter', 'Acorns. Send a squirrel at theirs');
      await says('Tap the beagle, then a gold ring');
      const at = await page.locator('[data-teach="guard"]').boundingBox();
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      await page.waitForTimeout(1500);
      await hold(true);
      await page.waitForTimeout(700);
      await settle(page);
      await shoot('the practice round, where a guard can go');
    },
  },
  {
    // A lost practice match. The lawn and the counts behind the result differ from match to match, so they are put out of sight.
    path: '/squirrels',
    as: 'out',
    async walk({ page, settle, shoot }) {
      const play = page.getByRole('button', { name: 'Play', exact: true });
      if (!(await play.waitFor({ timeout: 10000 }).then(() => true, () => false))) return; // a commit from before there was a game
      await play.click();
      await page.locator('.sq-clock').filter({ hasText: /^1:2/ }).waitFor({ timeout: 15000 }); // past the count-in
      await page.getByRole('button', { name: 'Give up' }).click();
      // The question's own yes (docs/FRONTEND.md §9h). On a commit from before the question, the key's second press.
      await page.locator('[data-quit-yes]').or(page.getByRole('button', { name: 'Sure?' })).click();
      await page.locator('.sq-verdict').waitFor({ timeout: 10000 });
      // The drawing stops first: a canvas out of sight has nothing to hold it back, and without a graphics card
      // the drawings pile up for so long that Chrome refuses the pictures after this one.
      await page.evaluate(() => { globalThis.requestAnimationFrame = () => 0; });
      await page.locator('.sq-canvas, .sq-top, .sq-dock, .sq-count').evaluateAll((els) => els.forEach((el) => { el.style.visibility = 'hidden'; }));
      await settle(page);
      await shoot('a lost practice match');
    },
  },
  {
    // A practice run that missed the first bus. What the crowd did differs from run to run, so the stop and the counts are put out of sight.
    path: '/bus',
    as: 'out',
    async walk({ page, settle, shoot }) {
      const play = page.getByRole('button', { name: 'Play', exact: true });
      if (!(await play.waitFor({ timeout: 10000 }).then(() => true, () => false))) return; // a commit from before there was a game
      await page.clock.install();
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
      await play.click();
      const over = page.locator('.lb-over');
      // Away from the doors until they shut, 25 seconds in. The page's clock is moved by hand: a run adds nothing for
      // a frame longer than a quarter of a second, and with two sites being photographed at once most of them are.
      for (let i = 0; i < 300 && (await over.count()) === 0; i += 1) {
        await page.keyboard.press('ArrowDown');
        await page.clock.fastForward(150);
      }
      await over.waitFor({ timeout: 1000 });
      await page.clock.resume();
      await page.evaluate(() => { globalThis.requestAnimationFrame = () => 0; }); // as above
      await page.locator('.lb-canvas, .lb-fx, .lb-top, .lb-big, .lb-stats dd, .lb-score small').evaluateAll((els) => els.forEach((el) => { el.style.visibility = 'hidden'; }));
      await settle(page);
      await shoot('a missed bus');
    },
  },
  {
    // The practice round that teaches the game, waiting for the first shove. Everything on its stage stands still but the people breathing.
    path: '/bus',
    as: 'out',
    async walk({ page, settle, shoot }) {
      const again = page.getByRole('button', { name: 'How to play' });
      await page.getByRole('button', { name: 'Play', exact: true }).waitFor({ timeout: 10000 }).catch(() => null);
      if (!(await again.count())) return; // a commit from before it taught itself
      await again.click();
      await page.locator('.fp[data-step=shove]').waitFor();
      await page.waitForTimeout(1500);
      await page.evaluate(() => { globalThis.requestAnimationFrame = () => 0; }); // as above
      await page.locator('.lb-canvas, .lb-fx, .lb-big, .lb-here').evaluateAll((els) => els.forEach((el) => { el.style.visibility = 'hidden'; }));
      await settle(page);
      await shoot('the first play');
    },
  },
  {
    // The first-person moment: what is asked, and the breath to fill. Who stands there differs, so the crowd is out of sight.
    path: '/bus',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const play = page.getByRole('button', { name: 'Play', exact: true });
      if (!(await play.waitFor({ timeout: 10000 }).then(() => true, () => false)) || !(await page.locator('.lb-shelf').count())) return; // a commit from before there were any
      await page.clock.install();
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 60_000);
      await play.click();
      const stage = page.locator('.lb-stage');
      for (let i = 0; i < 900 && (await stage.getAttribute('data-rage')) === null; i += 1) {
        const again = page.getByRole('button', { name: 'Again' });
        if (await again.isEnabled({ timeout: 50 }).catch(() => false)) await again.click();
        await page.keyboard.press((await stage.getAttribute('data-cue')) === 'tap' ? 'Space' : 'ArrowUp');
        await page.clock.fastForward(100);
      }
      await page.locator('.lb-stage[data-rage=scream]').waitFor({ timeout: 1000 });
      await page.evaluate(() => { globalThis.requestAnimationFrame = () => 0; }); // as above
      await page.locator('.lb-canvas, .lb-fx, .lb-top, .lb-big, .lb-here').evaluateAll((els) => els.forEach((el) => { el.style.visibility = 'hidden'; }));
      await page.evaluate(() => globalThis.document.getAnimations().forEach((a) => a.cancel()));
      await settle(page);
      await shoot('too much');
    },
  },
  ...EXAM,
  ...EXAM_TAUGHT,
  ...SANDWICH,
  // The deal calculator when the percent is too much for the shop's numbers (docs/SPONSORS.md §8.3).
  {
    path: '/partners/deal',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const food = page.getByLabel('Food cost', { exact: true });
      if (!(await food.waitFor({ timeout: 10000 }).then(() => true, () => false))) return; // a commit from before there was a calculator
      await food.fill('60');
      await page.getByLabel('Percent off', { exact: true }).fill('30');
      await settle(page);
      await shoot('too steep');
    },
  },
  ...DEADLINE,
  ...IN_PLAY,
  // A player's own next step in each game, and the line under a finished round (docs/FEED.md §7.15).
  ...NEXT_GAME,
];
