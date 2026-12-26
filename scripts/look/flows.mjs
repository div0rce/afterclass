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
import { LOOK, PEOPLE, SHOP_TOKEN } from './seed.mjs';
import { VALENTINE } from './valentine.mjs';

/** Every card of the tour, with its scene played out. The reel scrolls inside itself, one card to a screen. */
async function tour({ page, settle, shoot }, cards) {
  await page.locator('.st-tour .fd-card').first().waitFor({ timeout: 10000 });
  const words = await page.locator('.fd-card .fd-word').allTextContents();
  if (words.length !== cards) throw new Error(`the tour has ${words.length} cards and ${cards} were expected: ${words.join(' > ')}`);
  for (const [n, word] of words.entries()) {
    await page.locator('.fd').evaluate((el, at) => el.scrollTo({ top: el.querySelectorAll('.fd-card')[at].offsetTop }), n);
    // The scene starts when the card has arrived, a moment after the scroll.
    await page.locator('.fd-card').nth(n).and(page.locator('[data-on]')).waitFor({ timeout: 5000 });
    await settle(page);
    await shoot(`tour, ${word.trim()}`);
  }
}

/** The step first run is on, once it is the one named. The character maker fills the screen, so its heading is its own. */
const step = (page, name) => page.locator('.st-head h1, .ch-title h1').filter({ hasText: name }).waitFor({ timeout: 10000 });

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
  // A visitor's tour ends on the way in.
  { path: '/start', as: 'out', walk: (at) => tour(at, 8) },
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
  // A new account: the tour, setup, quitting halfway and coming back to the same step, and the seat at the end.
  {
    path: '/start',
    as: 'unnamed',
    async walk(at) {
      const { page, settle, shoot } = at;
      await tour(at, 7);
      await page.getByRole('button', { name: 'Pick your name' }).click();
      await page.locator('.st-progress').waitFor({ timeout: 10000 });
      await settle(page);
      await shoot('name, empty');
      await page.locator('#st-handle').fill('W'.repeat(24));
      await page.locator('#st-name-hint').filter({ hasText: /free|taken/ }).waitFor({ timeout: 8000 });
      await shoot('name, 24 characters');
      await page.locator('#st-handle').fill('lookactive');
      await page.locator('#st-name-hint').filter({ hasText: 'taken' }).waitFor({ timeout: 8000 });
      await shoot('name, taken');
      await page.locator('#st-handle').fill(`lookwalk${page.viewportSize().width}`);
      await page.locator('#st-name-hint').filter({ hasText: 'is free' }).waitFor({ timeout: 8000 });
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
      await page.locator('.st-class-go').click();

      await step(page, /Make it you|Pick a look/); // "Pick a look" in a commit from before there were characters
      await settle(page);
      await shoot('Make it you');
      await page.locator('.st-step, .ch-top').getByRole('button', { name: /Skip|Continue/ }).first().click();

      // This stack sends no texts, so there is no phone step (the platform suite walks it).
      await step(page, 'Bring friends?');
      await settle(page);
      await shoot('Bring friends?');
      await page.locator('.st-step').getByRole('button', { name: 'Done' }).click();
      await page.locator('.st-tour-end').waitFor({ timeout: 10000 });
      await settle(page);
      await shoot('the last screen');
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
    // A shop's register before it counts: nothing connected, no discount yet, signed out (docs/SPONSORS.md §16).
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
];
