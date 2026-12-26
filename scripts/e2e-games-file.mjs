// scripts/e2e-games-file.mjs — the arcade with other games open, for a browser suite. The site reads its
// games file on every request (packages/config/src/games.ts), so a suite can change it for a moment and
// put it back. That is how the stage is seen with a game on it that is not Week 1's: before launch the
// earliest week's open game is on top, and on a test stack that is always Quad.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TRACKED = path.join(path.dirname(fileURLToPath(import.meta.url)), 'e2e-games.json');

/**
 * Run `work` while the games file also says `change` (`{ quad: { enabled: false } }`), then restore the
 * file, whatever happened. False, with nothing run, when the suite was not told which file the stack
 * reads, or when that file is the repository's own: a stopped run would leave it changed.
 */
export async function withGames(change, work, file = process.env.AFTERCLASS_GAMES_FILE) {
  if (!file || path.resolve(file) === TRACKED) return false;
  const was = readFileSync(file, 'utf8');
  const games = JSON.parse(was);
  for (const [id, entry] of Object.entries(change)) games[id] = { ...games[id], ...entry };
  writeFileSync(file, JSON.stringify(games));
  try {
    await work();
  } finally {
    writeFileSync(file, was);
  }
  return true;
}
