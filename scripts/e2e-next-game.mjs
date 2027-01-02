// scripts/e2e-next-game.mjs: what a signed-in player's result may link to (docs/FEED.md §7.15): the one
// line about another game, and nothing else. Every game's walk asks this, so a shop, a price or a second
// link at the end of a round still fails the suite, and so does a result that has lost its next game.

/** What is wrong with the links on `result` after a round of `after`, or '' when there is only the next game. */
export async function nextGameOnly(result, after) {
  const line = result.locator('a.ng-next[data-game]');
  await line.waitFor({ timeout: 15000 }).catch(() => {});
  const links = await result.locator('a').evaluateAll((all) => all.map((a) => ({ game: a.dataset.game ?? null, href: a.getAttribute('href') ?? '' })));
  if (links.length === 1 && links[0].game && links[0].game !== after && /^(\/|https?:)/.test(links[0].href) && !/shop|store|market|plus|checkout|signin/.test(links[0].href)) return '';
  return links.length === 0 ? 'no next game' : JSON.stringify(links);
}
