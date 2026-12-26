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
];

/** Every page this context opens finds the how-tos already seen, but for the ones named in `except`. */
export async function howTosSeen(context, { except = [] } = {}) {
  const keys = HOW_TOS.filter((how) => !except.includes(how.id)).map((how) => `ac.how.${how.id}.${how.version}`);
  await context.addInitScript((seen) => {
    try {
      for (const key of seen) window.localStorage.setItem(key, '1');
    } catch {
      /* a page with no storage opens nothing by itself */
    }
  }, keys);
}
