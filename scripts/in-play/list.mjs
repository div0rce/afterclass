// Not on the List: a try at a house, ten seconds a spot. A member on their own door with somebody at it is
// held the same way, by the same stage (house.tsx); that needs a real house and is walked by scripts/e2e-house.mjs.
export async function intoPlay(t) {
  const { page } = await t.player();
  await t.go(page, `${t.WEB}/list`);
  await page.getByRole('button', { name: 'Try Theta Nu Couch' }).click();
  await page.locator('.hs-way:not([disabled])').first().waitFor();
  return { page, cost: 'This try ends here.' };
}
