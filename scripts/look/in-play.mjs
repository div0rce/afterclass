// Afterclass — a round in play and the question before it is left (docs/FRONTEND.md §9h, docs/TESTING.md §5.3).
// The rounds other flows already walk to (Not on the List, the Valentine ride, a party room) are photographed
// there, and they call `askedFirst` for the question. Here are the two no flow reached: today's game with a
// prompt on the clock, and a match of RPS. Both are answered for the page, so nothing of them is left in the
// database for the next screen, and the two sides of a comparison see the very same round.
//
// Last comes a match its player went away from (docs/DUELS.md §5). That one is real, since what the page says
// is what the server told it, and it leaves a loss on the player's record: it is the last flow of all.
import { PEOPLE } from './seed.mjs';

/**
 * The question a quit key asks, photographed over the round it was pressed in, and "Keep playing" after it so
 * the round goes on. A commit from before the question has no such key on the page, and nothing is pressed:
 * there, the same key left at once.
 */
export async function askedFirst({ page, settle, shoot }, key, name) {
  if ((await page.locator('[data-quit]').count()) === 0) return false;
  await key.click();
  const ask = page.locator('dialog[data-quit-ask]');
  await ask.waitFor({ timeout: 8000 });
  await settle(page);
  await shoot(name);
  await ask.locator('[data-quit-no]').click();
  await ask.waitFor({ state: 'detached', timeout: 8000 });
  return true;
}

const side = (seed, handle) => ({ userId: `look-rps-${seed}`, handle, seed });
const [YOU, THEM, THIRD, FOURTH] = [side(1, PEOPLE.active), side(2, PEOPLE.pal), side(3, PEOPLE.staff), side(4, PEOPLE.fresh)];
const round = (moves, winner) => ({ moves, winner, by: winner === null ? 'draw' : 'play', at: 1 });
const match = (id, wins, rounds) => ({ id, round: rounds.length + 1, bestOf: 3, phase: 'commit', deadline: null, committed: [false, false], revealed: [false, false], wins, strikes: [0, 0], rounds, winner: null, reason: null });
const MINE = { match: match('look-a', [1, 0], [round(['rock', 'rock'], null), round(['paper', 'rock'], 0)]), a: YOU, b: THEM, round: 1, slot: 0, predictable: false };
const OTHER = { match: match('look-b', [0, 0], []), a: THIRD, b: FOURTH, round: 1, slot: 1, predictable: true };
/** A bracket of four in its first round: the player a round up in their own match, with one more to call. */
const TOURNAMENT = {
  id: 'look',
  status: 'live',
  bestOf: 3,
  entrants: 4,
  createdAt: '2027-01-15T17:00:00.000Z',
  startedAt: '2027-01-15T17:05:00.000Z',
  finishedAt: null,
  joined: true,
  rounds: 2,
  bracket: [
    { round: 1, slot: 0, a: YOU, b: THEM, status: 'live', winner: null, matchId: 'look-a' },
    { round: 1, slot: 1, a: THIRD, b: FOURTH, status: 'live', winner: null, matchId: 'look-b' },
    { round: 2, slot: 0, a: null, b: null, status: 'waiting', winner: null, matchId: null },
  ],
  standing: 'playing',
  mine: { seat: 0, live: MINE },
  live: [MINE, OTHER],
  predictions: {},
};

