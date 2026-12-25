// Afterclass — screens no address reaches (docs/TESTING.md §5.3): a step of first run, a game in play,
// a menu open. Each flow opens `path` as one person and photographs the screens it walks to.
//
//   as:    'out' (a visitor), 'new', 'active', 'staff', or 'unnamed' (signed in, no name picked yet)
//   walk:  ({ page, settle, shoot }) => ...; `await shoot('what this screen is')` takes the picture
//
// A feature with such screens adds its flow here in the pull request that adds them.
import { HOW_TOS } from '../how-tos.mjs';
import { PEOPLE } from './seed.mjs';

/** The screen first run is on, once it is the one named. The character maker fills the screen, so its heading is its own. */
const step = (page, name) => page.locator('.st-slide:not([inert]) .st-title, .ch-title h1').filter({ hasText: name }).waitFor({ timeout: 10000 });

/** Whether first run is the one flow it is now; a commit from before that had a tour here, and is left alone. */
const oneFlow = (page) => page.locator('.st-panel').waitFor({ timeout: 10000 }).then(() => true, () => false);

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
];
