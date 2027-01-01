// Afterclass — Pass It Back and Space Bus in real browsers (docs/PASSBACK.md, docs/SPACEBUS.md), walked by
// scripts/e2e-platform.mjs on five phones in one room, two of them small ones that asked for less motion:
//
//   nobody can start an exam with fewer than four; with five, each phone is told its own role and nobody else's
//   an answer is held, written on a slip, flicked to the phone past the edge, and copied there
//   the arrow keys throw too, a TA who finds a sheet in the open costs a strike, and two put a player out
//   the snitch calls a TA from the same seating plan everybody has; the vote; the lobby says who was who
//   then one sky over the same five phones: a drag flies a bus off one phone and onto the next, the arrow
//   keys bring it back, letting go stops it, a bus that is knocked out counts down, and the lobby has two scores
//
// The long waits are skipped by moving the room's own clock in the database, as scripts/e2e-party.mjs does.
import { auditLayout } from './layout-audit.mjs';
import { party } from '../packages/core/dist/index.js';

const SMALL = { width: 320, height: 568 };
const PHONE = { width: 390, height: 760 };
const DESK = { width: 1280, height: 800 };
const { exam, space } = party;

/** `t` is what the platform suite already has: its browser, its checks, and a player and a staff page signed in. */
export async function walkPhones(t) {
  const { browser, WEB, run, sql, go, check, text, until, signInQuietly, page, playerContext, staff, errors } = t;
  if ((await playerContext.request.get(`${WEB}/api/v1/party`)).status() === 404) {
    check('the room games are on for this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to a copy of scripts/e2e-games.json on the API and the web app');
    return;
  }
  const contexts = [];
  for (const [i, more] of [{ viewport: SMALL, reducedMotion: 'reduce' }, { viewport: SMALL, reducedMotion: 'reduce' }, { viewport: PHONE, hasTouch: true }].entries()) {
    const context = await browser.newContext(more);
    await signInQuietly(context, `row${i}${run}`);
    contexts.push(context);
  }
  const was = [page, staff].map((p) => p.viewportSize());
  const phones = [page, staff, ...(await Promise.all(contexts.map((c) => c.newPage())))];
  for (const p of phones.slice(2)) p.on('pageerror', (err) => errors.push(String(err)));
  for (const p of [page, staff]) await p.setViewportSize(PHONE);

  // ---- Five phones sit down -----------------------------------------------------------------------------
  const [host] = phones;
  await go(host, `${WEB}/party`);
  await host.getByRole('button', { name: 'Open a room' }).click();
  await host.waitForURL(/\/party\/[A-Z]{4}$/);
  const code = new URL(host.url()).pathname.split('/').pop();
  const sit = async (p) => {
    await go(p, `${WEB}/party/${code}`);
    await p.getByRole('button', { name: 'Sit down' }).click();
    await p.locator('.pty-qr').waitFor();
  };
  const key = (name) => host.getByRole('button', { name, exact: true });
  await sit(phones[1]);
  await sit(phones[2]);
  await until(() => host.locator('.pty-seat:not([data-empty])').count(), (n) => n === 3);
  check('three phones can fly and cannot sit an exam', (await key('Space Bus').isEnabled()) && (await key('Pass It Back').isDisabled()));
  await sit(phones[3]);
  await sit(phones[4]);
  await until(() => host.locator('.pty-seat:not([data-empty])').count(), (n) => n === 5);

  const see = async (p) => (await (await p.context().request.get(`${WEB}/api/v1/party/rooms/${code}`)).json()).room;
  /**
   * The same, worked out here from the room's row: waiting on something asks many times a second, and the
   * route has a limit. What the server really sends is read with `see`.
   */
  const ids = {};
  const peek = async (p) => {
    const [row] = await sql('SELECT state FROM party_rooms WHERE code = $1 AND closed_at IS NULL', [code]);
    const { game } = row.state;
    const handles = Object.fromEntries(Object.entries(ids).map(([handle, id]) => [id, handle]));
    return game && party.GAMES[game.id].view(game.state, ids[p.handle], (id) => handles[id] ?? id);
  };
  const mine = async (p) => (await peek(p)).you;
  for (const p of phones) {
    p.handle = (await see(p)).you.handle;
  }
  /** Changes the game as if time had passed. The pass that runs each second then plays whatever is due. */
  const turnTo = async (change) => {
    const [row] = await sql('SELECT id, state FROM party_rooms WHERE code = $1 AND closed_at IS NULL', [code]);
    change(row.state.game.state, Date.now());
    await sql('UPDATE party_rooms SET state = $2, seq = seq + 1, deadline_at = now() WHERE id = $1', [row.id, JSON.stringify(row.state)]);
  };
  /** Nothing off the screen, cut off or laid over something else, and every key big enough for a thumb. */
  const fits = async (p, name) => {
    const before = p.viewportSize();
    for (const viewport of [SMALL, PHONE, DESK]) {
      await p.setViewportSize(viewport);
      await p.waitForTimeout(350);
      // The site's own bar is allowed to clip its name on the narrowest phones (rooms.css); it is not the game's.
      const problems = (await auditLayout(p)).filter((x) => !x.includes('ac-bar-mark'));
      check(`${name} @${viewport.width}x${viewport.height} fits`, problems.length === 0, problems.slice(0, 4).join('; '));
      const small = await p.locator('.pty-play button:visible').evaluateAll((all) => all.map((b) => [b.getAttribute('aria-label') ?? b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44 || r.bottom > globalThis.innerHeight - 8).map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`));
      check(`${name} @${viewport.width}x${viewport.height}: every key is 44 px or more and clear of the bottom edge`, small.length === 0, small.join('; '));
      if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/${name.replaceAll(' ', '-')}-${viewport.width}.png` });
    }
    await p.setViewportSize(before);
  };
  const flick = async (p, at, dx, dy) => {
    const box = await at.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + dx / 2, y + dy / 2);
    await p.mouse.move(x + dx, y + dy);
    await p.mouse.up();
  };
  const hold = async (p, at, ms) => {
    const box = await at.boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();
    await p.waitForTimeout(ms);
    await p.mouse.up();
  };

  // ---- Pass It Back ----------------------------------------------------------------------------------------
  await key('Pass It Back').click();
  await Promise.all(phones.map((p) => p.locator('.psb-who').waitFor()));
  const pictures = await Promise.all(phones.map(see));
  // Who sits where, as the database names them: a page only ever sees usernames.
  await turnTo((s) => s.table.seats.forEach((id, i) => (ids[pictures[0].game.view.seats[i].handle] = id)));
  const roles = pictures.map((r) => r.game.view.you.role);
  check('five sit an exam with one snitch', roles.filter((r) => r === 'snitch').length === 1 && roles.filter((r) => r === 'cheater').length === 4, roles.join());
  const leaks = pictures.filter((r) => {
    const { you, ...rest } = r.game.view;
    // The list of games every phone can start is the same for all, and one of them is called Snitch.
    return JSON.stringify(r.games) !== JSON.stringify(pictures[0].games) || /role|brain|snitch|friend|saboteur/i.test(JSON.stringify({ ...r, games: [], game: rest })) || JSON.stringify(you).match(/"role"/g).length !== 1;
  });
  check("no phone is sent another player's role or brain", leaks.length === 0);
  const pages = await Promise.all(phones.map((p) => p.locator('.psb').textContent()));
  check('a phone lying on the table does not say who its owner is', pages.every((s) => s.includes('Hold to see who you are') && !/snitch|cheater/i.test(s)));
  await phones[0].locator('.psb-peek').focus();
  await phones[0].keyboard.down('Enter');
  check('until its owner holds it', (await text(phones[0].locator('.psb-peek b'))) === (roles[0] === 'snitch' ? 'The snitch' : 'Cheater'));
  await phones[0].keyboard.up('Enter');
  // A screen reader can't hold: its click comes with no finger and no key before it.
  await phones[0].waitForTimeout(600);
  const tapped = () => phones[0].locator('.psb-peek').evaluate((el) => el.click());
  await tapped();
  check('a screen reader opens it with a click', (await text(phones[0].locator('.psb-peek b'))) === (roles[0] === 'snitch' ? 'The snitch' : 'Cheater'));
  await tapped();
  check('and shuts it with another', (await text(phones[0].locator('.psb-peek b'))) === 'Hold to see who you are');
  await fits(phones[3], 'passback deal');
  await turnTo((s, now) => Object.assign(s, { phaseEnds: now - 1 }));
  await Promise.all(phones.map((p) => p.locator('.psb-grid').waitFor()));
  // The TAs are kept at the door until they are wanted, and the sheet and the phone start with the first player.
  await turnTo((s) => {
    // The first question is one anybody can solve: dealt at random it may need the phone, which is a longer hold.
    s.questions[0].hard = 1;
    // Whoever sits beside the first player is caught below, so the snitch is moved to somebody else.
    const [from, to] = [Object.keys(s.sitters).find((id) => s.sitters[id].role === 'snitch'), ids[phones[3].handle]];
    const [a, b] = [s.sitters[from], s.sitters[to]];
    Object.assign(s.sitters, { [from]: { ...a, role: b.role, left: b.left }, [to]: { ...b, role: a.role, left: a.left } });
    Object.assign(s, { tas: [], nextTaAt: s.phaseEnds + 1, things: s.things.map((x) => ({ ...x, on: ids[host.handle], under: false })) });
  });
  const right = phones.find((p) => p.handle === pictures[0].game.view.seats[1].handle);
  await until(async () => (await mine(host)).things.length, (n) => n === 2);
  await host.locator('.psb-thing').nth(1).waitFor();
  const first = host.locator('.psb-q').first();
  await hold(host, first, 400);
  await host.waitForTimeout(500);
  check('letting go early answers nothing', (await mine(host)).paper[0] === null);
  await hold(host, first, exam.WORK_MS.head + 500);
  check('holding a question answers it', (await until(async () => (await mine(host)).paper[0], Boolean)) !== null && (await until(() => first.getAttribute('data-done'), (d) => d === 'true')) === 'true');
  await first.click();
  const note = host.locator('.psb-thing[data-kind="note"]');
  await note.waitFor();
  check('a tap on an answer writes it on a slip', (await mine(host)).things.some((x) => x.kind === 'note' && x.q === 0));
  const onPhones = async (kind) => (await Promise.all(phones.map(mine))).map((y) => y.things.filter((x) => x.kind === kind).length);
  await flick(host, note, 110, 0);
  const slip = right.locator('.psb-thing[data-kind="note"]');
  await slip.waitFor();
  check('a flick puts it on the phone past that edge, and only there', (await onPhones('note')).reduce((a, b) => a + b, 0) === 1 && (await until(() => note.count(), (n) => n === 0)) === 0);
  await slip.click();
  check('and it is copied there with a tap', (await until(async () => (await mine(right)).paper[0], Boolean)) === (await mine(host)).paper[0]);
  const sheet = host.locator('.psb-thing[data-kind="sheet"]');
  await sheet.focus();
  await host.keyboard.press('ArrowRight');
  await right.locator('.psb-thing[data-kind="sheet"]').waitFor();
  check('the arrow keys throw as well', (await onPhones('sheet')).reduce((a, b) => a + b, 0) === 1);
  await fits(right, 'passback desk');
  await right.getByRole('button', { name: 'Hide it' }).click();
  check('hiding slides it under the paper', (await until(async () => (await mine(right)).things.every((x) => x.under), Boolean)) === true);
  await right.getByRole('button', { name: 'Take it out' }).click();
  await until(async () => (await mine(right)).things.every((x) => !x.under), Boolean);

  // A TA finds the sheet lying in the open, twice.
  const visit = (who) => (s, now) => {
    const id = ids[who.handle];
    s.sitters[id].calmUntil = 0;
    s.things = s.things.map((x) => (x.kind === 'sheet' ? { ...x, on: id, under: false, outAt: now - 5_000 } : x));
    s.tas = [{ id: 1, on: id, at: now, until: now + 5_000, from: 'left', next: id, goal: null }];
  };
  await turnTo(visit(right));
  await right.locator('.psb-ta[data-state="here"]').waitFor();
  check('a TA who sees it gives a strike', (await until(async () => (await mine(right)).strikes, (n) => n === 1)) === 1);
  await fits(right, 'passback TA');
  await turnTo(visit(right));
  check('the second puts a player out', (await until(async () => (await mine(right)).caught, Boolean)) === true);
  await right.locator('.psb-stamp').waitFor();
  check('and everybody sees who', (await peek(host)).seats.find((s) => s.handle === right.handle).caught === true);
  await fits(right, 'passback out');

  // Everybody has the same key and the same plan; only the snitch's does anything.
  const snitch = phones[3];
  const clean = phones.find((p) => p !== snitch && p !== right);
  // The snitch is somebody who is still in, and there is a TA to call.
  await turnTo((s, now) => {
    const at = ids[clean.handle];
    Object.assign(s, { tas: [{ id: 1, on: at, at: now, until: now + 60_000, from: null, next: at, goal: null }] });
  });
  const plans = [];
  for (const p of [snitch, clean]) {
    await p.getByRole('button', { name: 'Seats' }).click();
    await p.locator('.psb-plan').waitFor();
    plans.push((await p.locator('.psb-plan button').evaluateAll((all) => all.map((b) => b.className))).sort().join());
  }
  check("the snitch's seating plan has the same keys as everyone else's", plans[0] === plans[1], plans.join(' | '));
  await fits(clean, 'passback seats');
  const calls = (await mine(snitch)).left;
  await snitch.locator('.psb-plan li button').first().click();
  check("a tap on a seat spends one of the snitch's calls", (await until(async () => (await mine(snitch)).left, (n) => n === calls - 1)) === calls - 1 && calls === exam.CALLS);
  await clean.locator('.psb-plan li button').first().click();
  await clean.locator('.psb-plan').waitFor({ state: 'detached' });
  check('a tap by a cheater only closes the plan', (await mine(clean)).left === 0);

  // The bell, the vote, and who everybody was.
  await turnTo((s, now) => Object.assign(s, { phaseEnds: now - 1 }));
  await Promise.all(phones.map((p) => p.getByText('Who snitched?').waitFor()));
  await fits(host, 'passback vote');
  for (const p of phones) {
    const target = p === snitch ? clean : snitch;
    await p.getByRole('button', { name: `Vote for @${target.handle}`, exact: true }).click();
    await until(async () => (await peek(p))?.you?.vote ?? 0, (v) => v !== null);
  }
  // The vote closes by itself when the last one is in, or with its clock.
  if ((await peek(host))?.phase === 'vote') await turnTo((s, now) => Object.assign(s, { phaseEnds: now - 1 }));
  await Promise.all(phones.map((p) => p.locator('.psb-end').waitFor()));
  check('the lobby shows who everybody was', (await host.locator('.psb-cards li').count()) === 5 && (await text(host.locator('.psb-cards li[data-role="snitch"] .psb-seat-name'))) === `@${snitch.handle}`);
  await fits(host, 'passback end');

  // ---- Space Bus ---------------------------------------------------------------------------------------------
  await key('Space Bus').click();
  await Promise.all(phones.map((p) => p.locator('.spb-ready').waitFor()));
  check('before take off the phone shows two rows of phones', (await host.locator('.spb-rows li').count()) === 5);
  await fits(phones[3], 'spacebus ready');
  await turnTo((s, now) => Object.assign(s.sky, { ends: now - 1 }));
  await until(async () => (await peek(host)).sky.phase, (p) => p === 'fly');
  await host.locator('.spb-ready').waitFor({ state: 'detached' });
  const skyNow = () => peek(host);
  check('five players get a Computer to make the teams even', (await skyNow()).pilots.filter((p) => p === null).length === 1);
  /** Everyone else is set down far from the two phones being flown over, and nobody can be hit. */
  const calm = (s, now) => s.sky.buses.forEach((b, i) => Object.assign(b, { safe: now + 60_000, ...(i ? { x: b.home.x, y: b.home.y, h: b.h } : { x: 500, y: 750, h: 0, want: 0, go: false }), cpu: false }));
  await turnTo(calm);
  const neighbor = (await skyNow()).pilots[1];
  const canvas = host.locator('.spb-sky');
  const box = await canvas.boundingBox();
  const middle = [box.x + box.width / 2, box.y + box.height / 2];
  await host.mouse.move(...middle);
  await host.mouse.down();
  await host.mouse.move(middle[0] + 50, middle[1]);
  const flying = await until(async () => (await skyNow()).sky.buses[0], (b) => b.go);
  check('a drag to the right flies the bus to the right', flying.go && flying.want === 0);
  await host.getByText(`You're on @${neighbor.length > 12 ? `${neighbor.slice(0, 11)}…` : neighbor}'s phone`).waitFor();
  await host.mouse.up();
  const stopped = await until(async () => (await skyNow()).sky.buses[0], (b) => !b.go);
  check('off the edge it is on the phone beside, and letting go stops it', !stopped.go && space.windowAt(5, stopped) === 1, `${stopped.x},${stopped.y}`);
  const there = phones.find((p) => p.handle === neighbor);
  /** Whether a bus of the front row's color is drawn round this spot of a phone's own sky. */
  const drawn = (p, x, y) => p.locator('.spb-sky').evaluate((el, [fx, fy]) => {
    const { data } = el.getContext('2d').getImageData(Math.round(fx * el.width) - 24, Math.round(fy * el.height) - 24, 48, 48);
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 0xb9) < 12 && data[i + 1] > 240 && Math.abs(data[i + 2] - 0x3d) < 12) n += 1;
    return n > 40;
  }, [x, y]);
  const spot = [(stopped.x - space.WIDE) / space.WIDE, stopped.y / space.TALL];
  check('and it is drawn on that phone', (await until(() => drawn(there, ...spot), Boolean)) === true);
  await host.keyboard.down('ArrowLeft');
  const back = await until(async () => (await skyNow()).sky.buses[0], (b) => space.windowAt(5, b) === 0);
  await host.keyboard.up('ArrowLeft');
  check('the arrow keys fly it home', space.windowAt(5, back) === 0);
  await fits(host, 'spacebus flying');
  await turnTo((s, now) => Object.assign(s.sky.buses[0], { hits: 0, out: now + 4_900, go: false }));
  await host.getByText(/^Back in \d$/).waitFor();
  check('a bus that is out counts down to its return', true);
  await host.getByText(/^Back in \d$/).waitFor({ state: 'detached', timeout: 9000 });
  const home = await until(async () => (await skyNow()).sky.buses[0], (b) => b.out === 0);
  check('and comes back in the middle of its own phone', home.out === 0 && home.x === home.home.x && home.y === home.home.y, JSON.stringify(home));
  await turnTo((s, now) => Object.assign(s.sky, { ends: now - 1, points: [3, 2] }));
  await Promise.all(phones.map((p) => p.locator('.spb-end').waitFor()));
  check('the lobby shows two scores and names the Computer', (await text(host.locator('.spb-end h2'))) === 'Front row wins' && (await host.locator('.spb-side').count()) === 2 && (await host.locator('.spb-end').getByText('Computer').count()) === 1);
  await fits(host, 'spacebus end');

  for (const p of [...phones].reverse()) {
    await p.getByRole('button', { name: 'Leave' }).click();
    await p.waitForURL(/\/party$/);
  }
  for (const [i, p] of [page, staff].entries()) if (was[i]) await p.setViewportSize(was[i]);
  for (const context of contexts) await context.close();
}
