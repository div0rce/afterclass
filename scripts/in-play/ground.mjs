// Common Ground: the evening that counts, twenty seconds out in the clearing.
export async function intoPlay(t) {
  const { page } = await t.player();
  // Nobody else is looking on this campus, so the computer comes to the fire after eight seconds.
  await t.sql("UPDATE ground_lives SET status = 'idle', waiting_since = NULL WHERE status = 'looking'");
  await t.go(page, `${t.WEB}/ground`);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('button', { name: 'Gather', exact: true }).click({ timeout: 25_000 });
  await page.locator('.gr-sun').waitFor();
  return { page, cost: "Tonight's walk starts over." };
}
