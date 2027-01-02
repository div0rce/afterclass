// Afterclass — Squirrels in a real browser (docs/SQUIRRELS.md), walked by scripts/e2e-platform.mjs: the
// practice round that teaches it, a visitor's match by keyboard, a rematch, a student's match for a rank and
// for none, and two students meeting, with what the server kept of each.
/* global window */
import { nextGameOnly } from './e2e-next-game.mjs';
import { cornerKey, howTosSeen } from './how-tos.mjs';

export async function walkSquirrels({ browser, WEB, TENANT, run, sql, go, shots, check, text, until, sleep, json, page, staff, playerContext, staffContext, sizes, errors }) {
  const buttons = async (p) => (await p.locator('.sq-over button').allTextContents()).join(', ');
  // The keyboard plays the whole match, so nothing here has to find a squirrel in a picture.
  // The page asks for a first tap until there has been one.
  const playUntilTapped = async (p) => {
    await until(() => text(p.locator('.sq-clock')), (t) => t !== '');
    const cue = await until(async () => {
      await p.keyboard.press('Space');
      return p.locator('.sq-stage').getAttribute('data-cue');
    }, (c) => c !== 'tap', 20000);
    return cue !== 'tap';
  };
  // On a slow machine nobody has defended for half a minute by now, so the computer can win between the two
  // presses and take the key away. The match is over either way; who won is checked where it matters.
  const giveUp = async (p) => {
    const over = p.locator('.sq-verdict').waitFor();
    const quit = async () => {
      await p.locator('.sq-quit').click();
      await p.locator('dialog[data-quit-ask] [data-quit-yes]').click();
    };
    await Promise.race([over, quit().catch(() => {})]);
    await over;
  };
  const visitorContext = await browser.newContext({ viewport: sizes.phone });
  const visitor = await visitorContext.newPage();
  visitor.on('pageerror', (e) => errors.push(`squirrels visitor: ${e.message}`));
  const sockets = [];
  visitor.on('websocket', (ws) => sockets.push(ws.url()));
  await go(visitor, `${WEB}/squirrels`);
  // The first play (docs/SQUIRRELS.md §9): a practice round that waits for each move and ends on a real match.
  const teach = (name) => visitor.locator(`[data-teach="${name}"]`);
  const says = (line) => visitor.getByText(line, { exact: true }).waitFor({ timeout: 30000 }).then(() => true, () => false);
  /** Press the middle of what the coach points at, again if the first one was a frame too early, until it is `done`. */
  const pressAt = async (name, done) => {
    for (let i = 0; i < 20 && !(await done()); i += 1) {
      const at = await teach(name).boundingBox();
      if (at) await visitor.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      await sleep(250);
    }
  };
  const gone = (line) => async () => (await visitor.getByText(line, { exact: true }).count()) === 0;
  const taughtTap = await says('Tap it before it eats your fries');
  check('the first time the game is opened it is a practice round, and says so', taughtTap && (await text(visitor.locator('.sq-who'))).includes('Practice'));
  const stood = async () => text(visitor.locator('.sq-clock'));
  await sleep(1500);
  const [clockWas] = [await stood(), await sleep(2500)];
  check('the practice round waits for the player, with every fry in the tray', (await stood()) === clockWas && (await text(visitor.locator('.sq-mine [aria-label="Your fries"] b'))) === '20', `${clockWas} / ${await stood()}`);
  await shots(visitor, 'squirrels-first-play');
  await pressAt('target', gone('Tap it before it eats your fries'));
  const taught = [taughtTap];
  taught.push(await says('Acorns. Send a squirrel at theirs'));
  // Checked at a desk too, where the keys stand wider than the note used to be.
  const tails = [];
  for (const size of Object.values(sizes)) {
    await visitor.setViewportSize(size);
    await sleep(400);
    const [note, tail, card] = await Promise.all([visitor.locator('.fp-card').boundingBox(), visitor.locator('.fp-tail').boundingBox(), teach('card-sprinter').boundingBox()]);
    const at = tail.x + tail.width / 2;
    tails.push(at > note.x && at < note.x + note.width && at > card.x && at < card.x + card.width);
  }
  await visitor.setViewportSize(sizes.phone);
  await sleep(400);
  check("the coach's note points at its card at every size, and hangs on to its own tail", tails.every(Boolean), tails.join(' '));
  await pressAt('card-sprinter', gone('Acorns. Send a squirrel at theirs'));
  taught.push(await says('That one is a student. Hands off'));
  taught.push(await says('Tap the beagle, then a gold ring'));
  await pressAt('guard', gone('Tap the beagle, then a gold ring'));
  taught.push(await says('Bury acorns and more keep coming'));
  await pressAt('bury', gone('Bury acorns and more keep coming'));
  check('it teaches tapping, sending, the student, guarding and burying, each by doing it', taught.every(Boolean), taught.join(' '));
  await visitor.getByRole('button', { name: 'Play for real' }).click();
  check('and its last key starts a real match', (await until(() => text(visitor.locator('.sq-clock')), (t) => t === '1:30')) === '1:30' && (await visitor.locator('.sq-quit').count()) === 1);
  await giveUp(visitor);
  await visitor.getByRole('button', { name: 'Done' }).click();
  await go(visitor, `${WEB}/squirrels`);
  await visitor.getByRole('button', { name: 'Play', exact: true }).waitFor();
  await sleep(1500);
  check('the next time it is the lobby, with the practice round behind the "?"', (await visitor.locator('.sq-clock').count()) === 0);
  const hungSquirrels = await cornerKey(visitor, 'How to play');
  check('the "?" on Squirrels is clear of the bar and of its words, and nothing covers it', hungSquirrels.ok, JSON.stringify(hungSquirrels));
  await visitor.getByRole('button', { name: 'How to play' }).click();
  await says('Tap it before it eats your fries');
  await visitor.getByRole('button', { name: 'Skip' }).click();
  check('the practice round can be skipped, back to the lobby', await visitor.getByRole('button', { name: 'Play', exact: true }).waitFor({ timeout: 5000 }).then(() => true, () => false));
  check('a card not unlocked yet says so, and cannot be brought', (await visitor.locator('.sq-card[data-locked]').count()) === 4 && (await visitor.locator('.sq-card[aria-pressed="true"]').count()) === 6);
  await shots(visitor, 'squirrels-lobby');
  await visitor.getByRole('button', { name: 'Play', exact: true }).click();
  check("a visitor's opponent is called the computer", (await text(visitor.locator('.sq-who b'))) === 'Computer' && (await text(visitor.locator('.sq-chip'))) === 'CPU');
  check('the keyboard taps a squirrel', await playUntilTapped(visitor));
  // Not left by accident (docs/FRONTEND.md §9h): the browser's back asks, and the match is still there after.
  const ask = visitor.locator('dialog[data-quit-ask]');
  await visitor.evaluate(() => window.history.back());
  const asked = await ask.waitFor({ timeout: 5000 }).then(() => text(ask), () => 'nothing asked');
  check("the browser's back asks before it ends a match, and says what that costs", asked.startsWith('Give up?') && asked.includes('Practice. It counts nowhere.'), asked);
  check('with the bars put away while it is on', !(await visitor.locator('.ac-tabs').isVisible()));
  await ask.locator('[data-quit-no]').click();
  check('and Keep playing goes back to the match', (await ask.count()) === 0 && (await visitor.locator('.sq-verdict').count()) === 0 && new URL(visitor.url()).pathname === '/squirrels');
  await shots(visitor, 'squirrels-match');
  // By keyboard: a guard is picked up, put on a place, and is on the lawn; then acorns are buried.
  const acorns = async () => Number(await text(visitor.locator('.sq-mine [aria-label="Your acorns"] b')));
  /** Tap away until this key can be paid for. False: it never could be. */
  const save = async (key) => {
    for (const end = Date.now() + 40000; Date.now() < end && (await visitor.locator('.sq-verdict').count()) === 0; ) {
      if (await visitor.locator(`${key}[data-ready]`).count()) return true;
      // None of these dealt yet: play something else, and the next card comes up.
      const other = visitor.locator('.sq-send[data-ready]').first();
      if ((await visitor.locator(key).count()) === 0 && (await other.count())) await visitor.keyboard.press((await other.getAttribute('aria-keyshortcuts')) ?? '1');
      await visitor.keyboard.press('Space');
      await sleep(90);
    }
    return false;
  };
  const dog = '.sq-send[data-guard]';
  let placed = '';
  if (await save(dog)) {
    const before = await acorns();
    await visitor.locator(`${dog}[data-ready]`).first().focus();
    await visitor.keyboard.press(await visitor.locator(`${dog}[data-ready]`).first().getAttribute('aria-keyshortcuts'));
    const held = await visitor.locator('.sq-send[data-held]').count();
    await visitor.locator('.sq-send[data-held]').evaluate((el) => el.blur());
    await visitor.keyboard.press('ArrowRight');
    await sleep(100);
    await visitor.keyboard.press('Space');
    await until(() => visitor.locator('.sq-send[data-held]').count(), (n) => n === 0, 3000);
    placed = `held ${held}, left in hand ${await visitor.locator('.sq-send[data-held]').count()}, acorns ${before} to ${await acorns()}`;
  }
  check('the keyboard puts a guard on the lawn, and it is paid for', /^held 1, left in hand 0, acorns (\d+) to (\d+)$/.test(placed) && Number(placed.match(/acorns (\d+)/)[1]) > Number(placed.match(/to (\d+)/)[1]), placed);
  const buried = (await save('.sq-bury')) && (await visitor.keyboard.press('5'), await until(() => visitor.locator('.sq-bury').getAttribute('data-stash'), (n) => n === '1', 3000));
  check('5 buries acorns, and the key shows the stash', buried === '1', String(buried));
  await giveUp(visitor);
  check('a practice match says it counts nowhere, and opens no socket for a visitor', (await text(visitor.locator('.sq-over'))).includes('It counts nowhere') && !sockets.some((url) => url.includes('/duels/')), sockets.join(' '));
  check('the result counts the fries both have left', /^You\s*\d+\s*\d+\s*Them$/.test(await text(visitor.locator('.sq-score'))), await text(visitor.locator('.sq-score')));
  check('a loss offers another match and nothing to buy', (await visitor.locator('.sq-over a').count()) === 0 && (await visitor.locator('.sq-over button').allTextContents()).join(' ') === 'Again Done');
  await shots(visitor, 'squirrels-result');
  await visitor.getByRole('button', { name: 'Again' }).click();
  check('Again starts the next match in one press', await visitor.locator('.sq-verdict').waitFor({ state: 'detached', timeout: 5000 }).then(() => visitor.locator('.sq-clock').isVisible(), () => false));
  await visitorContext.close();

  // A match played to its own end, with the page's clock moved by hand: the computer beats somebody who does
  // nothing.
  const idleContext = await browser.newContext({ viewport: sizes.phone });
  await howTosSeen(idleContext);
  const idle = await idleContext.newPage();
  idle.on('pageerror', (e) => errors.push(`squirrels, a whole match: ${e.message}`));
  await idle.clock.install();
  await go(idle, `${WEB}/squirrels`);
  await idle.getByRole('button', { name: 'Play', exact: true }).click();
  for (let i = 0; i < 700 && (await idle.locator('.sq-verdict').count()) === 0; i += 1) await idle.clock.fastForward(200);
  check('a match left alone is lost, by an empty tray or at the bell', (await text(idle.locator('.sq-verdict'))) === 'You lose' && (await buttons(idle)) === 'Again, Done', `${await text(idle.locator('.sq-over'))}`);
  await idleContext.close();

  // Another player's win, met in the reel: the key takes the try, and the next match decides it (docs/MOMENTS.md §5.5).
  // How a win makes the moment is held by platform-duels.integration.test.ts. Only the deal is staged here.
  const winner = (await json(staffContext, '/api/v1/account')).card;
  await sql("INSERT INTO moments(id, tenant_id, game, type, owner_user_id, about, facts, play, expires_at) SELECT $1, $2, 'squirrels', 'beat', u.id, $1, '{\"score\": 14}', '{\"computer\": true}', now() + interval '1 day' FROM \"User\" u WHERE u.\"publicHandle\" = $3", [`sq${run}`, TENANT, winner.handle]);
  const dealt = { id: `sq${run}`, slot: 0, kind: 'moment', moment: `sq${run}`, game: 'squirrels', type: 'beat', owner: winner, facts: { score: 14 }, tally: { tried: 0, beat: 0 }, relation: null, hook: { kind: 'plain' }, play: { computer: true } };
  await page.route('**/api/v1/feed/mix**', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: { cards: [dealt], next: null, opensAt: null } }) : route.fulfill({ status: 204 })));
  await go(page, `${WEB}/feed`);
  const win = page.locator('.fd-card[data-kind="moment"]');
  for (let i = 0; i < 20 && (await win.count()) === 0; i += 1) {
    await page.locator('.fd-card').last().evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
    await sleep(400);
  }
  await win.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'start' }));
  check('a Squirrels win is a card with the fries to beat, and says it was the computer', (await text(win.locator('.fd-line'))) === `@${winner.handle} beat the computer with 14 fries left. Win with more.`, await text(win.locator('.fd-line')));
  await shots(page, 'moment-squirrels');
  await win.getByRole('button', { name: 'Play Squirrels' }).click();
  await page.waitForURL('**/squirrels');
  await page.unroute('**/api/v1/feed/mix**');
  const tried = async () => (await sql('SELECT outcome FROM moment_tries WHERE moment_id = $1', [`sq${run}`]))[0]?.outcome;
  check('its key takes the try and opens the game', (await tried()) === 'open', await tried());
  /** A match against the computer, from the lobby. */
  const versus = async (p) => {
    await p.getByRole('radio', { name: 'Computer' }).click();
    await p.getByRole('button', { name: 'Play', exact: true }).click();
  };
  await versus(page);
  check('a student can play the computer straight away, and it is labelled', (await text(page.locator('.sq-who b'))) === 'Computer');
  await playUntilTapped(page);
  await giveUp(page);
  const alone = await json(playerContext, '/api/v1/duels/squirrels');
  check('the result shows the rating the server kept', alone.played === 1 && alone.lost === 1 && (await text(page.locator('.sq-rating b'))) === String(alone.rating), JSON.stringify(alone));
  check('and the match decides the try', (await until(tried, (o) => o !== 'open')) === 'missed', await tried());

  await page.getByRole('button', { name: 'Done' }).click();
  await go(staff, `${WEB}/squirrels`);
  check('who was asked for last is asked for again', (await page.getByRole('radio', { name: 'Computer' }).getAttribute('aria-checked')) === 'true');
  await page.getByRole('radio', { name: 'Ranked' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await staff.getByRole('button', { name: 'Play', exact: true }).click();
  await page.locator('.sq-clock').waitFor();
  check('two students who both press Play meet each other', (await page.locator('.sq-chip').count()) === 0 && (await staff.locator('.sq-chip').count()) === 0, `${await text(page.locator('.sq-who b'))} / ${await text(staff.locator('.sq-who b'))}`);
  await playUntilTapped(page);
  await giveUp(staff);
  await page.locator('.sq-verdict').waitFor();
  check('when one gives up the other wins', (await text(page.locator('.sq-verdict'))) === 'You win' && (await text(staff.locator('.sq-verdict'))) === 'You lose');
  const [kept] = await sql('SELECT computer_skill, winner_seat FROM duel_matches WHERE seat_b IS NOT NULL ORDER BY finished_at DESC LIMIT 1');
  check('the match is kept as one between two students, with no computer level in it', kept !== undefined && kept.computer_skill === null && kept.winner_seat !== null, JSON.stringify(kept));

  // The same match on a second device, with other cards picked there. Drawing a lawn in software can hold a slow
  // machine's page still for ten seconds, and a page that says nothing for that long has left its match
  // (duel.AWAY_MS). So the student who is done here stops drawing one, and a match that was over before the
  // second device could show its cards is played again: what is asked is about a match that is on.
  await staff.goto('about:blank');
  const sends = (p) => p.locator('.sq-send').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')).join(' | '));
  await page.getByRole('button', { name: 'Done' }).click();
  let device;
  let there;
  let four = '';
  let moved = '';
  for (let match = 1; match <= 3 && moved === ''; match += 1) {
    if (match > 1) {
      console.log(`     the match was over before the second device showed it: match ${match}`);
      await device.close();
      await go(page, `${WEB}/squirrels`);
    }
    await versus(page);
    await page.locator('.sq-send').first().waitFor();
    four = await sends(page);
    device = await browser.newContext({ viewport: sizes.phone, storageState: await playerContext.storageState() });
    await howTosSeen(device);
    await device.addInitScript(() => window.localStorage.setItem('ac.squirrels.deck', JSON.stringify(['gang', 'hoodie', 'mustard', 'digger', 'bagel', 'beagle'])));
    there = await device.newPage();
    there.on('pageerror', (e) => errors.push(`squirrels second device: ${e.message}`));
    await go(there, `${WEB}/squirrels`);
    // The cards of a match, or the lobby's Play key ready to be pressed: then there is no match to show.
    await there.locator('.sq-send, .sq-lobby .sq-play:enabled').first().waitFor();
    moved = await sends(there);
  }
  check('a match opened on another device has the hand it is played with', four !== '' && moved === four, moved);
  await page.getByRole('button', { name: 'Play here' }).waitFor();
  check('and the first device shows nothing of it', (await page.locator('.sq-clock').count()) === 0);
  // The lobby cannot be read as the match ends: the result is still shown.
  const lobby = '**/api/v1/duels/squirrels';
  await there.route(lobby, (r) => r.abort());
  await playUntilTapped(there); // past the count-in, when nobody can give up yet
  await giveUp(there);
  await sleep(1000);
  check('a lobby that cannot be read leaves the result up', (await there.locator('.sq-verdict').count()) === 1, await text(there.locator('.sq')));
  await device.close();

  // Going again: what the server says (duel-hub.test.ts holds it) is played here by the suite, so nobody has
  // to sit through a whole match first.
  {
    const card = (await json(staffContext, '/api/v1/account')).card;
    const side = (of, rating) => ({ card: of, computer: false, rating, tier: 'freshman', casual: false });
    const deck = ['sprinter', 'chonk', 'hoodie', 'gang', 'beagle', 'bagel'];
    const deal = (wins) => ({ t: 'match', id: `set${wins[0]}`, seat: 0, seed: 8, loadouts: [deck, deck], sides: [side(card, 1000), side(card, 1004)], wins, startsAt: Date.now() + 500, now: Date.now(), log: [] });
    const heard = [];
    await page.routeWebSocket('**/api/v1/duels/squirrels/ws', (ws) => {
      const say = (m) => ws.send(JSON.stringify(m));
      say({ t: 'idle' });
      ws.onMessage((raw) => {
        const m = JSON.parse(raw);
        if (m.t === 'ping') return say({ t: 'pong', c: m.c, s: Date.now() });
        heard.push(m.t);
        if (m.t === 'queue') {
          say(deal([0, 0]));
          setTimeout(() => say({ t: 'over', outcome: { winner: 0, reason: 'time', at: 90000 }, rating: { before: 1000, after: 1016 }, wins: [1, 0], rematchUntil: Date.now() + 20000 }), 1500);
        }
        if (m.t === 'rematch') setTimeout(() => say(deal([1, 0])), 1500);
      });
    });
    await go(page, `${WEB}/squirrels`);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.locator('.sq-verdict').waitFor();
    check('a result offers the same player again first, and one thing to go for', (await buttons(page)) === 'Rematch, New match, Done' && (await page.locator('.sq-goal, .sq-gained').count()) === 1, `${await buttons(page)}: ${await text(page.locator('.sq-over'))}`);
    const links = await nextGameOnly(page.locator('.sq-over'), 'squirrels');
    check('and another game under them, and nothing to buy', links === '', links);
    await shots(page, 'squirrels-rematch');
    await page.getByRole('button', { name: 'Rematch' }).click();
    check('asking waits for the other player', (await text(page.locator('.sq-over .sq-play'))) === 'Waiting for them' && heard.at(-1) === 'rematch', heard.join(' '));
    await page.locator('.sq-verdict').waitFor({ state: 'detached' });
    check('and the next match says how the set stands', (await text(page.locator('.sq-who small'))) === 'Set 1\u20130', await text(page.locator('.sq-who small')));
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
  // The stand-in goes with its page: a fresh one talks to the server again.
  const real = await playerContext.newPage();
  real.on('pageerror', (e) => errors.push(`squirrels, casual: ${e.message}`));

  // For no rank: with nobody else about, the computer comes after six seconds, and the rating stays where it was.
  await go(real, `${WEB}/squirrels`);
  const ranked = await json(playerContext, '/api/v1/duels/squirrels');
  await real.getByRole('radio', { name: 'Casual' }).click();
  await real.getByRole('button', { name: 'Play', exact: true }).click();
  await real.getByRole('button', { name: 'Cancel' }).waitFor();
  await real.evaluate(() => window.history.back());
  check("while a match is looked for, the browser's back is Cancel", await real.getByRole('button', { name: 'Play', exact: true }).waitFor({ timeout: 5000 }).then(() => new URL(real.url()).pathname === '/squirrels', () => false));
  await real.getByRole('button', { name: 'Play', exact: true }).click();
  await real.locator('.sq-clock').waitFor({ timeout: 15000 });
  await playUntilTapped(real);
  await giveUp(real);
  const casual = await until(() => json(playerContext, '/api/v1/duels/squirrels'), (h) => h.played > ranked.played);
  check('a casual match counts as played and moves no rank', casual.played === ranked.played + 1 && casual.rating === ranked.rating && (await text(real.locator('.sq-over'))).includes('Your rank stays put'), `${ranked.rating} to ${casual.rating}`);
  await real.close();
}
