// Afterclass — Drunk Deadline for the look check (docs/DEADLINE.md §7): the door each person meets, the lobby, every
// step of a round and both ends. The game is off, so it is on only while its flow runs. The server's answers are
// given here (a seed, a place today) and the page's own clock is moved by hand, so a round is the same round
// every time. That the real server deals, refuses and scores is walked by scripts/e2e-deadline.mjs.
import { pathToFileURL } from 'node:url';
import { withGames } from '../e2e-games-file.mjs';
import { lookedAt, offered } from './next-game.mjs';
import { LOOK } from './seed.mjs';

const SEED = 11;
// Each side plays by its own rules: the page of the commit this branch left has the version of that commit.
const side = process.env.LOOK_APP ? new URL('../../../../packages/core/dist/index.js', pathToFileURL(`${process.env.LOOK_APP}/`)) : new URL('../../packages/core/dist/index.js', import.meta.url);
const { deadline: dl } = await import(side.href);
const VERSION = dl.RULES.version;
/** The five nights, on a side that has them. */
const NIGHTS = dl.TROUBLES ?? [];
const HOP = 200;
const card = (handle) => ({ handle, displayName: null, look: LOOK, level: 3, title: null, verified: true });
const HOME = { open: true, name: 'Drunk Deadline', best: 840, today: 610, color: '#cc0033', words: null, nights: { tonight: 1, beaten: [0, 3] }, top: [{ place: 1, player: card('lookpal'), score: 905, you: false }, { place: 2, player: card('lookactive'), score: 610, you: true }] };
const SHELF = [{ key: 'deadline', cover: 'deadline', name: 'DRUNK DEADLINE', tagline: 'It’s 11:57. Submit it.', when: 'Play anytime', url: '/deadline' }];

const answer = (page, home) => page.route('**/api/v1/runs/deadline', (route) => (
  route.request().method() === 'POST' ? route.fulfill({ status: 201, json: { id: 'lookrun', seed: home.seed ?? SEED, version: VERSION } }) : route.fulfill({ json: { ...HOME, ...home } })
));

/** The flow, unless this is a commit from before there was a game. */
const opened = (walk) => async (tools) => {
  const { page } = tools;
  // An address the site does not have is sent somewhere else, not answered with a 404.
  const there = await page.request.get(new URL('/deadline', page.url()).href);
  if (!there.ok() || new URL(there.url()).pathname !== '/deadline') return;
  if (!(await withGames({ deadline: { enabled: true } }, () => walk(tools)))) throw new Error('AFTERCLASS_GAMES_FILE does not name a copy of the games file');
};

const door = (path, as, name, home) => ({
  path,
  as,
  walk: opened(async ({ page, settle, shoot }) => {
    if (home) await answer(page, home);
    await page.reload();
    await page.locator('.dl-door').waitFor();
    await settle(page);
    await shoot(name);
  }),
});

/** Time passes only when told to: the game is drawn from the page's clock. */
const held = async (page) => {
  await page.clock.install({ time: new Date('2027-01-15T17:00:00Z') });
  await page.clock.pauseAt(new Date('2027-01-15T17:01:00Z'));
  // In hops the game catches up on in one drawing (it waits where it was after a quarter of a second), with a moment
  // after each for the page to say what changed: the next press is then decided by the same words every time.
  return async (ms) => {
    for (let left = ms; left > 0; left -= HOP) await page.clock.fastForward(Math.min(HOP, left));
    await page.waitForTimeout(40);
  };
};

const round = (name, play, home = {}) => ({
  path: '/deadline',
  as: 'active',
  walk: opened(async ({ page, shoot }) => {
    const { playWithMouse } = await import('../e2e-deadline.mjs');
    await answer(page, home);
    await page.route('**/api/v1/runs/deadline/lookrun', (route) => route.fulfill({ json: { score: 847, before: 840, place: 2, of: 9 } }));
    await offered(page, 'bus');
    const pass = await held(page);
    // Nothing on this page waits on the network but the door, so a little time is enough to be let in.
    await page.goto(page.url());
    const until = async (locator) => {
      for (let i = 0; i < 60 && !(await locator.isVisible()); i += 1) {
        await pass(100);
        await page.waitForTimeout(50);
      }
    };
    const key = page.getByRole('button', { name: 'Play', exact: true });
    await until(key);
    await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/v1/runs/deadline')), key.click()]);
    await page.waitForTimeout(400); // the round is set up, and not a tick of it has passed
    await pass(200);
    await page.locator('.dl-cue').waitFor();
    if ((await play({ page, pass, shoot, playWithMouse })) === 'left') return;
    await page.locator('.dl-over').waitFor();
    await pass(3000);
    await lookedAt(page);
    await shoot(name);
  }),
});

