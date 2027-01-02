// Common Ground: the evening that counts, the seconds of looking for somebody to camp with, and the practice day.

// Nobody else is looking on this campus, so the computer comes to the fire after eight seconds.
const alone = (t) => t.sql("UPDATE ground_lives SET status = 'idle', waiting_since = NULL WHERE status = 'looking'");
const door = async (t, { page }) => {
  await t.go(page, `${t.WEB}/ground`);
  return page.getByRole('button', { name: 'Play', exact: true });
};
/** No quit key at these two: the way out is the game's own, and Back takes it. */
const own = (page, play, line) => ({ page, way: 'own', out: async ({ say }) => say(line, await play.waitFor({ timeout: 5000 }).then(() => true, () => false)) });

export async function intoPlay(t) {
  const who = await t.player();
  const { page } = who;
  await alone(t);
  await (await door(t, who)).click();
  await page.locator('.gr-place').first().click({ timeout: 25_000 });
  await page.locator('.gr-sun').waitFor();
  return { page, cost: "Tonight's walk starts over." };
}

export const also = [
  {
    name: 'looking for somebody',
    intoPlay: async (t) => {
      const who = await t.friend(0);
      await alone(t);
      const play = await door(t, who);
      await play.click();
      await who.page.getByRole('button', { name: 'Cancel', exact: true }).waitFor();
      return own(who.page, play, 'Back pressed Cancel: the lobby is back');
    },
  },
  {
    name: 'the practice day',
    intoPlay: async (t) => {
      const who = await t.friend(1);
      const play = await door(t, who);
      await who.page.getByRole('button', { name: 'How to play' }).click();
      await who.page.locator('.fp[data-step="walk"]').waitFor();
      return own(who.page, play, 'Back pressed Skip: the lobby is back');
    },
  },
];
