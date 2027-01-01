// Afterclass — the seven pregame games in real browsers (docs/PARTY.md §6b), walked by scripts/e2e-platform.mjs
// on five phones in one room, two of them small ones that asked for less motion:
//
//   Read the Room: one drags to where they are, nobody is sent where, the rest guess and it shows
//   Due at 11:59: a piece and the charger are thrown, a battery dies, the last piece brings up Submit, all press
//   Snitch: the host picks the night, a mission is read under a finger, seen by its watcher, and only then counted
//   Fire Alarm: every job is done by hand and thrown, it goes off, and somebody who is out blows smoke
//   On Trial: a charge is swapped, a lawyer sits down early, the jury votes and it shows
//   Wrong Stop: a lane, the horn, the cord and a door, each on the phone whose job it is, and a stop is made
//   Noise Complaint: one of them has no beat and is sent nothing, gets caught, and names it
//
// The long waits are skipped by moving the room's own clock in the database, as scripts/e2e-phones.mjs does.
import { auditLayout } from './layout-audit.mjs';
import { party } from '../packages/core/dist/index.js';

const SMALL = { width: 320, height: 568 };
const PHONE = { width: 390, height: 760 };
const DESK = { width: 1280, height: 800 };

/** `t` is what the platform suite already has: its browser, its checks, and a player and a staff page signed in. */
export async function walkPregame(t) {
  const { browser, WEB, run, sql, go, check, text, until, signInQuietly, page, playerContext, staff, errors, only } = t;
  if ((await playerContext.request.get(`${WEB}/api/v1/party`)).status() === 404) {
    check('the pregame games are on for this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to a copy of scripts/e2e-games.json on the API and the web app');
    return;
  }
  const contexts = [];
  for (const [i, more] of [{ viewport: SMALL, reducedMotion: 'reduce' }, { viewport: SMALL, reducedMotion: 'reduce' }, { viewport: PHONE, hasTouch: true }].entries()) {
    const context = await browser.newContext(more);
    await signInQuietly(context, `pre${i}${run}`);
    contexts.push(context);
  }
  const was = [page, staff].map((p) => p.viewportSize());
  const phones = [page, staff, ...(await Promise.all(contexts.map((c) => c.newPage())))];
  for (const p of phones.slice(2)) p.on('pageerror', (err) => errors.push(String(err)));
  for (const p of [page, staff]) await p.setViewportSize(PHONE);

  // ---- Five phones sit down ------------------------------------------------------------------------------
  const [host] = phones;
  await go(host, `${WEB}/party`);
  await host.getByRole('button', { name: 'Open a room' }).click();
  await host.waitForURL(/\/party\/[A-Z]{4}$/);
  const code = new URL(host.url()).pathname.split('/').pop();
  for (const p of phones.slice(1)) {
    await go(p, `${WEB}/party/${code}`);
    await p.getByRole('button', { name: 'Sit down' }).click();
    await p.locator('.pty-qr').waitFor();
  }
  await until(() => host.locator('.pty-seat:not([data-empty])').count(), (n) => n === 5);
  const see = async (p) => (await (await p.context().request.get(`${WEB}/api/v1/party/rooms/${code}`)).json()).room;
  const handles = {};
  for (const p of phones) {
    p.handle = (await see(p)).you.handle;
    [{ id: p.id }] = await sql('SELECT id FROM "User" WHERE "publicHandle" = $1', [p.handle]);
    handles[p.id] = p.handle;
  }
  const by = (id) => phones.find((p) => p.id === id);
  const others = (...some) => phones.filter((p) => !some.includes(p));
  const row = async () => (await sql('SELECT id, state, seq FROM party_rooms WHERE code = $1 AND closed_at IS NULL', [code]))[0];
  const now = async () => (await row()).state.game?.state ?? null;
  /** What a phone would be told, worked out here: the route has a limit, and waiting asks many times a second. */
  const peeks = async (some) => {
    const { game } = (await row()).state;
    return some.map((p) => game && party.GAMES[game.id].view(game.state, p.id, (id) => handles[id] ?? id));
  };
  const peek = async (p) => (await peeks([p]))[0];
  /** Changes the game as if time had passed. The pass that runs each second then plays whatever is due. */
  const turnTo = async (change) => {
    for (;;) {
      // Read together: a pass between two reads would be written over.
      const { id, state, seq } = await row();
      change(state.game.state, Date.now());
      const done = await sql('UPDATE party_rooms SET state = $2, seq = seq + 1, deadline_at = now() WHERE id = $1 AND seq = $3 RETURNING id', [id, JSON.stringify(state), seq]);
      if (done.length) return;
    }
  };
  const end = () => turnTo((s, at) => Object.assign(s, { endsAt: at - 1 }));
  const phase = (name) => until(async () => (await now())?.phase ?? 'lobby', (p) => p === name);
  const start = async (name) => {
    await host.getByRole('button', { name: new RegExp(`^${name}( again)?$`) }).click();
    await Promise.all(phones.map((p) => p.locator('.gk').waitFor()));
  };
  const over = () => Promise.all(phones.map((p) => p.locator('.gk-end').waitFor()));
  /** Nothing off the screen, cut off or laid over something else, and every key big enough for a thumb. */
  const fits = async (p, name) => {
    const before = p.viewportSize();
    for (const viewport of [SMALL, PHONE, DESK]) {
      await p.setViewportSize(viewport);
      await p.waitForTimeout(300);
      // The site's own bar is allowed to clip its name on the narrowest phones (rooms.css); it is not the game's.
      const problems = (await auditLayout(p)).filter((x) => !x.includes('ac-bar-mark'));
      check(`${name} @${viewport.width}x${viewport.height} fits`, problems.length === 0, problems.slice(0, 4).join('; '));
      const small = await p.locator('.pty-play button:visible').evaluateAll((all) => all.map((b) => [b.getAttribute('aria-label') ?? b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44 || r.bottom > globalThis.innerHeight - 4).map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`));
      check(`${name} @${viewport.width}x${viewport.height}: every key is 44 px or more and on the screen`, small.length === 0, small.join('; '));
      if (process.env.E2E_SHOTS) await p.screenshot({ path: `${process.env.E2E_SHOTS}/${name.replaceAll(' ', '-')}-${viewport.width}.png` });
    }
    await p.setViewportSize(before);
  };
  const middle = async (at) => {
    const box = await at.boundingBox();
    return [box.x + box.width / 2, box.y + box.height / 2];
  };
  const press = async (p, at, ms = 0) => {
    await p.mouse.move(...(await middle(at)));
    await p.mouse.down();
    if (ms) await p.waitForTimeout(ms);
    await p.mouse.up();
  };
  const fling = async (p, from, to) => {
    const [a, b] = [await middle(from), await middle(to)];
    await p.mouse.move(...a);
    await p.mouse.down();
    await p.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    await p.mouse.move(...b);
    await p.mouse.up();
  };
  const game = async (id, walk) => {
    if (!only || only.includes(id)) await walk();
  };

  // ---- Read the Room -------------------------------------------------------------------------------------
  await game('readroom', async () => {
    await start('Read the Room');
    const on = by((await now()).queue[0]);
    const rest = others(on);
    const line = (await peek(on)).line[0];
    await on.getByRole('button', { name: 'Not this one' }).click();
    check('whoever is on the spot can pass on a question', (await until(async () => (await peek(on)).line[0], (l) => l !== line)) !== line);
    const field = await on.locator('.rr-field').boundingBox();
    await on.mouse.click(field.x + field.width / 2, field.y + field.height * 0.3);
    await on.getByRole('button', { name: 'That’s me' }).click();
    await phase('guess');
    const told = await see(rest[0]);
    check('nobody is sent where they put themselves', told.game.view.spot === null && told.game.view.mine === null && told.game.view.drops.length === 0);
    await rest[0].getByText(`Where is @${on.handle}?`).waitFor();
    await fits(rest[0], 'readroom guess');
    for (const [i, p] of rest.entries()) {
      const box = await p.locator('.rr-field').boundingBox();
      await p.mouse.click(box.x + box.width / 2, box.y + box.height * (0.3 + i * 0.2));
      await p.getByRole('button', { name: 'Lock it in' }).click();
    }
    await Promise.all(phones.map((p) => p.locator('.rr[data-phase="show"]').waitFor()));
    const drops = (await peek(host)).drops;
    check('the closest guess gets three', drops.length === 4 && drops.find((d) => d.handle === rest[0].handle).points === 3, JSON.stringify(drops));
    await fits(host, 'readroom show');
    await turnTo((s, at) => Object.assign(s, { queue: s.queue.slice(0, 1), endsAt: at - 1 }));
    await over();
    check('the lobby says who read the room', (await text(host.locator('.gk-end h2'))) === `@${rest[0].handle} wins`);
  });

  // ---- Due at 11:59 --------------------------------------------------------------------------------------
  await game('due', async () => {
    await start('Due at 11:59');
    const seen = await Promise.all(phones.map(see));
    check("no phone is told whose part is whose, or whose battery it is", seen.every((r) => r.game.view.group.every((g) => Object.keys(g).sort().join() === 'dark,handle,have,pressed')));
    await end();
    await phase('work');
    const s = await now();
    const piece = s.pieces.find((x) => x.on !== null);
    const from = by(piece.on);
    const to = by(piece.of);
    await from.locator('.du-piece').first().waitFor();
    const thing = from.getByRole('button', { name: `A piece of the ${party.project.PARTS[s.parts[piece.of]].toLowerCase()}` }).first();
    await fits(from, 'due desk');
    // Which parts a phone holds is the luck of the deal, so the widest name is tried on every piece, then put back.
    const widest = party.project.PARTS.indexOf('Sources');
    const deal = (parts) => turnTo((x) => Object.assign(x, { parts }));
    const named = async (name) => until(() => from.locator('.du-piece b').allTextContents(), (all) => all.length > 0 && all.every((n) => n === name));
    await deal(Object.fromEntries(Object.keys(s.parts).map((id) => [id, widest])));
    check('every piece says Sources', (await named('Sources')).every((n) => n === 'Sources'));
    await fits(from, 'due desk of Sources');
    // Before the site's own font arrives the same word is wider, so it needs room to spare, not a bare fit.
    const size = from.viewportSize();
    await from.setViewportSize(SMALL);
    const spare = await from.locator('.du-piece b').evaluateAll((all) => all.map((b) => {
      const words = globalThis.document.createRange();
      words.selectNodeContents(b);
      return Math.round(b.clientWidth - words.getBoundingClientRect().width);
    }));
    check('the widest name has room to spare on the smallest phone', spare.length > 0 && Math.min(...spare) >= 8, spare.join());
    await from.setViewportSize(size);
    await deal(s.parts);
    await thing.waitFor();
    await fling(from, thing, from.locator('.gk-people li').filter({ hasText: `@${to.handle}` }));
    const have = async (p) => (await now()).pieces.filter((x) => x.of === p.id && x.on === null).length;
    check('a piece flicked at whoever needs it goes into their part', (await until(() => have(to), (n) => n === 1)) === 1);
    // The charger is thrown with two taps, to the phone whose battery is going.
    const holder = by((await now()).charger);
    const dying = others(holder)[0];
    await turnTo((x, at) => Object.assign(x, { low: { who: dying.id, dies: at + 14_000 }, dead: null }));
    await dying.getByText('Yell for the charger.').waitFor();
    check('a battery that is going says so on that phone only', (await peeks(others(dying))).every((v) => v.you.dies === null));
    await holder.getByRole('button', { name: 'The charger' }).focus();
    await holder.keyboard.press('Enter');
    await holder.getByRole('button', { name: `Throw it to @${dying.handle}` }).click();
    check('the charger saves it', (await until(async () => (await now()).charger, (c) => c === dying.id)) === dying.id && (await now()).low === null);
    await turnTo((x, at) => Object.assign(x, { low: { who: holder.id, dies: at - 1 } }));
    await holder.getByText(/^Dead\. Back in \d+\.$/).waitFor();
    check('one that nobody saves goes dark', (await peek(dying)).group.find((g) => g.handle === holder.handle).dark === true);
    await fits(holder, 'due dead');
    await turnTo((x) => {
      const last = x.pieces.find((q) => q.on !== null && q.on !== holder.id);
      Object.assign(x, { dead: null, low: null, nextLow: x.endsAt, pieces: x.pieces.map((q) => (q === last ? q : { ...q, on: null })) });
    });
    const left = (await now()).pieces.find((q) => q.on !== null);
    const p = by(left.on);
    await until(() => p.locator('.du-piece').count(), (n) => n === 1);
    // A screen reader only clicks; a finger's tap ends in a click too. Each picks it up or puts it down once.
    const last = p.locator('.du-piece');
    const held = () => last.getAttribute('aria-pressed');
    await last.evaluate((el) => el.dispatchEvent(new globalThis.MouseEvent('click', { bubbles: true, detail: 1 })));
    check('a click with no finger picks a piece up', (await until(held, (h) => h === 'true')) === 'true');
    await last.click();
    check('a tap puts it down once', (await until(held, (h) => h === 'false')) === 'false');
    await last.focus();
    await p.keyboard.press('Enter');
    await p.getByRole('button', { name: `Throw it to @${handles[left.of]}` }).click();
    await Promise.all(phones.map((q) => q.locator('.du-submit').waitFor()));
    await fits(p, 'due submit');
    // One with the space bar and one the way a screen reader does it; the rest with a finger. A press is one press.
    const sends = [];
    phones.forEach((q) => q.on('request', (r) => r.url().endsWith('/move') && sends.push(r.postData())));
    await phones[0].locator('.du-submit').focus();
    const tapped = (el) => {
      el.dispatchEvent(new globalThis.PointerEvent('pointerdown', { bubbles: true }));
      el.dispatchEvent(new globalThis.MouseEvent('click', { bubbles: true, detail: 1 }));
    };
    await Promise.all(phones.map((q, i) => (i === 0 ? q.keyboard.press('Space') : i === 1 ? q.locator('.du-submit').evaluate((el) => el.click()) : q.locator('.du-submit').evaluate(tapped))));
    check('everybody pressing at once hands it in', (await phase('grade')) === 'grade' && (await now()).grades[0] !== 'F', JSON.stringify((await now()).grades));
    check('each of them pressed once', sends.length === phones.length, String(sends.length));
    await host.locator('.du-paper').waitFor();
    await fits(host, 'due grade');
    await turnTo((x, at) => Object.assign(x, { round: 4, grades: ['A', 'B', 'C', 'D', 'F'], endsAt: at - 1 }));
    await over();
    check('the lobby shows the GPA', (await text(host.locator('.du-gpa'))) === '2.00');
  });

  // ---- Snitch --------------------------------------------------------------------------------------------
  await game('snitch', async () => {
    await start('Snitch');
    check('only one phone picks how long', (await Promise.all(phones.map((p) => p.getByRole('button', { name: '1 hour' }).count()))).reduce((a, b) => a + b) === 1);
    await host.getByRole('button', { name: '1 hour' }).click();
    await Promise.all(phones.map((p) => p.locator('.sn-watch').waitFor()));
    const s = await now();
    const views = await Promise.all(phones.map(see));
    check("a watcher is never told whose it is, and a player is never told who is watching", views.every((r, i) => JSON.stringify(Object.keys(r.game.view.you.watching[0]).sort()) === '["id","what"]' && !/doer|watcher|tried/.test(JSON.stringify(r.game.view)) && r.game.view.you.mission !== null && i >= 0));
    const mission = s.missions[0];
    const doer = by(mission.doer);
    const watcher = by(mission.watcher);
    const words = party.secret.MISSIONS[mission.what];
    check('a phone in the open shows no mission', !(await doer.locator('.sn').textContent()).includes(words));
    await fits(doer, 'snitch night');
    const note = doer.locator('.sn-note[data-tone="yours"] .sn-fold');
    await note.focus();
    await doer.keyboard.down('Enter');
    check('until it is held', (await text(note)) === words, words);
    await doer.keyboard.up('Enter');
    check('and shuts when it is let go', (await text(note)) !== words);
    await doer.waitForTimeout(600);
    await note.evaluate((el) => el.dispatchEvent(new globalThis.MouseEvent('click', { bubbles: true, detail: 1 })));
    check('a screen reader, which cannot hold, opens it with a click', (await until(() => text(note), (t) => t === words)) === words);
    await note.evaluate((el) => el.click());
    check('and shuts it with another', (await until(() => text(note), (t) => t !== words)) !== words);
    await note.click();
    check("a finger's tap leaves it shut", (await text(note)) !== words);
    const accuse = async (w, who) => {
      await w.getByRole('button', { name: 'Saw it' }).click();
      await w.getByRole('button', { name: `It was @${who.handle}` }).click();
    };
    // Wrong names can pass one player a third to watch for: all of them can be reached.
    const before = s.missions;
    const real = new Map(before.map((m) => [m.id, m.watcher]));
    const three = before.filter((m) => m.doer !== watcher.id).slice(0, 3).map((m) => m.id);
    await turnTo((x) => Object.assign(x, { missions: x.missions.map((m) => (three.includes(m.id) ? { ...m, watcher: watcher.id } : m)) }));
    const more = watcher.getByRole('button', { name: '1 more to catch' });
    await more.waitFor();
    await fits(watcher, 'snitch three to catch');
    const clear = await more.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return [r.left + 4, r.right - 4].every((x) => el.contains(globalThis.document.elementFromPoint(x, r.top + r.height / 2)));
    });
    check("the room's menu is not laid over it", clear);
    await more.click();
    check('the third one to catch is a tap away', (await watcher.getByRole('button', { name: 'Saw it' }).count()) === 1 && (await watcher.getByRole('button', { name: '2 more to catch' }).count()) === 1);
    await turnTo((x) => Object.assign(x, { missions: x.missions.map((m) => ({ ...m, watcher: real.get(m.id) })) }));
    await until(() => watcher.locator('.sn-more').count(), (n) => n === 0);
    const wrong = others(doer, watcher)[0];
    await accuse(watcher, wrong);
    const moved = await until(async () => (await now()).missions.find((m) => m.id === mission.id).watcher, (w) => w !== watcher.id);
    check('a wrong name counts for nobody, and somebody else watches for it', moved !== watcher.id && Object.keys((await now()).did).length === 0);
    const second = by(moved);
    // That one may be watching for two now: only the one that was passed on is left to them.
    await turnTo((x) => Object.assign(x, { missions: x.missions.map((m) => (m.id === mission.id || m.watcher !== moved ? m : { ...m, watcher: null })) }));
    await until(() => second.getByRole('button', { name: 'Saw it' }).count(), (n) => n === 1);
    // A stand-in for the iPhone app, which is asked to hold the night's buzzes: picking a name must not let go of them.
    await second.evaluate(() => {
      globalThis.held = [];
      globalThis.webkit = { messageHandlers: { afterclass: { postMessage: async (m) => (m.do === 'buzzes' ? (globalThis.held.push(m.at.length), true) : m.do === 'notify.state' ? 'on' : null) } } };
    });
    await second.getByRole('button', { name: 'Saw it' }).click();
    await fits(second, 'snitch who');
    check('picking a name lets go of no buzz', (await second.evaluate(() => globalThis.held.includes(0))) === false);
    await second.getByRole('button', { name: 'Not yet' }).click();
    await accuse(second, doer);
    await doer.getByText('Somebody saw you. Nobody knows who.').waitFor();
    check('the right one counts for both', (await now()).did[doer.id] === 1 && (await now()).saw[second.id] === 1);
    await end();
    await over();
    check('the lobby adds the night up', (await host.locator('.gk-end li[data-first="true"]').count()) === 2);
  });

  // ---- Fire Alarm ----------------------------------------------------------------------------------------
  await game('firealarm', async () => {
    await start('Fire Alarm');
    await end();
    await phase('live');
    const views = await Promise.all(phones.map(see));
    check('no phone is told when it goes off', views.every((r) => r.game.view.endsAt === 0 && !/blows|heats|fuse/.test(JSON.stringify(r.game)) && r.game.deadline - r.now < 2_500));
    const holder = async () => by((await now()).alarm.on);
    /** Hands the holder a job, and waits for their page to have it: a hold begun on the alarm before it is let go when this one lands. */
    const give = async (job, off) => {
      await turnTo((s, at) => Object.assign(s, { blows: at + 90_000, heats: [], alarm: { ...s.alarm, job, off, done: false, heldAt: null, n: s.alarm.n + 1 } }));
      const { on, n } = (await now()).alarm;
      await by(on).locator(`.fa[data-mine="true"][data-n="${n}"]`).waitFor();
    };
    const pass = async (p, name) => {
      check(`${name} done, it can be thrown`, (await until(async () => (await now()).alarm.done, Boolean)) === true);
      await p.locator('.fa-alarm').waitFor();
    };
    await give('switches', [0, 3]);
    let p = await holder();
    await p.locator('.fa-switches').waitFor();
    await fits(p, 'firealarm switches');
    // A flip the server never got goes down again, and can be made again.
    await p.route('**/move', (route) => route.abort(), { times: 1 });
    await press(p, p.getByRole('switch', { name: 'Switch 1' }));
    check('a flip that was lost goes down again', (await until(() => p.getByRole('switch', { name: 'Switch 1' }).getAttribute('aria-checked'), (on) => on === 'false')) === 'false' && (await now()).alarm.off.includes(0));
    for (const i of [1, 4]) await press(p, p.getByRole('switch', { name: `Switch ${i}` }));
    await pass(p, 'the switches');
    await fits(p, 'firealarm throw');
    const before = (await now()).alarm.n;
    await fling(p, p.locator('.fa-alarm'), p.locator('.gk-people li').first());
    check('a flick throws it at somebody', (await until(async () => (await now()).alarm.n, (n) => n > before)) > before && (await holder()) !== p);
    await give('cover', []);
    p = await holder();
    await p.getByRole('button', { name: 'Hold to cover the detector' }).waitFor();
    await press(p, p.getByRole('button', { name: 'Hold to cover the detector' }), 400);
    await p.waitForTimeout(300);
    check('letting go of the detector early does nothing', (await now()).alarm.done === false);
    await press(p, p.getByRole('button', { name: 'Hold to cover the detector' }), party.fire.COVER_MS + 500);
    await pass(p, 'the detector');
    await p.locator('.fa-alarm').focus();
    await p.keyboard.press('Enter');
    await p.locator('.gk-people button').first().waitFor();
    // The phone shakes while it rings, so it is pressed where it is instead of waited for.
    await press(p, p.locator('.gk-people button').first());
    await until(async () => (await holder()) !== p, Boolean);
    await give('corners', []);
    p = await holder();
    await p.getByRole('button', { name: 'Hold the top corner' }).waitFor();
    await fits(p, 'firealarm corners');
    // Two fingers, which a mouse has not got.
    for (const name of ['top', 'bottom']) await p.getByRole('button', { name: `Hold the ${name} corner` }).evaluate((el, id) => ((el.setPointerCapture = () => {}), el.dispatchEvent(new globalThis.PointerEvent('pointerdown', { bubbles: true, pointerId: id }))), name.length);
    await pass(p, 'both corners');
    await turnTo((s, at) => Object.assign(s, { lives: { ...s.lives, [s.alarm.on]: 1 }, blows: at - 1, pulse: at - 1 }));
    await phase('boom');
    check('it goes off on whoever has it, and they are out', (await now()).lives[p.id] === 0);
    await host.getByText(/^It went off on/).waitFor();
    await fits(host, 'firealarm boom');
    await end();
    await phase('live');
    const target = await holder();
    await p.getByRole('button', { name: `Smoke @${target.handle}` }).click();
    await target.locator('.fa-smoke').waitFor();
    check('somebody who is out gets one cheap shot', (await until(async () => (await now()).shot.length, (n) => n === 1)) === 1 && (await until(() => p.locator('.gk-people button').count(), (n) => n === 0)) === 0);
    await turnTo((s, at) => {
      const up = s.players.filter((x) => s.lives[x] > 0);
      Object.assign(s, { phase: 'boom', alarm: null, endsAt: at - 1, lives: Object.fromEntries(s.players.map((x) => [x, x === up[0] ? 1 : 0])), out: [...s.out, ...up.slice(1)] });
    });
    await over();
    check('the lobby says who got out', /got out$/.test(await text(host.locator('.gk-end h2'))));
  });

  // ---- On Trial ------------------------------------------------------------------------------------------
  await game('ontrial', async () => {
    await start('On Trial');
    const { now: c } = await now();
    const [accused, roast, defend] = [c.accused, c.roast, c.defend].map(by);
    await accused.getByRole('button', { name: 'Charge me with something else' }).click();
    check('the accused can ask for another charge, once', (await until(async () => (await now()).now.charge, (x) => x !== c.charge)) !== c.charge && (await until(() => accused.getByRole('button', { name: /something else/ }).count(), (n) => n === 0)) === 0);
    await end();
    await roast.getByRole('button', { name: 'I rest my case' }).waitFor();
    await fits(roast, 'ontrial roast');
    await roast.getByRole('button', { name: 'I rest my case' }).click();
    await defend.getByRole('button', { name: 'I rest my case' }).click();
    const jury = others(accused, roast, defend);
    await Promise.all(jury.map((p) => p.getByRole('button', { name: 'Guilty', exact: true }).waitFor()));
    check('the three in the case have no vote', (await Promise.all([accused, roast, defend].map((p) => p.locator('.ot-votes').count()))).every((n) => n === 0));
    await fits(jury[0], 'ontrial vote');
    await jury[0].getByRole('button', { name: 'Guilty', exact: true }).click();
    check('the count is not out before it is in', (await see(accused)).game.view.verdict === null);
    await jury[1].getByRole('button', { name: 'Guilty', exact: true }).click();
    await Promise.all(phones.map((p) => p.locator('.ot-stamp').waitFor()));
    check('two guilty votes are a verdict', (await text(host.locator('.ot-stamp'))) === 'Guilty' && (await now()).scores[roast.id] === 2);
    await fits(host, 'ontrial verdict');
    await turnTo((s, at) => Object.assign(s, { n: s.cases, endsAt: at - 1 }));
    await over();
    check('the lobby says who won', (await text(host.locator('.gk-end h2'))) === `@${roast.handle} wins`);
  });

  // ---- Wrong Stop, by the campus's own name ----------------------------------------------------------------
  await game('wrongstop', async () => {
    await start('RU Screw');
    await host.locator('.rs-next').first().waitFor();
    await fits(host, 'wrongstop places');
    await end();
    await phase('drive');
    const views = await Promise.all(phones.map(see));
    const does = (duty) => phones[views.findIndex((r) => r.game.view.duties.includes(duty))];
    const keys = { wheel: 'lane', cord: 'aboard', doors: 'signs', who: 'rider', where: 'stop' };
    check('each thing there is to know is on one phone', Object.entries(keys).every(([duty, key]) => views.filter((r) => r.game.view[key] !== undefined).length === 1 && does(duty)), JSON.stringify(views.map((r) => Object.keys(r.game.view))));
    for (const p of phones) await fits(p, `wrongstop ${(await peek(p)).duties.join(' ')}`);
    // A quiet road and plenty of time, with the right stop next.
    await turnTo((s, at) => Object.assign(s, { lane: 1, pulled: false, strikes: 0, dents: 0, past: 0, hit: 0, road: { ...s.road, target: 0, hazards: [], signs: s.road.signs.map((x, i) => ({ ...x, at: at + 60_000 + i * 9_000 })) } }));
    const wheel = does('wheel');
    await wheel.getByRole('button', { name: 'Left', exact: true }).click();
    check('the wheel changes lane', (await until(async () => (await now()).lane, (n) => n === 0)) === 0 && (await until(() => wheel.getByRole('button', { name: 'Left', exact: true }).isDisabled(), Boolean)) === true);
    const honked = (await now()).honked;
    await does('horn').getByRole('button', { name: 'Honk' }).click();
    check('the horn honks', (await until(async () => (await now()).honked, (n) => n > honked)) > honked);
    await press(does('cord'), does('cord').locator('.rs-cord > button'));
    await does('cord').getByText('Stop requested').waitFor();
    await turnTo((s, at) => Object.assign(s, { road: { ...s.road, signs: s.road.signs.map((x, i) => ({ ...x, at: at - 1 + i * 9_000 })) } }));
    await phase('doors');
    const { road } = await now();
    const doors = does('doors');
    const key = doors.getByRole('button', { name: `${party.stops.DOORS[road.door]} door`, exact: true });
    await until(() => key.isEnabled(), Boolean);
    await fits(doors, 'wrongstop doors');
    await turnTo((s, at) => Object.assign(s, { endsAt: at + 20_000 }));
    await key.click();
    check('the right door at the right stop is a stop made', (await until(async () => (await now()).made, (n) => n === 1)) === 1 && (await now()).strikes === 0);
    await Promise.all(phones.map((p) => p.getByText('Made it').waitFor()));
    const after = await peek(wheel);
    check('and the jobs move round', after.duties.join() !== views[phones.indexOf(wheel)].game.view.duties.join(), after.duties.join());
    await end();
    await phase('drive');
    await turnTo((s, at) => Object.assign(s, { strikes: 2, pulled: false, hit: 99, past: 0, road: { ...s.road, hazards: [], signs: s.road.signs.map((x, i) => ({ ...x, at: at - 100 + i })) } }));
    await over();
    check('the lobby says how far it got', (await text(host.locator('.rs-total'))) === '1');
  });

  // ---- Noise Complaint -----------------------------------------------------------------------------------
  await game('noise', async () => {
    await start('Noise Complaint');
    const views = await Promise.all(phones.map(see));
    const faker = phones[views.findIndex((r) => r.game.view.you.fake)];
    check('one phone has no beat, and is sent none', views.filter((r) => r.game.view.you.fake).length === 1 && views.every((r) => (r.game.view.you.beat === null) === r.game.view.you.fake && r.game.view.choices === null && r.game.view.faker === null));
    await fits(faker, 'noise faker');
    await turnTo((s, at) => Object.assign(s, { endsAt: at - 1, downbeat: at }));
    await phase('beat');
    await Promise.all(phones.map((p) => p.getByText('Everybody', { exact: true }).waitFor()));
    const bigs = (p) => p.locator('.nc-drum circle[r="15"]').count();
    const counts = await Promise.all(phones.map(bigs));
    check("the faker's drum looks as busy as everybody else's", new Set(counts).size === 1 && counts[0] > 2, counts.join());
    const drawn = await Promise.all(phones.map((p) => p.locator('.nc-drum circle[r="15"]').evaluateAll((all) => all.map((c) => `${Math.round(c.getAttribute('cx'))},${Math.round(c.getAttribute('cy'))}`).sort().join(' '))));
    check('it is not the only one that looks different', new Set(drawn.filter((_, i) => phones[i] !== faker)).size > 1, drawn.join(' | '));
    await end();
    await Promise.all(phones.map((p) => p.getByText('Who had no beat?').waitFor()));
    await fits(host, 'noise vote');
    for (const p of phones) await p.getByRole('button', { name: `@${(p === faker ? others(faker)[0] : faker).handle} was faking` }).click();
    await faker.getByText('Caught. Which one was it?').waitFor();
    check('only the faker is shown the four beats', (await peeks(others(faker))).every((v) => v.choices === null));
    await fits(faker, 'noise steal');
    await faker.getByRole('button', { name: `Play beat ${(await now()).real + 1}` }).click();
    await faker.getByRole('button', { name: 'It was that one' }).click();
    await others(faker)[0].getByText(`@${faker.handle} knew the beat anyway`).waitFor();
    check('naming it steals the points', (await now()).scores[faker.id] === party.beat.STEAL_POINTS);
    await turnTo((s, at) => Object.assign(s, { fakers: s.fakers.slice(0, 1), endsAt: at - 1 }));
    await over();
    await fits(host, 'noise end');
  });

  for (const p of [...phones].reverse()) {
    await p.getByRole('button', { name: 'Leave' }).click();
    await p.waitForURL(/\/party$/);
  }
  for (const [i, p] of [page, staff].entries()) if (was[i]) await p.setViewportSize(was[i]);
  for (const context of contexts) await context.close();
}