export const IN_PLAY = [
  {
    // Today's game with a prompt on the clock. The clock reads the server's deadline against the time of day,
    // so the time of day is held: the seconds left stay what they are from picture to picture.
    path: '/daily',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const door = await page.request.get(new URL('/api/v1/daily', page.url()).href);
      if (!door.ok()) throw new Error(`today's game did not answer: ${door.status()}`);
      const now = Date.now();
      await page.clock.setFixedTime(now);
      const playing = { ...(await door.json()), status: 'playing', prompt: { position: 2, of: 5, kind: 'fact', text: 'Look check prompt 2: say "alpha".', deadline: new Date(now + 6_500).toISOString(), seconds: 10 } };
      delete playing.result;
      await page.route('**/api/v1/daily', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: playing }) : route.fallback()));
      await page.reload();
      await page.getByLabel('Prompt 2 of 5').waitFor({ timeout: 10000 });
      await settle(page);
      await shoot('a prompt on the clock');
    },
  },
  {
    // A match of RPS, a round up, with "Give up" under it. The bracket is not in the database: no address
    // leads to one before staff open it, and a real one would stand in every later screen of its two players.
    path: '/rps/look',
    as: 'active',
    async walk({ page, settle, shoot }) {
      await page.route('**/api/v1/rps/tournaments/look', (route) => route.fulfill({ json: TOURNAMENT }));
      // The live stream stays open and says nothing, so the match on the page is the one it read.
      await page.route('**/api/v1/rps/tournaments/look/stream', () => {});
      await page.reload();
      await page.locator('.rps-match').waitFor({ timeout: 10000 });
      await settle(page);
      await shoot('your match, a round up');
    },
  },
  {
    // A match of Squirrels with its connection gone: first while the seat is still held, then the lobby the
    // player finds once it was given up. Against the computer, so one player is enough. The lawn and the counts
    // differ from match to match and are put out of sight, as for a lost practice match (flows.mjs); the seconds
    // left are the one part the page marks as moving by itself.
    path: '/squirrels',
    as: 'active',
    async walk({ page, settle, shoot }) {
      const record = async () => {
        const res = await page.request.get(new URL('/api/v1/duels/squirrels', page.url()).href);
        if (!res.ok()) throw new Error(`the Squirrels record did not answer: ${res.status()}`);
        return res.json();
      };
      // Every socket of the game goes through here, so the connection can be taken away and kept away.
      const wire = { held: false, open: [] };
      await page.routeWebSocket(/\/api\/v1\/duels\//, (ws) => {
        if (wire.held) return void ws.close();
        wire.open.push({ ws, server: ws.connectToServer() });
      });
      await page.reload(); // only a socket opened after this is one of them
      const { lost } = await record();
      // One key on a commit from before a player picked who to play; since then the computer, and Play.
      const computer = page.getByRole('radio', { name: 'Computer' });
      const before = page.getByRole('button', { name: 'vs computer' });
      await computer.or(before).waitFor();
      if (await before.count()) await before.click();
      else {
        await computer.click();
        await page.getByRole('button', { name: 'Play', exact: true }).click();
      }
      await page.locator('.sq-clock').filter({ hasText: /^1:2/ }).waitFor({ timeout: 15000 }); // past the count-in
      wire.held = true;
      for (const { ws, server } of wire.open.splice(0)) await Promise.allSettled([ws.close(), server.close()]);
      const line = page.locator('.sq-away');
      await line.waitFor({ timeout: 8000 });
      // The drawing stops before the lawn is put out of sight, as for a lost practice match.
      await page.evaluate(() => { globalThis.requestAnimationFrame = () => 0; });
      await page.locator('.sq-canvas, .sq-top, .sq-dock, .sq-count').evaluateAll((els) => els.forEach((el) => { el.style.visibility = 'hidden'; }));
      await line.evaluate((el) => { el.style.visibility = 'visible'; });
      await settle(page);
      await shoot('the connection being got back');
      // The seat is given up ten seconds after the connection went, and the loss on the record says it has been.
      // Only then is the connection let back, so the page is told of a match that is over.
      for (const until = Date.now() + 40_000; (await record()).lost === lost; ) {
        if (Date.now() > until) throw new Error('a seat nobody came back to was not given up');
        await page.waitForTimeout(250);
      }
      wire.held = false;
      await page.locator('.sq-lobby .ac-notice').filter({ hasText: /\baway\b/ }).waitFor({ timeout: 20000 });
      await settle(page);
      await shoot('back too late');
    },
  },
];
