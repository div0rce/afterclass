// Eyes Down: a student's sitting in their own year, today's exam, and the practice round that teaches the game.
const sat = (name, cost) => async (t) => {
  const { page } = await t.player();
  await t.go(page, `${t.WEB}/exam`);
  await page.locator('.ex-doors').getByRole('button', { name }).click();
  await page.locator('.ex-paper').waitFor();
  return { page, cost };
};
export const intoPlay = sat(/^Play/, 'You lose the credits from this run.');

export const also = [
  { name: "today's exam", intoPlay: sat(/^Today/, 'This exam is not scored.') },
  {
    name: 'the practice round',
    intoPlay: async (t) => {
      const page = await t.visitor();
      await t.go(page, `${t.WEB}/exam`);
      await page.getByRole('button', { name: 'How to play' }).click();
      await page.locator('.fp').getByRole('button', { name: 'Skip' }).waitFor();
      return {
        page,
        // No quit key while the coach is talking: the way out is Skip, and Back presses it.
        way: 'own',
        out: async ({ say }) => say('Back pressed Skip: the lobby is back', await page.locator('.ex-doors').waitFor({ timeout: 5000 }).then(() => true, () => false)),
      };
    },
  },
];
