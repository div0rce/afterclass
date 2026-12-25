// Afterclass — screens no address reaches (docs/TESTING.md §5.3): a step of first run, a game in play,
// a menu open. Each flow opens `path` as one person and photographs the screens it walks to.
//
//   as:    'out' (a visitor), 'new', 'active', 'staff', 'app' (the active player in the iPhone app), or 'unnamed'
//          (signed in, no name picked yet)
//   walk:  ({ page, settle, shoot, db }) => ...; `await shoot('what this screen is')` takes the picture. `db` is
//          the stack's own fresh database, for a state no player can walk to in a minute.
//
// A feature with such screens adds its flow here in the pull request that adds them.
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

/**
 * Quad in play: a pixel picked, the color mixer open, then a hand of two power-ups beside a full battery and
 * beside one that is counting down (the widest it gets). A hand takes dozens of pixels to earn, so it is dealt.
 */
async function quadInPlay({ page, settle, shoot, db }) {
  const board = page.locator('canvas.quad-canvas');
  const box = await board.boundingBox();
  await board.click({ position: { x: (10.5 * box.width) / 40, y: (8.5 * box.height) / 30 } });
  await page.locator('.quad-color-grid > .quad-swatch').nth(3).click();
  await page.locator('.quad-place[data-state="ready"]').waitFor({ timeout: 8000 });
  await settle(page);
  await shoot('a pixel picked');
  await page.getByRole('button', { name: 'Custom color editor' }).click();
  await page.locator('#quad-custom-color-editor').waitFor({ timeout: 5000 });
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
  { path: '/canvas', as: 'active', walk: quadInPlay },
  { path: '/canvas', as: 'app', walk: quadInPlay },
];
