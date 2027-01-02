// Last Bus: a student's run, from Play on the lobby to the doors.
export async function intoPlay(t) {
  const { page } = await t.player();
  await t.go(page, `${t.WEB}/bus`);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.locator('.lb-stage[data-cue]').waitFor();
  return { page, cost: 'You lose the coins from this run.' };
}
