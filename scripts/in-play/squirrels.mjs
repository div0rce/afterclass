// Squirrels: a match that counts, the few seconds of looking for somebody to play it with, the count-in, and
// coming back to a match the page was away from.
import { duel } from '../../packages/core/dist/index.js';

/** A student plays the computer straight away, and the match is rated. */
export async function intoPlay(t) {
  const { page } = await t.player();
  const versus = async () => {
    await t.go(page, `${t.WEB}/squirrels`);
    await page.getByRole('radio', { name: 'Computer' }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await t.until(() => t.text(page.locator('.sq-clock')), (clock) => clock !== '');
  };
  // Given up during the count-in, the 3.5 seconds before a match starts: the match is over at once, and not
  // when the count ends (docs/DUELS.md §5). Nothing else is taken then, so this key once did nothing.
  await versus();
  const asked = Date.now();
  await page.locator('button[data-quit]').click();
  await page.locator('dialog[data-quit-ask] [data-quit-yes]').click();
  const over = await page.locator('.sq-verdict').waitFor({ timeout: 2500 }).then(() => true, () => false);
  t.check('squirrels: giving up during the count-in ends the match at once', over, `${Date.now() - asked} ms`);
  await versus();
  return { page, cost: 'This match counts as a loss.' };
}

export const also = [
  {
    // Nobody else is looking, and the computer steps in after six seconds: Back is tried well inside them.
    name: 'looking for a match',
    intoPlay: async (t) => {
      const { page } = await t.friend(0);
      await t.go(page, `${t.WEB}/squirrels`);
      const play = page.getByRole('button', { name: 'Play', exact: true });
      await play.click();
      await page.getByRole('button', { name: 'Cancel', exact: true }).waitFor();
      return {
        page,
        // No quit key while a match is looked for: the way out is Cancel, and Back presses it.
        way: 'own',
        out: async ({ say }) => say('Back pressed Cancel: the lobby is back', await play.waitFor({ timeout: 5000 }).then(() => true, () => false)),
      };
    },
  },
];

/**
 * Coming back to a match (docs/DUELS.md §5). A page cannot stop a call, the home bar or a lost signal, so the
 * connection is taken away under it four times: closed for three seconds; gone quiet without closing, as
 * when a phone is put away; closed for longer than the ten seconds the seat is held, with the page still
 * open; and with the page gone altogether. A match nobody taps in is lost after 23 seconds at the soonest,
 * so each of the four has a match of its own.
 */
export async function rejoin(t) {
  const who = await t.friend(1);
  const page = await t.another(who);
  const say = (what, ok, detail) => t.check(`squirrels, coming back: ${what}`, ok, detail);
  const record = async () => (await who.context.request.get(`${t.WEB}/api/v1/duels/squirrels`)).json();
  const sayRecord = (r) => `${r.won}W ${r.lost}L`;
  const lobby = page.getByRole('button', { name: 'Play', exact: true });
  const line = page.locator('.sq-away');
  const note = page.locator('.sq-lobby .ac-notice');
  const left = async () => Number((await line.getAttribute('data-away', { timeout: 1000 }).catch(() => null)) ?? Number.NaN);
  const SECONDS = duel.AWAY_MS / 1000;
  const LATE = `You were away more than ${SECONDS} seconds. That match is a loss.`;
  /** Long enough for the seat to be given up and the result called and stored. */
  const TOO_LONG_MS = duel.AWAY_MS + duel.VERDICT_GRACE_MS + 900;

  // Every socket of the game goes through here. `held`: a new one is refused. `mute`: nothing passes either
  // way and nothing closes, which is all a server or a page sees of a phone in a pocket. `proven`: this
  // machine's clock when the page last said something the server answered (a socket taken, or a ping whose
  // answer went back to it), which is what the page counts its ten seconds from (docs/DUELS.md §5).
  const wire = { held: false, mute: false, open: [], proven: 0 };
  const said = (message) => {
    try {
      return typeof message === 'string' ? JSON.parse(message) : null;
    } catch {
      return null;
    }
  };
  await page.routeWebSocket(/\/api\/v1\/duels\//, (ws) => {
    if (wire.held) return void ws.close();
    const server = ws.connectToServer();
    // A page counts its pings from one again on every socket.
    const pings = new Map();
    wire.proven = Math.max(wire.proven, Date.now());
    ws.onMessage((message) => {
      if (wire.mute) return;
      const ping = said(message);
      if (ping?.t === 'ping') pings.set(ping.c, Date.now());
      server.send(message);
    });
    server.onMessage((message) => {
      if (wire.mute) return;
      const pong = said(message);
      if (pong?.t === 'pong' && pings.has(pong.c)) wire.proven = Math.max(wire.proven, pings.get(pong.c));
      ws.send(message);
    });
    wire.open.push({ ws, server });
  });
  /** What the wire's own record leaves of the ten seconds at `at`. */
  const due = (at) => Math.max(0, duel.AWAY_MS - (at - wire.proven));
  /** A ping is seen here a moment after the page stamped it, so the page's count runs behind this record by that moment. */
  const SENT_MS = 1000;
  /** A count is worked out a moment before it is on the page, so it can be ahead of the clock it is read with by that. */
  const DRAWN_MS = 500;
  /** The least the count may show at `at`: what the wire leaves then, in whole seconds as the page rounds them. */
  const least = (at) => Math.ceil(Math.max(0, due(at) - SENT_MS) / 1000);
  /**
   * The count shown at `at` is what the wire says was left then: not a second more than the seat has, and not
   * less. How much is left is the machine's business. One that runs the page late notices a quiet connection
   * late, and the count it then shows is small or nothing, which is the truth; a check that wanted a second
   * left there failed on a slow runner with the page right.
   */
  const fits = (count, at) => count >= least(at) && count <= Math.ceil((due(at) + DRAWN_MS) / 1000);
  /**
   * The first count the line shows, and the clock when it did, read in the page itself: asked for before the
   * connection is taken away, so no second passes between the count being drawn and being read.
   */
  const firstCount = (within) =>
    page.evaluate(
      (ms) =>
        new Promise((resolve) => {
          const doc = globalThis.document;
          const look = () => {
            const shown = doc.querySelector('.sq-away[data-away]');
            if (shown) resolve({ count: Number(shown.getAttribute('data-away')), at: Date.now() });
            return shown !== null;
          };
          if (look()) return;
          const watch = new globalThis.MutationObserver(() => look() && watch.disconnect());
          watch.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-away'] });
          globalThis.setTimeout(() => (watch.disconnect(), resolve(null)), ms);
        }),
      within,
    );
  const cut = async () => {
    wire.held = true;
    for (const { ws, server } of wire.open.splice(0)) await Promise.allSettled([ws.close(), server.close()]);
  };
  const versus = async () => {
    await t.go(page, `${t.WEB}/squirrels`);
    await page.getByRole('radio', { name: 'Computer' }).click();
    await lobby.click();
    await t.until(() => t.text(page.locator('.sq-clock')), (clock) => clock !== '');
    // Past the count-in: the seat is only given up once the match's own clock runs.
    await t.sleep(duel.COUNT_IN_MS + 600);
  };
  const inTheMatch = async () => (await t.marked(page)) && (await page.locator('.sq-verdict').count()) === 0 && (await lobby.count()) === 0;
  const giveUp = async () => {
    await page.locator('button[data-quit]').click();
    await page.locator('dialog[data-quit-ask] [data-quit-yes]').click();
    await page.locator('.sq-verdict').waitFor({ timeout: 5000 }).catch(() => {});
  };

  // ---- The connection closes, and is back in three seconds ----------------------------------------------
  await versus();
  // The seconds below are only the player's when nothing else is taking the machine's time.
  say('no other page is still drawing while the seconds are counted', t.drawing() === 1, `${t.drawing()} open`);
  const shown = firstCount(3000);
  const cutAt = Date.now();
  await cut();
  const up = await line.waitFor({ timeout: 3000 }).then(() => true, () => false);
  const first = await shown;
  const words = up ? (await t.text(line)).replace(/\s+/g, ' ') : '';
  say('with the connection gone the match stays up and says it is getting it back', up && /^Getting the connection back…\d{1,2}$/.test(words), words);
  say('the connection was answering until then', cutAt - wire.proven < duel.SILENT_MS, `its last answered ping passed ${cutAt - wire.proven} ms before`);
  say('with the seconds its seat is still held, and no more than it has', first !== null && fits(first.count, first.at) && first.count <= SECONDS, first ? `${first.count}, with ${due(first.at)} ms left by the wire` : 'no count');
  // A lower number is on the page by then, or a moment later on a page that is behind, and it is still not
  // under what the wire leaves.
  await t.sleep(1700);
  const later = await t.until(left, (now) => first !== null && now < first.count, 2500);
  const laterAt = Date.now();
  say('which count down', first !== null && later < first.count && later >= least(laterAt), `${first?.count} then ${later}, with ${due(laterAt)} ms left by the wire`);
  say('the round is still in play while it waits', await t.marked(page));
  wire.held = false;
  const back = await line.waitFor({ state: 'detached', timeout: 6000 }).then(() => true, () => false);
  say('back inside the ten seconds, the player is in the match again', back && (await inTheMatch()));
  const clock = await t.text(page.locator('.sq-clock'));
  const moved = await t.until(() => t.text(page.locator('.sq-clock')), (now) => now !== clock, 3000);
  say('and the match goes on from the server’s clock', moved !== clock && moved !== '', `${clock} then ${moved}`);
  await giveUp();

  // ---- The connection goes quiet without closing: a phone put away ----------------------------------------
  await versus();
  const quiet = firstCount(duel.AWAY_MS - 500);
  wire.mute = true;
  const quietAt = Date.now();
  const seen = await quiet;
  say('a connection that stops answering without closing is noticed inside the ten seconds', seen !== null, seen ? `${seen.at - quietAt} ms` : 'never');
  // Counted from the last ping that was answered and not from the moment the quiet was noticed: five
  // seconds of silence had passed by then, so a count near ten would be a promise the seat cannot keep.
  say('and the count shows what is left of them, not a fresh ten', seen !== null && fits(seen.count, seen.at) && seen.count <= SECONDS - 4, seen ? `${seen.count}, with ${due(seen.at)} ms left by the wire` : 'no count');
  wire.mute = false;
  const found = await line.waitFor({ state: 'detached', timeout: 6000 }).then(() => true, () => false);
  say('the page gets a new connection by itself and the player is in the match again', found && (await inTheMatch()));
  await giveUp();

  // ---- Back too late, with the page still open ------------------------------------------------------------
  await versus();
  const before = await record();
  await cut();
  await line.waitFor({ timeout: 3000 }).catch(() => {});
  await t.sleep(TOO_LONG_MS);
  const spent = await left();
  say('past the ten seconds the count stands at nothing, and never below it', spent === 0, String(spent));
  wire.held = false;
  const out = await lobby.waitFor({ timeout: 8000 }).then(() => true, () => false);
  const told = out ? await t.until(() => note.allTextContents(), (all) => all.length > 0, 3000) : [];
  say('back too late, the lobby is up and says what became of the match', out && told.length === 1 && told[0] === LATE, told.join(' | '));
  say('the page holds nobody any more', !(await t.until(() => t.marked(page), (on) => !on, 3000)));
  const after = await record();
  say('the loss is on the record', after.played === before.played + 1 && after.lost === before.lost + 1 && after.rating < before.rating, `${sayRecord(before)} ${before.rating}, then ${sayRecord(after)} ${after.rating}`);
  const rank = await t.until(() => t.text(page.locator('.sq-rank')), (text) => text.includes(sayRecord(after)) && text.includes(String(after.rating)), 4000);
  say('and the lobby shows the record as it now is', rank.includes(sayRecord(after)) && rank.includes(String(after.rating)), rank);

  // ---- Back too late, with the page gone ------------------------------------------------------------------
  await versus();
  say('asking for the next match puts the news away', (await note.count()) === 0);
  // The browser's own question about leaving a round is answered by the suite: the page is gone.
  await page.goto('about:blank');
  await t.sleep(TOO_LONG_MS);
  await t.go(page, `${t.WEB}/squirrels`);
  const again = await lobby.waitFor({ timeout: 8000 }).then(() => true, () => false);
  const heard = again ? await t.until(() => note.allTextContents(), (all) => all.length > 0, 4000) : [];
  say('a page opened after the ten seconds is told the same', again && heard.length === 1 && heard[0] === LATE, heard.join(' | '));
  const last = await record();
  say('with that loss on the record too', last.played === after.played + 1 && last.lost === after.lost + 1, `${sayRecord(after)}, then ${sayRecord(last)}`);
  await t.go(page, `${t.WEB}/squirrels`);
  await lobby.waitFor({ timeout: 8000 }).catch(() => {});
  await t.sleep(1200);
  say('and is told once: the page after that one shows the lobby alone', (await note.count()) === 0, (await note.allTextContents()).join(' | '));
}
