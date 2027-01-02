// The how-tos (docs/FRONTEND.md §9b-2), for the scripts that drive a browser. A how-to opens over its
// page by itself the first time its subject matters to a player, so a script that is there for the page
// marks them seen first. apps/web/src/platform/howto.test.tsx fails when this list and the site's own
// topics (howto-topics.tsx) differ, so a new how-to cannot cover a page the suites were looking at.
/* global window */
export const HOW_TOS = [
  { id: 'streak', version: 1, title: 'How streaks work', page: '/you' },
  { id: 'invite', version: 1, title: 'How invites work', page: '/invite' },
  { id: 'crew', version: 1, title: 'How crews work', page: '/guilds' },
  { id: 'market', version: 1, title: 'How the market works', page: '/market' },
  // A game taught in a practice round (docs/FRONTEND.md §9b-4).
  { id: 'deadline', version: 1, title: 'How to play', page: '/deadline', played: true },
  // A game's own first cards, at its door (docs/FRONTEND.md §9b-3).
  { id: 'daily', version: 1, title: 'How Daily works', page: '/daily' },
  { id: 'rps', version: 1, title: 'How RPS works', page: '/rps' },
  // Taught in a practice round and not on cards (docs/FRONTEND.md §9b-4), under the same mark.
  { id: 'squirrels', version: 2, title: 'How to play', page: '/squirrels', played: true },
  // Last Bus teaches itself in a played round (docs/LAST_BUS.md §4), under the same mark. `played`: no cards to open.
  { id: 'bus', version: 2, title: 'How to play', page: '/bus', played: true },
  // Eyes Down teaches itself in a played round (docs/EYES_DOWN.md §7), under the same mark. `played`: no cards to open.
  { id: 'exam', version: 1, title: 'How to play', page: '/exam', played: true },
  { id: 'blackout', version: 1, title: 'How Blackout works', page: '/blackout' },
  { id: 'hunt', version: 1, title: 'How the Hunt works', page: '/hunt' },
  { id: 'bracket', version: 1, title: 'How the bracket works', page: '/bracket' },
  // Taught in a minute at the bus stop (docs/VALENTINE.md §3d). Version 1 was three cards.
  { id: 'valentine', version: 2, title: 'How to play', page: '/valentine', played: true },
  // Fat Sandwich teaches itself in a played round (docs/SANDWICH.md §7), under the same mark:
  // `played` says there are no cards behind its key.
  { id: 'sandwich', version: 1, title: 'How to play', page: '/sandwich', played: true },
  // Taught in a practice round and not on cards (docs/FRONTEND.md §9b-4).
  { id: 'ground', version: 1, title: 'How to play', page: '/ground', played: true },
];

/**
 * Every page this context opens finds the how-tos already seen, but for the ones named in `except`. Older versions
 * too: the look check opens the commit before a change with this same list.
 */
export async function howTosSeen(context, { except = [] } = {}) {
  const keys = HOW_TOS.filter((how) => !except.includes(how.id)).flatMap((how) => Array.from({ length: how.version }, (_, i) => `ac.how.${how.id}.${i + 1}`));
  await context.addInitScript((seen) => {
    try {
      for (const key of seen) window.localStorage.setItem(key, '1');
    } catch {
      /* a page with no storage opens nothing by itself */
    }
  }, keys);
}

/**
 * Where a game's "?" key hangs, on a small phone: in the corner of the game's own stage, off the bar over
 * it, off the words beside it, and with nothing on top. A stage that did not hold its key let it hang over
 * the player's face in the bar, and a long name ran under it.
 */
export async function cornerKey(page, title) {
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 568 });
  const hung = await page.getByRole('button', { name: title }).evaluate((el) => {
    const doc = globalThis.document;
    const at = el.getBoundingClientRect();
    const ring = el.firstElementChild.getBoundingClientRect();
    const bar = doc.querySelector('.ac-bar')?.getBoundingClientRect();
    const under = [];
    const words = doc.createTreeWalker(el.offsetParent, globalThis.NodeFilter.SHOW_TEXT);
    while (words.nextNode()) {
      const word = words.currentNode;
      if (el.contains(word) || word.parentElement.closest('[aria-hidden="true"], .ac-sr, title, dialog')) continue;
      const range = doc.createRange();
      range.selectNodeContents(word);
      if ([...range.getClientRects()].some((r) => r.width > 0 && r.left < ring.right && r.right > ring.left && r.top < ring.bottom && r.bottom > ring.top)) under.push(word.data.trim());
    }
    return { offBar: !bar || at.top >= bar.bottom - 1, pressable: el.contains(doc.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)), under };
  });
  await page.setViewportSize(size);
  return { ok: hung.offBar && hung.pressable && hung.under.length === 0, ...hung };
}
