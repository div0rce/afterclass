// Eyes Down: a student's sitting, from Play to the paper.
export async function intoPlay(t) {
  const { page } = await t.player();
  await t.go(page, `${t.WEB}/exam`);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.locator('.ex-paper').waitFor();
  return { page, cost: 'This run is not scored.' };
}
