// Fat Sandwich: a student's run, and the practice round somebody new is taught in.
const ready = async (t, page) => {
  await t.go(page, `${t.WEB}/sandwich`);
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.click();
  await page.locator('.fat-dock').waitFor();
  return play;
};

export async function intoPlay(t) {
  const { page } = await t.player();
  await ready(t, page);
  await page.locator('[data-quit]').waitFor();
  return { page, cost: 'This run is not scored.' };
}

export const also = [
  {
    name: 'the practice round',
    intoPlay: async (t) => {
      const page = await t.visitor();
      // Everybody in this walk has seen every how-to (how-tos.mjs). This one has not seen this.
      await page.addInitScript(() => {
        for (const key of Object.keys(globalThis.localStorage)) if (key.startsWith('ac.how.sandwich.')) globalThis.localStorage.removeItem(key);
      });
      const play = await ready(t, page);
      await page.getByRole('button', { name: 'Skip', exact: true }).waitFor();
      return {
        page,
        // Nothing is lost by leaving it, so nothing is asked: the way out is Skip, and Back presses it.
        way: 'own',
        out: async ({ say }) => say('Back pressed Skip: the lobby is back', await play.waitFor({ timeout: 5000 }).then(() => true, () => false)),
      };
    },
  },
];
