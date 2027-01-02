// Today's game: five prompts, ten seconds each. On its own page, and over the feed card its key is on
// (daily-here.tsx), where the game keeps Back for itself and asks through the shell's guard.
const COST = /^(The prompt on the clock gets no answer|The rest wait for you until midnight)\.$/;

export async function intoPlay(t) {
  const { page } = await t.player();
  // A day's worth of approved prompts, each with one listed answer, so today has a game whatever ran before.
  for (let i = 1; i <= 5; i += 1) {
    await t.sql("INSERT INTO daily_prompts(id, tenant_id, kind, text, status, approved_at) VALUES ($1, $2, $3, $4, 'approved', now() - make_interval(mins => $5))", [`ip${t.run}p${i}`, t.TENANT, i === 5 ? 'opinion' : 'fact', `Way out check prompt ${i}: say "alpha".`, 10 - i]);
    await t.sql('INSERT INTO daily_answers(id, prompt_id, label, aliases) VALUES ($1, $2, $3, $4)', [`ip${t.run}a${i}`, `ip${t.run}p${i}`, 'Alpha', ['alpha']]);
  }
  await t.go(page, `${t.WEB}/daily`);
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByLabel('Prompt 1 of 5').waitFor();
  // What leaving costs depends on whether a prompt is on the clock at that moment.
  return { page, cost: COST };
}

export const also = [
  {
    name: 'played over the feed',
    intoPlay: async (t) => {
      const page = await t.visitor();
      await t.go(page, `${t.WEB}/feed?campus=rutgers`);
      await page.locator('.fd-card[data-kind="today"] .fd-key').click();
      const box = page.locator('dialog.daily-here');
      await box.getByLabel('Prompt 1 of 5').waitFor();
      const feed = page.url();
      return {
        page,
        cost: COST,
        // The cross that closes the game is its quit key here, and its yes leaves the game and not the feed.
        quit: async ({ say }) => {
          await box.locator('button[data-quit]').click();
          await page.locator('dialog[data-quit-ask] [data-quit-yes]').click();
          await box.waitFor({ state: 'detached' });
          say('quitting leaves the game and not the feed under it', page.url() === feed, page.url());
        },
      };
    },
  },
];
