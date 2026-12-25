// Afterclass — screens no address reaches (docs/TESTING.md §5.3): a step of first run, a game in play,
// a menu open. Each flow opens `path` as one person and photographs the screens it walks to.
//
//   as:    'out' (a visitor), 'new', 'active', 'staff', or 'unnamed' (signed in, no name picked yet)
//   walk:  ({ page, settle, shoot }) => ...; `await shoot('what this screen is')` takes the picture
//
// A feature with such screens adds its flow here in the pull request that adds them.
import { paintedPhoto } from '../painted-photo.mjs';
import { PEOPLE } from './seed.mjs';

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

export const FLOWS = [
  // A visitor's tour ends on the way in.
  { path: '/start', as: 'out', walk: (at) => tour(at, 8) },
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
      await page.locator('.st-step, .ch-lead, .ch-top').getByRole('button', { name: /Skip|Continue/ }).first().click();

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
