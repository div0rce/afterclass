// Drunk Deadline: a round at the desk. It is for players who said they are 18 or over, and behind its own switch.
export async function intoPlay(t) {
  const { page } = await t.player();
  t.games({ deadline: { enabled: true } });
  await t.go(page, `${t.WEB}/deadline`);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.locator('.dl-cue').waitFor();
  return { page, cost: 'This round is not scored.' };
}
