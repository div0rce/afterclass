// The room itself, before a game: a table, a code and who is sitting. Each game played in it has a file of its own.
import { room } from './_room.mjs';

export const NO_ROUND = 'A room with no game on is a table to sit at, and leaving it costs nothing.';

export async function visit(t) {
  const { host } = await room(t);
  await host.page.locator('.pty-qr').waitFor();
  return { page: host.page };
}
