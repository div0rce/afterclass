// The way into a round of Fat Sandwich, for the suite that tries every way out of one (scripts/e2e-in-play.mjs).
export async function intoPlay(page) {
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.locator('.fat-dock').waitFor();
  // Somebody new is taught first. Skip leads back to the counter, and Play to the run.
  const skip = page.getByRole('button', { name: 'Skip', exact: true });
  if (!(await skip.isVisible())) return;
  await skip.click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.locator('[data-quit]').waitFor();
}
