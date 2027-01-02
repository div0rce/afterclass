// Afterclass — party rooms and Order Up in real browsers (docs/PARTY.md, docs/KITCHEN.md), walked by
// scripts/e2e-platform.mjs on as many phones as the game has players:
//
//   one phone opens a room, a second types its code and sits down, and each sees the other arrive and leave
//   the host starts Order Up, and both phones are a kitchen within five seconds
//   the two cook one real order by hand: take, flick, grill, chop, plate, ring
//   a thing thrown is on exactly one phone, and comes back from one whose owner has left the page
//   that phone comes back to its own station; a third player who comes in halfway watches
//   the keyboard throws too, a round with each problem fits every screen, and a lost night says what walked out
//
// A round is two minutes, so the walk moves the room's own clock in the database to reach the later ones.
import { auditLayout } from './layout-audit.mjs';
import { party } from '../packages/core/dist/index.js';

const { MENU, MADE_AT, WORK } = party.orderUp;
const SMALL = { width: 320, height: 568 };
const PHONE = { width: 390, height: 760 };
const DESK = { width: 1280, height: 800 };

/** `t` is what the platform suite already has: its browser, its checks, and a player and a staff page signed in. */
export async function walkParty(t) {
  const { browser, WEB, run, sql, go, shots, check, text, until, signInQuietly, page, playerContext, staff, boss, errors } = t;
  if ((await playerContext.request.get(`${WEB}/api/v1/party`)).status() === 404) {
    check('party rooms are on for this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to a file holding {"party":{"enabled":true},"kitchen":{"enabled":true}} on the API and the web app');
    return;
  }

  // ---- The room ----------------------------------------------------------------------------------------
  const seated = (p) => p.locator('.pty-seat:not([data-empty]):not([data-taken])').count();
  await go(page, `${WEB}/party`);
  await page.getByRole('button', { name: 'Open a room' }).waitFor();
  check('the party page is one table, one main heading and two ways in', (await page.locator('.pty-table').count()) === 1 && (await page.locator('h1').count()) === 1 && (await page.getByRole('button', { name: 'Open a room' }).count()) === 1 && (await page.getByLabel('Room code').count()) === 1);
  await shots(page, 'party');
  await page.getByRole('button', { name: 'Open a room' }).click();
  await page.waitForURL(/\/party\/[A-Z]{4}$/);
  const roomCode = new URL(page.url()).pathname.split('/').pop();
  await page.locator('.pty-qr').waitFor();
  check('a new room shows its code, a QR to scan and its one player', (await page.locator('h1.pty-code').getAttribute('aria-label')) === `Room ${[...roomCode].join(' ')}` && (await page.locator('.pty-qr .ac-qr').count()) >= 1 && (await seated(page)) === 1, roomCode);
  await shots(page, 'party-room');
  // The second phone types the code. At the door it sees a count and no names but the host's.
  await go(staff, `${WEB}/party`);
  await staff.getByLabel('Room code').fill(roomCode.toLowerCase());
  await staff.getByRole('button', { name: 'Sit down' }).click();
  await staff.waitForURL(new RegExp(`/party/${roomCode}$`));
  await staff.locator('.pty-seat[data-taken] .pty-phone').first().waitFor();
  check('at the door a room is a count of face-down phones', (await staff.locator('.pty-seat[data-taken]').count()) === 1 && (await seated(staff)) === 0);
  await shots(staff, 'party-door');
  await staff.getByRole('button', { name: 'Sit down' }).click();
  check('sitting down shows on the first phone without a reload', (await until(() => seated(page), (n) => n === 2)) === 2);
  check('and both phones show the same two players', (await until(() => seated(staff), (n) => n === 2)) === 2 && (await text(page.locator('.pty-handle', { hasText: '@' }))) === `@${boss}`);
  await shots(page, 'party-room-two');
  // The code grows on a tap, for a phone held across the room.
  await page.locator('.pty-qr').click();
  await page.locator('dialog.pty-sheet[open]').waitFor();
  await shots(page, 'party-code');
  await page.locator('dialog.pty-sheet[open]').getByRole('button').click();
  await staff.getByRole('button', { name: 'Leave' }).click();
  await staff.waitForURL(/\/party$/);
  check('leaving shows on the first phone without a reload', (await until(() => seated(page), (n) => n === 1)) === 1);
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.waitForURL(/\/party$/);
  check('a room everyone left is gone', (await playerContext.request.get(`${WEB}/api/v1/party/rooms/${roomCode}`)).status() === 404);
  await go(page, `${WEB}/party/${roomCode}`);
  await shots(page, 'party-gone');
  check('and its old link says so, with a way back', (await page.locator('.pty-stage[data-state="shut"] a.pty-key').count()) === 1);

  // ---- Order Up ----------------------------------------------------------------------------------------
  const context = await browser.newContext({ viewport: PHONE, hasTouch: true });
  const late = await browser.newContext({ viewport: SMALL, reducedMotion: 'reduce' });
  await signInQuietly(context, `cook${run}`);
  await signInQuietly(late, `late${run}`);
  const phones = [await context.newPage(), staff];
  const [host, mate] = phones;
  const third = await late.newPage();
  for (const p of [host, third]) p.on('pageerror', (err) => errors.push(String(err)));
  const wasMate = mate.viewportSize();
  await mate.setViewportSize(SMALL);

  await go(host, `${WEB}/party`);
  await host.getByRole('button', { name: 'Open a room' }).click();
  await host.waitForURL(/\/party\/[A-Z]{4}$/);
  const code = new URL(host.url()).pathname.split('/').pop();
  const start = host.getByRole('button', { name: 'Order Up', exact: true });
  await start.waitFor();
  check('one phone cannot start a kitchen', await start.isDisabled());
  await go(mate, `${WEB}/party/${code}`);
  await mate.getByRole('button', { name: 'Sit down' }).click();
  await mate.locator('.pty-qr').waitFor();
  check('only the host is given the game to start', (await mate.getByRole('button', { name: 'Order Up', exact: true }).count()) === 0);
  await until(() => start.isEnabled(), (on) => on);

  /** What the server tells this phone. */
  const see = async (p) => (await (await p.context().request.get(`${WEB}/api/v1/party/rooms/${code}`)).json()).room;
  const mine = async (p) => (await see(p)).game.view.you;
  /** Changes the room as if time had passed. The pass that runs each second then plays whatever is due. */
  const turnTo = async (change) => {
    const [row] = await sql('SELECT id, state FROM party_rooms WHERE code = $1 AND closed_at IS NULL', [code]);
    change(row.state.game.state, Date.now());
    await sql('UPDATE party_rooms SET state = $2, seq = seq + 1, deadline_at = now() WHERE id = $1', [row.id, JSON.stringify(row.state)]);
  };
  /** Nothing off the screen, cut off or laid over something else, and every key big enough for a thumb. */
  const fits = async (p, name) => {
    const was = p.viewportSize();
    for (const viewport of [SMALL, PHONE, DESK]) {
      await p.setViewportSize(viewport);
      await p.waitForTimeout(350);
      const problems = await auditLayout(p);
      check(`${name} @${viewport.width}x${viewport.height} fits`, problems.length === 0, problems.slice(0, 4).join('; '));
      const small = await p.locator('.pty-play button:visible').evaluateAll((all) => all.map((b) => [b.getAttribute('aria-label') ?? b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44 || r.bottom > globalThis.innerHeight - 8).map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`));
      check(`${name} @${viewport.width}x${viewport.height}: every key is 44 px or more and clear of the bottom edge`, small.length === 0, small.join('; '));
      if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/${name.replaceAll(' ', '-')}-${viewport.width}.png` });
    }
    await p.setViewportSize(was);
  };

  const pressed = Date.now();
  await start.click();
  await Promise.all(phones.map((p) => p.locator('.kt-call').waitFor()));
  check('before the first round each phone is told its station', (await Promise.all(phones.map((p) => p.locator('.kt-call h2').textContent()))).sort().join(' / ') === 'board + window / grill');
  await fits(mate, 'kitchen ready');
  const crate = (p, part) => p.locator('.kt-crate:not(.kt-bin)').nth(part);
  await until(async () => crate(host, 0).isEnabled(), (on) => on);
  check('the first move comes within five seconds of the start', Date.now() - pressed < 6_000, `${Date.now() - pressed} ms with the page reading it`);
  // Somebody comes in halfway: they watch, and are told when they play.
  await go(third, `${WEB}/party/${code}`);
  await third.getByRole('button', { name: 'Sit down' }).click();
  await third.locator('.kt[data-watching]').waitFor();
  check("a latecomer watches and is told they're in the next one", (await third.getByText("You're in the next one.").count()) === 1);
  await fits(third, 'kitchen watching');
  // Every glance at a phone reads the player again; the room is not read with it, or a busy night is refused and the game goes.
  let reads = 0;
  const count = (req) => (reads += req.method() === 'GET' && req.url().endsWith(`/party/rooms/${code}`) ? 1 : 0);
  mate.on('request', count);
  for (let i = 0; i < 5; i += 1) {
    const me = mate.waitForResponse((res) => res.url().endsWith('/api/v1/account'));
    await mate.evaluate(() => globalThis.dispatchEvent(new Event('focus')));
    await me;
  }
  await mate.waitForTimeout(300);
  mate.off('request', count);
  check('looking back at the phone does not read the room again', reads === 0, `${reads} reads`);

  // One order, cooked by hand. `chip` is a thing on a counter, by what a screen reader calls it.
  const chips = async () => (await Promise.all(phones.map((p) => p.locator('.kt-chip:not([data-leaving])').count()))).reduce((a, b) => a + b, 0);
  const flick = async (p, chip, dx, dy) => {
    const box = await chip.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + dx / 2, y + dy / 2);
    await p.mouse.move(x + dx, y + dy);
    await p.mouse.up();
  };
  const [grill, pass] = (await mine(host)).stations.includes('grill') ? [host, mate] : [mate, host];
  const order = (await until(async () => (await mine(grill)).orders, (o) => o.length > 0))[0];
  check('the order lands on the phone that cannot plate it', order !== undefined && (await mine(pass)).orders.length === 0);
  await grill.locator('.kt-ticket').first().waitFor();
  check('the order is a picture of its parts', (await grill.locator('.kt-ticket').first().locator('.kt-food').count()) === MENU[order.dish].length, order.dish);
  let thrown = 0;
  for (const part of MENU[order.dish]) {
    const station = MADE_AT[part];
    const maker = station === 'grill' ? grill : pass;
    const from = maker === grill ? pass : grill;
    const at = (await mine(from)).crates.indexOf(part);
    await crate(from, at).click();
    const raw = from.locator('.kt-chip');
    await raw.first().waitFor();
    await flick(from, raw.first(), 4, -90);
    const left = Date.now();
    await maker.locator('.kt-chip').first().waitFor();
    thrown = Math.max(thrown, Date.now() - left);
    await until(() => from.locator('.kt-chip').count(), (n) => n === 0);
    check(`the raw ${part} is on one phone only after a flick`, (await chips()) === 1);
    await maker.locator('.kt-chip').first().click();
    const work = maker.locator('.kt-work');
    await work.waitFor();
    if (WORK[station].kind === 'timed') {
      await work.click();
      check('a tap too early does nothing but say so', (await maker.getByText('Not yet.').count()) === 1 && (await work.count()) === 1);
      await maker.locator('.kt-work[data-at="now"]').waitFor({ timeout: 8000 });
      await work.click();
    } else {
      for (let i = 0; i < WORK[station].taps; i += 1) {
        await maker.waitForTimeout(110);
        await work.click();
      }
    }
    await maker.locator('.kt-chip[data-state="ready"]').waitFor();
    if (maker === grill) await flick(grill, grill.locator('.kt-chip').first(), 0, -90);
    await pass.locator('.kt-chip[data-state="ready"]').click();
    await pass.locator('.kt-on-plate').nth(MENU[order.dish].indexOf(part)).waitFor();
  }
  check('a throw is on the next phone within a second, page and all', thrown < 1_000, `${thrown} ms at most`);
  await fits(pass, 'kitchen plate');
  await pass.getByRole('button', { name: 'Ring the bell' }).click();
  const points = await until(() => text(host.locator('.kt-score')), (s) => s !== '0');
  check('the plate is paid on every phone, for everybody at once', ['100', '150'].includes(points) && (await until(() => text(mate.locator('.kt-score')), (s) => s === points)) === points && (await until(() => text(third.locator('.kt-score')), (s) => s === points)) === points, points);

  // A flick at nobody, and a throw with the keyboard.
  await crate(grill, 0).click();
  const chip = grill.locator('.kt-chip').first();
  await chip.waitFor();
  await flick(grill, chip, 90, 0);
  await grill.waitForTimeout(400);
  check('a flick at an edge with nobody past it goes nowhere', (await grill.locator('.kt-chip').count()) === 1);
  await chip.focus();
  await grill.keyboard.press('ArrowUp');
  await pass.locator('.kt-chip').first().waitFor();
  check('the arrow keys throw as well', (await until(() => grill.locator('.kt-chip').count(), (n) => n === 0)) === 0);
  await pass.locator('.kt-chip').first().focus();
  await pass.keyboard.press('Delete');
  check('and the Delete key bins', (await until(chips, (n) => n === 0)) === 0);

  // A phone goes dark with the game on.
  const station = (await mine(pass)).stations.join();
  const away = pass.url();
  await pass.goto('about:blank');
  await grill.locator('.kt-edge[data-asleep="true"]').waitFor({ timeout: 8000 });
  await crate(grill, 0).click();
  await grill.locator('.kt-chip').first().waitFor();
  await flick(grill, grill.locator('.kt-chip').first(), 0, -90);
  const home = await until(async () => (await mine(grill)).counter, (c) => c[0]?.flew?.back === 'dark');
  check('a throw at a phone that is asleep comes back', home.length === 1 && home[0].flew?.back === 'dark' && (await until(() => grill.locator('.kt-chip:not([data-leaving])').count(), (n) => n === 1)) === 1);
  await pass.goto(away);
  await pass.locator('.kt-station').waitFor();
  check('and its owner comes back to the same station', (await mine(pass)).stations.join() === station && (await until(() => grill.locator('.kt-edge[data-asleep="true"]').count(), (n) => n === 0)) === 0);

  // The later rounds: each problem on the phone it strikes.
  await turnTo((s, now) => Object.assign(s, { round: 1, phase: 'cook', phaseAt: now - 120_500, phaseEnds: now - 500, orders: [], nextOrderAt: now + 60_000 }));
  await host.locator('.kt-call svg.kt-problem').waitFor();
  check('between rounds the phone says what goes wrong next', (await text(host.locator('.kt-call p'))) === 'Next: something catches fire.');
  await fits(host, 'kitchen rest');
  const soon = (at) => (s, now) => Object.assign(s, { round: 5, phase: 'cook', phaseAt: now - at, phaseEnds: now - at + 120_000, struck: ['30000', '52000', '74000', '92000'].findIndex((ms) => Number(ms) >= at - 500), orders: [], food: [], nextOrderAt: now + 60_000, walked: [] });
  await turnTo(soon(30_000));
  await grill.locator('.kt-fire').waitFor();
  await fits(grill, 'kitchen fire');
  for (let i = 0; i < 10; i += 1) {
    await grill.waitForTimeout(110);
    await grill.locator('.kt-fire').click();
  }
  check('ten taps put the fire out', (await until(() => grill.locator('.kt-fire').count(), (n) => n === 0)) === 0);
  await turnTo(soon(52_000));
  await host.locator('.kt-night').waitFor();
  await fits(host, 'kitchen dark');
  const before = [(await mine(grill)).stations.join(), (await mine(pass)).stations.join()];
  await turnTo(soon(74_000));
  const after = await until(async () => [(await mine(grill)).stations.join(), (await mine(pass)).stations.join()], (now) => now[0] !== before[0]);
  check('two stations trade places', after.join('|') === [...before].reverse().join('|'));
  check('and the phone says where it stands now', (await until(() => grill.locator('.kt-news').textContent().catch(() => ''), (s) => s === "You're on the board and window now")) === "You're on the board and window now");
  await turnTo(soon(92_000));
  await pass.locator('.kt-ticket').nth(2).waitFor();
  check('a whole team is three orders at once', (await pass.locator('.kt-ticket').count()) === 3);
  await fits(pass, 'kitchen team');

  // Three walkouts close the kitchen, and the lobby says what got away.
  await turnTo((s, now) => {
    s.orders = s.orders.map((o) => ({ ...o, until: now - 1 }));
  });
  await Promise.all([...phones, third].map((p) => p.locator('.kt-end').waitFor()));
  check('three walkouts close the kitchen and the lobby shows the three', (await host.locator('.kt-end li').count()) === 3 && (await text(host.locator('.kt-end p'))) === 'Closed in round 5. 3 walked out.');
  check('one score for everyone', (await text(mate.locator('.kt-end-score'))) === points && (await host.locator('.pty-results').count()) === 0);
  await shots(host, 'party-after');
  // Again, in one tap, now with the third.
  await host.getByRole('button', { name: 'Order Up again' }).click();
  await third.locator('.kt-station').waitFor();
  check('one tap plays again, and the latecomer has a station', (await until(async () => (await mine(third))?.edges.length, (n) => n === 2)) === 2);
  await host.getByRole('button', { name: 'Menu' }).click();
  await host.getByRole('button', { name: 'End game' }).click();
  // One stray press must not end it for the whole room: the key asks first (docs/FRONTEND.md §9h).
  check('ending a game for everyone asks first, and says so', (await text(host.locator('dialog[data-quit-ask] p'))) === 'The game ends for everyone here.' && (await third.locator('.kt').count()) === 1);
  await host.locator('dialog[data-quit-ask] [data-quit-yes]').click();
  await mate.locator('.pty-qr').waitFor();
  check('the host can end a game for everyone', (await third.locator('.kt').count()) === 0);
  for (const p of [third, mate, host]) {
    await p.getByRole('button', { name: 'Leave' }).click();
    await p.waitForURL(/\/party$/);
  }
  if (wasMate) await staff.setViewportSize(wasMate);
  await context.close();
  await late.close();
}
