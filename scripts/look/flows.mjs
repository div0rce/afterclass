// Afterclass — screens no address reaches (docs/TESTING.md §5.3): a step of first run, a game in play,
// a menu open. Each flow opens `path` as one person and photographs the screens it walks to.
//
//   as:    'out' (a visitor), 'new', 'active', 'staff', or 'unnamed' (signed in, no name picked yet)
//   walk:  ({ page, settle, shoot }) => ...; `await shoot('what this screen is')` takes the picture
//
// A game that is still switched off is turned on for its own flow: `games({ name: { enabled: true } })` is
// laid over the games file the stack reads, and taken off again when the flow ends. `db` and `tenant` are
// the stack's own fresh database, for a state no player can walk to in a minute (scripts/look/valentine.mjs).
//
// A feature with such screens adds its flow here in the pull request that adds them.
import { HOW_TOS } from '../how-tos.mjs';
import { LOOK, PEOPLE } from './seed.mjs';
import { VALENTINE } from './valentine.mjs';

/** The screen first run is on, once it is the one named. The character maker fills the screen, so its heading is its own. */
const step = (page, name) => page.locator('.st-slide:not([inert]) .st-title, .ch-title h1').filter({ hasText: name }).waitFor({ timeout: 10000 });

/** Whether first run is the one flow it is now; a commit from before that had a tour here, and is left alone. */
const oneFlow = (page) => page.locator('.st-panel').waitFor({ timeout: 10000 }).then(() => true, () => false);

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
];
const TRIES = {
  'm-quick': { outcome: 'beat', tally: { tried: 1, beat: 1 }, reveal: { theirs: ['rock', 'scissors', 'paper'] } },
  'm-rps': { outcome: 'missed', tally: { tried: 21, beat: 2 }, reveal: { met: ['rock', 'scissors', 'paper', 'rock', 'paper', 'rock', 'rock'] } },
};
const CAUGHT_UP = [
  { id: 'held:look', kind: 'held', game: 'daily', type: 'beat', facts: { score: 1240 }, play: {}, tried: 4, beat: 1, people: [PAL] },
  { id: 'tried:look', kind: 'tried', game: 'daily', type: 'beat', owner: PAL, facts: { score: 980 }, play: {}, outcome: 'beat' },
];
export const FLOWS = [
  // A visitor: a pixel, the email and the code.
  {
    path: '/start',
    as: 'out',
    async walk({ page, settle, shoot }) {
      if (!(await oneFlow(page))) return;
      await step(page, 'One pixel is yours.');
      await settle(page);
      await shoot('a pixel');
      await page.getByRole('button', { name: 'Gold' }).click();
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
  {
    path: '/feed',
    as: 'active',
    async walk({ page, settle, shoot }) {
      await page.route('**/api/v1/feed/mix**', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { cards: MOMENTS.map(([, card], slot) => ({ ...card, slot })), next: null, opensAt: null } }) : route.fulfill({ status: 204 })));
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
      await page.locator('.st-age-key').last().click();
      await shoot('Pick your class, answered');
      await page.locator('.st-step').getByRole('button', { name: 'Continue' }).click();

      await step(page, 'Make it you');
      await settle(page);
      await shoot('Make it you');
      await page.locator('.ch-maker').getByRole('button', { name: 'Skip' }).click();

      // This stack sends no texts, so there is no phone step (the platform suite walks it).
      await step(page, 'Say what nobody else says.');
      await settle(page);
      await shoot('the daily, tried');
      await page.getByRole('button', { name: 'Pepperoni' }).click();
      await shoot('the daily, the answer everybody gave');
      await page.getByRole('button', { name: 'Pineapple' }).click();
      await shoot('the daily, an answer of your own');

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
  // Each how-to: the picture cards behind the "?" key of its page.
  ...HOW_TOS.map(({ title, page: path }) => ({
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
      const tabs = page.locator('.ch-tab');
      if (!(await tabs.first().waitFor({ timeout: 10000 }).then(() => true, () => false))) return; // a commit from before there was a maker
      for (const tab of await tabs.all()) {
        await tab.click();
        await settle(page);
        await shoot(`maker, ${((await tab.textContent()) ?? '').trim().toLowerCase()}`);
      }
      await page.getByRole('tab', { name: 'Headwear' }).click();
      await page.locator('.ch-option', { hasText: /^Hijab$/ }).click();
      await page.getByRole('tab', { name: 'Hair' }).click();
      await settle(page);
      await shoot('maker, hair under a hijab');
    },
  },
  // The room behind its keys (docs/ROOM.md §12). Nothing here is saved: a piece is picked, not moved.
  {
    path: '/room',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const dock = (name) => page.locator('.rm-dock-key', { hasText: name });
      await page.locator('.rm-view').waitFor({ timeout: 10000 });
      for (const sheet of ['Pieces', 'Paint', 'Door', 'Grow']) {
        await dock(sheet).click();
        await settle(page);
        await shoot(sheet);
        await page.getByRole('button', { name: 'Close' }).click();
      }
      await page.getByRole('button', { name: 'Desk Chair', exact: true }).click();
      await settle(page);
      await shoot('a piece picked');
      await page.getByRole('button', { name: 'Desk Chair', exact: true }).click();
      await page.getByRole('button', { name: 'See under the loft' }).click();
      await settle(page);
      await shoot('under the loft');
    },
  },
  ...VALENTINE,
];
