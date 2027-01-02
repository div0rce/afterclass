// Drunk Deadline: a round at the desk. It is for players who said they are 18 or over, and behind its own switch.
export async function intoPlay(t) {
  const { page } = await t.player();
  t.games({ deadline: { enabled: true } });
  await t.go(page, `${t.WEB}/deadline`);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.locator('.dl-cue').waitFor();
  return { page, cost: 'This round is not scored.' };
}

/** The practice round holds the page too. Its way out is Skip, and the browser's Back is that (docs/DEADLINE.md §4). */
export const also = [
  {
    name: 'the practice round',
    async intoPlay(t) {
      const { page } = await t.player();
      t.games({ deadline: { enabled: true } });
      await t.go(page, `${t.WEB}/deadline`);
      await page.getByRole('button', { name: 'How to play' }).click();
      await page.locator('.fp').waitFor();
      const lobby = page.getByRole('button', { name: 'Play', exact: true });
      return {
        page,
        way: 'own',
        out: async ({ say }) => say('Back left the practice round and not the game', (await lobby.waitFor({ timeout: 5000 }).then(() => true, () => false)) && (await page.locator('.fp').count()) === 0),
      };
    },
  },
];
