// Squirrels: a match that counts, the few seconds of looking for somebody to play it with, and the count-in.

/** A student plays the computer straight away, and the match is rated. */
export async function intoPlay(t) {
  const { page } = await t.player();
  const versus = async () => {
    await t.go(page, `${t.WEB}/squirrels`);
    await page.getByRole('radio', { name: 'Computer' }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await t.until(() => t.text(page.locator('.sq-clock')), (clock) => clock !== '');
  };
  // Given up during the count-in, the 3.5 seconds before a match starts: the match is over at once, and not
  // when the count ends (docs/DUELS.md §5). Nothing else is taken then, so this key once did nothing.
  await versus();
  const asked = Date.now();
  await page.locator('button[data-quit]').click();
  await page.locator('dialog[data-quit-ask] [data-quit-yes]').click();
  const over = await page.locator('.sq-verdict').waitFor({ timeout: 2500 }).then(() => true, () => false);
  t.check('squirrels: giving up during the count-in ends the match at once', over, `${Date.now() - asked} ms`);
  await versus();
  return { page, cost: 'This match counts as a loss.' };
}

export const also = [
  {
    // Nobody else is looking, and the computer steps in after six seconds: Back is tried well inside them.
    name: 'looking for a match',
    intoPlay: async (t) => {
      const { page } = await t.friend(0);
      await t.go(page, `${t.WEB}/squirrels`);
      const play = page.getByRole('button', { name: 'Play', exact: true });
      await play.click();
      await page.getByRole('button', { name: 'Cancel', exact: true }).waitFor();
      return {
        page,
        // No quit key while a match is looked for: the way out is Cancel, and Back presses it.
        way: 'own',
        out: async ({ say }) => say('Back pressed Cancel: the lobby is back', await play.waitFor({ timeout: 5000 }).then(() => true, () => false)),
      };
    },
  },
];