export const DEADLINE = [
  door('/deadline', 'out', 'a visitor at the door'),
  door('/deadline', 'active', 'asked for an age', { open: false, standing: 'age' }),
  door('/deadline', 'active', 'turned away', { open: false, standing: 'minor' }),
  {
    path: '/deadline',
    as: 'active',
    walk: opened(async ({ page, settle, shoot }) => {
      await answer(page, {});
      // The check asks for reduced motion, and the lobby is one held picture then.
      await page.reload();
      await page.getByRole('button', { name: 'Play', exact: true }).waitFor();
      await settle(page);
      await shoot('the lobby');
      await answer(page, { name: 'Deadline', nights: { tonight: 0, beaten: [] }, best: null, today: null, top: [] });
      await page.reload();
      await page.getByRole('button', { name: 'Play', exact: true }).waitFor();
      await settle(page);
      await shoot('the lobby as the iPhone app names it');
    }),
  },
  {
    path: '/arcade',
    as: 'active',
    walk: opened(async ({ page, settle, shoot }) => {
      await page.route('**/api/v1/arcade/adults', (route) => route.fulfill({ json: { shelf: SHELF } }));
      await page.reload();
      await page.locator('[data-adult] svg').waitFor();
      await settle(page);
      await shoot('with the game for adults');
    }),
  },
  round('submitted', ({ page, pass, shoot, playWithMouse }) => playWithMouse(page, SEED, { sleep: pass, seen: async (step) => shoot(`step ${step}`) })),
  round('late', async ({ pass, shoot }) => {
    await pass(40_000);
    await shoot('asleep on the keyboard');
    await pass(51_500);
    await shoot('the email');
    await pass(16_000);
    await shoot('the answer');
    await pass(5_000);
  }),
  {
    path: '/deadline',
    as: 'active',
    walk: opened(async ({ page, shoot }) => {
      const { beTaught } = await import('../e2e-deadline.mjs');
      await answer(page, {});
      const pass = await held(page);
      await page.goto(page.url());
      const play = page.getByRole('button', { name: 'Play', exact: true });
      for (let i = 0; i < 60 && !(await play.isVisible()); i += 1) await pass(100);
      // A commit from before there was a practice round has no key for one.
      const key = page.getByRole('button', { name: 'How to play' });
      if (!(await key.count())) return;
      await key.click();
      await pass(1000);
      const lines = await beTaught(page, { sleep: pass, seen: async (line) => shoot(`the practice round, ${line}`) });
      if (lines.at(-1) !== 'end') throw new Error(`the practice round never ended: ${lines.join(', ')}`);
    }),
  },
  // What is wrong on each of the five nights, at the step where it matters.
  ...NIGHTS.map((trouble, i) => round(`the night of the ${trouble}`, async ({ page, pass, shoot, playWithMouse }) => {
    const seed = 10 + i;
    const until = { cat: 'write', dark: 'write', fan: 'file', tabs: 'tabs', phone: 'write' }[trouble];
    const steps = await playWithMouse(page, seed, { sleep: pass, until });
    if (steps.at(-1) !== until) throw new Error(`the night of the ${trouble} never got to ${until}: ${steps.join(', ')}`);
    if (trouble === 'dark') for (let n = 0; n < 40 && !(await page.locator('.dl-stage[data-dark]').count()); n += 1) await pass(200);
    if (trouble === 'phone') for (let n = 0; n < 40 && !/phone/.test((await page.locator('.dl-cue').textContent()) ?? ''); n += 1) await pass(200);
    await pass(400);
    await shoot(`the night of the ${trouble}`);
    return 'left';
  }, { seed: 10 + i })),
];
