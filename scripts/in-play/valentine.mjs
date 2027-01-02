// Valentine: the date on the bus, which is day 10 of the season. From the first choice to the last, leaving
// throws the ride away (docs/VALENTINE.md §3a). The season is moved so that today is that day.
const RIDE_DAY = 10;
const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export async function intoPlay(t) {
  const { page, context } = await t.player();
  const guess = addDays(new Date().toISOString().slice(0, 10), -4);
  t.games({ valentine: { enabled: true, firstDay: guess } });
  const { round } = await (await context.request.get(`${t.WEB}/api/v1/valentine`)).json();
  t.games({ valentine: { enabled: true, firstDay: addDays(addDays(guess, round - 1), 1 - RIDE_DAY) } });
  const key = (name) => page.locator('button:not([aria-disabled]):not([disabled])').filter({ hasText: new RegExp(`^${name}$`) });
  await t.go(page, `${t.WEB}/valentine`);
  await page.locator('.vl-line', { hasText: 'Day 10.' }).waitFor();
  await key('Play').click();
  await key('Women').click();
  await key('Get on').click();
  await page.locator('.vr-act:not([aria-disabled])').first().waitFor();
  // Before the first choice the ride is left at no cost. The first choice is what puts it in play.
  await page.locator('.vr-act').first().click();
  return { page, cost: 'This ride starts over.' };
}
