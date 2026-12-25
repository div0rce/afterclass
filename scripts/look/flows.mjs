// Afterclass — screens no address reaches (docs/TESTING.md §5.3): a step of first run, a game in play,
// a menu open. Each flow opens `path` as one person and photographs the screens it walks to.
//
//   as:    'out' (a visitor), 'new', 'active', 'staff', or 'unnamed' (signed in, no name picked yet)
//   walk:  ({ page, settle, shoot }) => ...; `await shoot('what this screen is')` takes the picture
//
// A feature with such screens adds its flow here in the pull request that adds them.

// ---- Playable moments (docs/MOMENTS.md) --------------------------------------------------------------
// Which card a player is dealt is a draw, so the reel is answered here with one of each: what is
// photographed is how each game's moment is drawn, before a try and after. That the real reel deals
// them, and that a try counts, is walked by scripts/e2e-platform.mjs.
const PAL = { handle: 'lookpal' };
const moment = (id, more) => ({ id, slot: 0, kind: 'moment', moment: id, owner: PAL, facts: {}, tally: { tried: 0, beat: 0 }, relation: null, hook: { kind: 'plain' }, play: {}, ...more });
const MOMENTS = [
  ['a daily score to beat', moment('m-daily', { game: 'daily', type: 'beat', facts: { score: 1240 }, tally: { tried: 7, beat: 0 }, hook: { kind: 'unbeaten', tried: 7 } })],
  ['ground on Quad', moment('m-quad', { game: 'quad', type: 'turf', facts: { held: 41 }, play: { part: 'top-left' } })],
  ['a winning hand', moment('m-quick', { game: 'quick', type: 'ghost', owner: { handle: 'W'.repeat(24) }, facts: { streak: 12 }, hook: { kind: 'streak', n: 12 } })],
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
];
