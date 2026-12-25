// Afterclass — screens no address reaches (docs/TESTING.md §5.3): a step of first run, a game in play,
// a menu open. Each flow opens `path` as one person and photographs the screens it walks to.
//
//   as:    'out' (a visitor), 'new', 'active', 'staff', or 'unnamed' (signed in, no name picked yet)
//   walk:  ({ page, settle, shoot }) => ...; `await shoot('what this screen is')` takes the picture
//
// A feature with such screens adds its flow here in the pull request that adds them.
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
