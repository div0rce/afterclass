// Last Bus: a student's run along the line, from Play on the lobby to the doors, and today's run.
const play = (path, name, stops, cost) => async (t) => {
  const { page } = await t.player();
  await t.go(page, `${t.WEB}${path}`);
  await page.getByRole('button', { name, exact: true }).click();
  await page.locator('.lb-plate--end b').filter({ hasText: `1/${stops}` }).waitFor();
  return { page, cost };
};
export const intoPlay = play('/bus', 'Play', 12, 'You lose the coins from this run.');
export const also = [{ name: "today's run", intoPlay: play('/bus?run=today', "Play today's run", 5, 'This run is not scored.') }];
