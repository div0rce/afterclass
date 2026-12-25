// Afterclass — screens no address reaches (docs/TESTING.md §5.3): a step of first run, a game in play,
// a menu open. Each flow opens `path` as one person and photographs the screens it walks to.
//
//   as:    'out' (a visitor), 'new', 'active', 'staff', or 'unnamed' (signed in, no name picked yet)
//   walk:  ({ page, settle, shoot }) => ...; `await shoot('what this screen is')` takes the picture
//
// A feature with such screens adds its flow here in the pull request that adds them.
import { HOW_TOS } from '../how-tos.mjs';
import { PEOPLE } from './seed.mjs';

export const FLOWS = [
  {
    path: '/start',
    as: 'unnamed',
    async walk({ page, settle, shoot }) {
      await page.locator('.st-progress').waitFor({ timeout: 10000 });
      await shoot('name, empty');
      await page.locator('#st-handle').fill('W'.repeat(24));
      await page.locator('#st-name-hint').filter({ hasText: /free|taken/ }).waitFor({ timeout: 8000 });
      await shoot('name, 24 characters');
      await page.locator('#st-handle').fill('lookactive');
      await page.locator('#st-name-hint').filter({ hasText: 'taken' }).waitFor({ timeout: 8000 });
      await shoot('name, taken');
      const own = `lookwalk${page.viewportSize().width}`;
      await page.locator('#st-handle').fill(own);
      await page.locator('#st-name-hint').filter({ hasText: 'is free' }).waitFor({ timeout: 8000 });
      await page.getByRole('button', { name: 'Continue' }).click();
      const seen = ['Pick your name'];
      for (let i = 0; i < 8; i += 1) {
        const heading = await page
          .locator('.st-head h1')
          .filter({ hasNotText: new RegExp(`^(${seen.join('|').replace(/[?.*+()[\]]/g, '\\$&')})$`) })
          .first()
          .textContent({ timeout: 8000 })
          .catch(() => null);
        if (!heading) break;
        seen.push(heading.trim());
        await settle(page);
        await shoot(heading.trim());
        // The phone step needs a texted code and the last step leaves first run; the platform suite walks both.
        if (heading.trim() === 'Verify your phone' || heading.trim() === 'Bring friends?') break;
        if (heading.trim() === 'Pick your class') {
          await page.locator('.st-year').last().click();
          await page.locator('.st-age-key').last().click();
          await shoot(`${heading.trim()}, answered`);
        }
        await page.locator('.st-step').getByRole('button', { name: /Skip|Got it|Continue/ }).first().click();
      }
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
        await shoot(`${title[0].toLowerCase()}${title.slice(1)}, ${await cards.nth(i).locator('.fd-word').textContent()}`);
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
];
