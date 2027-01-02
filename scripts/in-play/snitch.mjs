// Snitch runs under the whole night with phones in pockets: nothing is lost by looking at something else,
// so its page holds nobody (`heldIn` in apps/web/src/platform/party.tsx, docs/PARTY.md §2).
import { room } from './_room.mjs';

export const NO_ROUND = 'A night game runs for hours under everything else, and leaving its page loses nothing.';

export async function visit(t) {
  const { host, send } = await room(t);
  await send('start', { game: 'snitch' });
  await host.page.locator('.pty-play').waitFor();
  return { page: host.page, leave: () => send('stop') };
}
