// Valentine: a day of the story. From the first choice to the last, leaving throws the day away
// (docs/VALENTINE.md §3). The season is moved so that today is its first day.
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export async function intoPlay(t) {
  const { page, context } = await t.player();
  const guess = addDays(new Date().toISOString().slice(0, 10), -4);
  t.games({ valentine: { enabled: true, firstDay: guess } });
  const { round } = await (await context.request.get(`${t.WEB}/api/v1/valentine`)).json();
  t.games({ valentine: { enabled: true, firstDay: addDays(guess, round - 1) } });
  const key = (name) => page.locator('button:not([aria-disabled]):not([disabled])').filter({ hasText: new RegExp(`^${name}$`) });
  await t.go(page, `${t.WEB}/valentine`);
  await page.locator('.vl-line', { hasText: 'Day 1.' }).waitFor();
  await key('Play').click();
  // Who it is with is asked once, before the first day.
  await page.locator('.vl-opt, .vr-act').first().waitFor();
  if (await key('Women').count()) {
    await key('Women').click();
    await key('Get on').click();
    await page.locator('.vr-who').first().click();
    await key('Look at .+').click();
  }
  await page.locator('.vr-act:not([aria-disabled])').first().waitFor();
  // Before the first choice the day is left at no cost. The first choice is what puts it in play.
  await page.locator('.vr-act').first().click();
  return { page, cost: 'This day starts over.' };
}
