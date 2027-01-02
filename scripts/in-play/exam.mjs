// The way into an exam of Eyes Down, for the suite that tries every way out of one (scripts/e2e-in-play.mjs).
export async function intoPlay(page) {
  await page.locator('.ex-doors').getByRole('button', { name: /^Play/ }).click();
  await page.locator('.ex-paper').waitFor();
  // Somebody new is taught first. Skip leads on to the exam that was asked for.
  const skip = page.locator('.fp').getByRole('button', { name: 'Skip', exact: true });
  if (await skip.isVisible()) await skip.click();
  await page.locator('[data-quit]').waitFor();
}
