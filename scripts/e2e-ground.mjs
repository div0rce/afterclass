// Afterclass — Common Ground in a real browser (docs/GROUND.md), walked by scripts/e2e-platform.mjs:
//
//   a visitor is asked to sign in; a player is walking within five seconds of Play, before anybody is found
//   two students on one campus meet, one on a phone by thumb and one on a laptop by keyboard alone
//   a whole day: gathered, a promise made, two options seen only after it, an ask, and the morning that tells
//   what the server sends is read on the way: no options before the promise, nothing of the other one's camp
//   the morning a new place opens and the wolves are due: two places to pick from, an evening beside the bear,
//   and the one thing to ask for
//   a night too many, what the other one could really do, and a new run, where the computer says it is one
//   the picture holds still for less motion, and every state fits a small phone and a desk
/* global document, window, DOMMatrix, getComputedStyle */
import { nextGameOnly } from './e2e-next-game.mjs';
import { howTosSeen } from './how-tos.mjs';
import { auditLayout } from './layout-audit.mjs';

const { ground } = await import(new URL('../packages/core/dist/index.js', import.meta.url).href);

const PHONE = { width: 375, height: 812 };
const LAPTOP = { width: 1280, height: 800 };
const LOOKED_AT = [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 844, height: 390 }, LAPTOP];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** `t` is what the platform suite already has: its browser, its checks and its way of signing in. */
export async function walkGround(t) {
  const { browser, WEB, run, sql, go, shots, check, text, until, signInQuietly, unfurls, errors } = t;
  const contexts = [];
  const said = [];
  const person = async (handle, viewport, { fresh = false, ...options } = {}) => {
    const context = await browser.newContext({ viewport, ...options });
    contexts.push(context);
    await howTosSeen(context, { except: fresh ? ['ground'] : [] });
    if (handle) await signInQuietly(context, handle);
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    page.on('pageerror', (err) => errors.push(`ground: ${err}`));
    page.on('response', async (res) => {
      if (!res.url().includes('/api/v1/ground') || !res.ok()) return;
      const body = await res.json().catch(() => null);
      if (body) said.push({ handle, body });
    });
    return page;
  };
  const key = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
  /** One state: nothing off the screen, cut off or overlapping, and one heading. */
  const look = async (page, name) => {
    const size = page.viewportSize();
    for (const viewport of LOOKED_AT) {
      await page.setViewportSize(viewport);
      // What is said at a fire follows it on the next frame that is drawn.
      await page.evaluate(() => new Promise((resolve) => { window.requestAnimationFrame(() => window.requestAnimationFrame(resolve)); }));
      const problems = await auditLayout(page);
      check(`common ground ${name} fits ${viewport.width}x${viewport.height}`, problems.length === 0, problems.slice(0, 3).join(' | '));
    }
    await page.setViewportSize(size);
    check(`common ground ${name} has one main heading`, (await page.locator('h1').count()) === 1);
    await shots(page, `ground-${name}`);
  };
  /** What is drawn on the canvas now, as a number: two of them differ when the picture moved. */
  const drawn = (page) => page.locator('.gr-canvas').evaluate((el) => new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      const copy = document.createElement('canvas');
      [copy.width, copy.height] = [el.width, el.height];
      copy.getContext('2d').drawImage(el, 0, 0);
      const { data } = copy.getContext('2d').getImageData(0, 0, copy.width, copy.height);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum = (sum * 31 + data[i] + data[i + 1] * 3 + data[i + 2] * 7) % 2147483647;
      resolve(sum);
    });
  }));

  try {
    const visitor = await person(null, PHONE);
    if ((await visitor.request.get(`${WEB}/api/v1/ground`)).status() === 404) {
      check('Common Ground is on for this run', !process.env.E2E_REQUIRE_DAILY, 'set AFTERCLASS_GAMES_FILE to a file holding {"ground":{"enabled":true}} on the API and the web app');
      return;
    }
    await go(visitor, `${WEB}/ground`);
    check('a visitor to Common Ground is asked to sign in', await visitor.locator('.gr-lobby').getByText('Sign in').isVisible());
    await look(visitor, 'door');
    await unfurls(visitor.context(), `${WEB}/ground`);

    // The first play: a practice day beside the computer, which nobody else hears about, and then the real thing.
    const eve = await person(`ge${run}`, PHONE, { fresh: true });
    await go(eve, `${WEB}/ground`);
    await eve.locator('.yay').waitFor({ state: 'detached' }); // what finishing first run unlocked
    const sentTo = [];
    eve.on('request', (req) => void (req.url().includes('/api/v1/ground') && sentTo.push(`${req.method()} ${req.url().split('/api/v1')[1]}`)));
    const taught = (id) => eve.locator(`.fp[data-step="${id}"]`).waitFor();
    await key(eve, 'Play').click();
    await taught('walk');
    const aimed = () => eve.locator('.gr-aim').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).f);
    await eve.locator('.gr-aim[data-on] i').waitFor();
    const wood = await aimed();
    check('the first play of Common Ground is a practice day with the computer', (await text(eve.locator('.fp-card small'))) === 'Practice');
    await look(eve, 'practice-walk');
    await eve.goBack();
    await eve.locator('.gr-lobby').waitFor();
    check("the browser's back leaves a practice day for the door, and not for another page", new URL(eve.url()).pathname === '/ground' && (await eve.locator('.fp').count()) === 0);
    await key(eve, 'How to play').click();
    await taught('walk');
    // To the nearest wood in the clearing it is always played in (ground-practice.ts), and back the same way.
    const from = ground.begin();
    const off = (pile) => [pile.x - from.x, pile.y - from.y];
    const [dx, dy] = ground.layOut({ seed: 12, par: 6, woodIn100: 60 }).piles.filter((pile) => pile.good === 'wood').map(off).sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0];
    const middle = { x: PHONE.width / 2, y: PHONE.height / 2 };
    await eve.mouse.move(middle.x, middle.y);
    await eve.mouse.down();
    const drag = (way) => eve.mouse.move(middle.x + (60 * way * dx) / Math.hypot(dx, dy), middle.y + (60 * way * dy) / Math.hypot(dx, dy), { steps: 2 });
    await drag(1);
    await taught('home');
    check('the arrow goes from the wood to the fire', (await until(aimed, (y) => Math.abs(y - wood) > 20)) !== wood);
    await drag(-1);
    await taught('answer');
    await eve.mouse.up();
    await look(eve, 'practice-answer');
    await key(eve, 'Okay').click();
    await taught('choose');
    await look(eve, 'practice-choose');
    await eve.locator('.gr-option').first().click();
    await taught('ask');
    await look(eve, 'practice-ask');
    await key(eve, /^Ask for/).click();
    await taught('morning');
    await taught('end');
    check('the practice day ends on a promise kept', (await eve.locator('.gr-news').getAttribute('data-kept')) === 'true');
    await look(eve, 'practice-morning');
    check('a practice day that is over can be left', (await eve.getByRole('link', { name: 'Back to the arcade' }).count()) === 1);
    check('nothing of a practice day is sent', sentTo.length === 0, sentTo.join(', '));
    await key(eve, 'Play').click();
    await eve.locator('.gr[data-step="looking"], .gr-place').first().waitFor();
    check('and its last key begins a real one', sentTo.includes('POST /ground/find'), sentTo.join(', '));
    await sql('DELETE FROM ground_lives WHERE user_id = (SELECT id FROM "User" WHERE email = $1)', [`ge${run}@rutgers.edu`]);
    await eve.reload();
    await key(eve, 'How to play').click();
    await taught('walk');
    await key(eve, 'Skip').click();
    await eve.locator('.gr-lobby').waitFor();
    check('the practice day plays again from the "?", and can be skipped', (await eve.locator('.fp').count()) === 0);
    await eve.context().close();

    // Walking before anybody is there, and within five seconds of Play. Nobody else plays on this campus now.
    await sql("UPDATE ground_lives SET status = 'idle', waiting_since = NULL WHERE status = 'looking'");
    const ana = await person(`ga${run}`, PHONE, { hasTouch: true });
    const ben = await person(`gb${run}`, LAPTOP, { reducedMotion: 'reduce' });
    await go(ana, `${WEB}/ground`);
    const pressed = Date.now();
    await key(ana, 'Play').click();
    await ana.locator('.gr-bag').waitFor();
    const before = await drawn(ana);
    /** A thumb down in the middle of the wood, dragged one way and held there for a while. */
    const thumb = async (page, dx, dy, ms) => {
      const box = await page.locator('.gr-canvas').boundingBox();
      const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x + dx, at.y + dy, { steps: 3 });
      await sleep(ms);
      await page.mouse.up();
    };
    await thumb(ana, 40, 0, 400);
    check('a player is walking within five seconds of Play', (await drawn(ana)) !== before && Date.now() - pressed < 5000, `${Date.now() - pressed} ms`);

    // A laptop, and nothing but its keyboard.
    await go(ben, `${WEB}/ground`);
    const press = async (page, name) => {
      const button = key(page, name);
      await button.waitFor();
      await until(() => button.isEnabled(), Boolean);
      for (let n = 0; n < 40 && !(await button.evaluate((el) => el === document.activeElement)); n += 1) await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
    };
    await press(ben, 'Play');
    for (const page of [ana, ben]) await page.locator('.gr-place').first().waitFor();
    check('the two meet, and each is told who it is', (await text(ana.locator('.gr-who b'))) === `@gb${run}` && (await text(ben.locator('.gr-who b'))) === `@ga${run}`);
    const held = await drawn(ben);
    await sleep(700);
    check('for less motion the camp holds still', (await drawn(ben)) === held);
    await look(ana, 'first-morning');

    // Out and back: to the nearest pile by what the page was sent, by thumb and by arrow keys.
    check('the first evening has one place to go', (await ana.locator('.gr-place').count()) === 1);
    await key(ana, /^The woods/).click();
    await press(ben, /^The woods/);
    await ana.locator('.gr-sun').waitFor();
    await thumb(ana, 0, -40, 1500);
    await look(ana, 'clearing');
    // The way back asks first, and "Keep playing" is a walk that went on.
    await key(ana, 'Stop').click();
    await ana.locator('dialog[data-quit-ask]').getByText("Tonight's walk starts over.").waitFor();
    await ana.locator('[data-quit-no]').click();
    check('an evening is not left by one touch', await ana.locator('.gr-sun').isVisible());
    await ben.keyboard.down('ArrowLeft');
    await sleep(900);
    await ben.keyboard.up('ArrowLeft');
    await ben.keyboard.down('ArrowRight');
    await sleep(900);
    await ben.keyboard.up('ArrowRight');
    await press(ben, 'Done');
    await key(ben, 'Okay').waitFor();
    check('coming back before dark ends the evening early', true);
    await key(ana, 'Okay').waitFor({ timeout: 25_000 });
    check('the dark ends it for whoever stays out', true);

    // The promise comes first.
    const need = await text(ana.locator('.gr-bubble[data-who=them]'));
    check('the other one says what they need', /^I need \d+ (wood|food)\.$/.test(need), need);
    check('nothing on the page says what can be done yet', (await ana.locator('.gr-option').count()) === 0);
    await look(ana, 'promise');
    await key(ana, 'Okay').click();
    await ana.locator('.gr-option').nth(1).waitFor();
    check('two options come after the promise', (await ana.locator('.gr-option').count()) === 2);
    await look(ana, 'options');
    await ana.locator('.gr-option').first().click();
    await key(ana, /^Ask for/).waitFor();
    await key(ana, 'Food').click();
    for (let n = 0; n < 12 && (await key(ana, 'One less').isEnabled()); n += 1) await key(ana, 'One less').click();
    await key(ana, 'One more').click();
    await look(ana, 'ask');
    await key(ana, 'Ask for 2 food').click();
    await ana.getByText('Waiting for').waitFor();
    await look(ana, 'waiting');
    await press(ben, 'Say nothing');
    await ben.locator('.gr-option').first().focus();
    await ben.keyboard.press('Enter');
    await press(ben, /^Ask for/);
    for (const page of [ana, ben]) await until(() => text(page.locator('.gr-day')), (d) => d === 'Day 2');
    check('the night passes for both', (await text(ana.locator('.gr-day'))) === 'Day 2' && (await text(ben.locator('.gr-day'))) === 'Day 2');
    check('silence is told as silence', (await text(ana.locator('.gr-say'))).startsWith(`@gb${run} didn't answer, `), await text(ana.locator('.gr-say')));
    check('a promise is told with what came of it', (await text(ben.locator('.gr-say'))).startsWith(`@ga${run} said okay`), await text(ben.locator('.gr-say')));
    await look(ana, 'morning');

    // What came over the wire, for the whole of it.
    const camps = said.filter((s) => s.body.camp);
    check('no answer from the server carried options before the promise', camps.length > 6 && camps.every(({ body: { camp } }) => (camp.answer === null ? camp.options === null : camp.options?.length === 2)), `${camps.length} read`);
    check('of the other one it sent a username, a character and nothing they own', camps.every(({ body: { camp } }) => Object.keys(camp.partner).sort().join() === 'card,computer') && !JSON.stringify(said).includes('@rutgers.edu') && camps.every(({ body }) => !/"(seats|email|options_b|theirWood|theirFood)"/.test(JSON.stringify(body))));

    /** The rest of a day, through the API: it has been walked once. Where it asks for nothing (the evening before the wolves) the last call is refused. */
    const day = async (page) => {
      const at = async () => (await (await page.request.get(`${WEB}/api/v1/ground`)).json()).camp;
      const send = (what, data) => page.request.post(`${WEB}/api/v1/ground/${what}`, { data });
      const { day: n } = await at();
      await send('gather', { day: n });
      await sleep(80);
      await send('haul', { day: n, trail: { turns: [], end: 1 } });
      await send('answer', { day: n, answer: 'okay' });
      const { options } = await at();
      // Not the one that could save them.
      await send('choose', { day: n, pick: options[0].do === 'rest' || options[0].do === 'lean' || options[0].do === 'share' ? 1 : 0 });
      await send('ask', { day: n, ask: { good: 'wood', n: 3 } });
    };

    // The third night together, on the fourth day of a run: the next morning opens the den, and the wolves are due.
    const mine = "ended_at IS NULL AND id = (SELECT camp_id FROM ground_lives JOIN \"User\" u ON u.id = user_id WHERE u.email = $1)";
    await sql(
      `UPDATE ground_camps SET state = jsonb_set(jsonb_set(state, '{day}', '3'), '{seats}', (SELECT jsonb_agg(seat || '{"wood":9,"food":9,"health":10,"day":4}') FROM jsonb_array_elements(state->'seats') AS seat)) WHERE ${mine}`,
      [`ga${run}@rutgers.edu`],
    );
    await day(ana);
    await day(ben);
    await ana.reload();
    await ana.locator('.gr-place').nth(1).waitFor();
    check('the fifth day opens the den, and says it is new', (await text(ana.locator('.gr-place', { hasText: 'New' }).locator('b'))) === "The bear's den");
    check('every place is a picture that loaded', await ana.locator('.gr-view img').evaluateAll((all) => all.length === 2 && all.every((img) => img.complete && img.naturalWidth > 0)));
    check('wolves tonight, said once', (await text(ana.locator('.gr-night b'))) === 'Wolves tonight');
    await look(ana, 'places');
    await ana.locator('.gr-place[data-place=den]').click();
    await ana.locator('.gr-sun').waitFor();
    await thumb(ana, 0, -40, 900);
    await look(ana, 'den');
    await ana.locator('.gr-bubble[data-who=them]').waitFor({ timeout: 25_000 });
    check('on that night there is one thing to ask for', (await text(ana.locator('.gr-bubble[data-who=them]'))) === 'Keep watch with me.');
    await look(ana, 'wolves');

    // A night too many: nothing left, and nobody in good enough health to go without.
    await sql(
      `UPDATE ground_camps SET state = jsonb_set(state, '{seats}', (SELECT jsonb_agg(seat || '{"wood":0,"food":0,"health":1,"day":9}') FROM jsonb_array_elements(state->'seats') AS seat))
       WHERE ${mine}`,
      [`ga${run}@rutgers.edu`],
    );
    await day(ana);
    await day(ben);
    await ana.reload();
    await ana.locator('.gr-verdict').waitFor();
    check('the end counts the days that were lived', /^\d+ days$/.test(await text(ana.locator('.gr-verdict'))), await text(ana.locator('.gr-verdict')));
    // The tail of the y, as it is drawn: the box of the line is shorter than the letters in it.
    const clear = await ana.locator('.gr-verdict').evaluate((el) => {
      const look = globalThis.getComputedStyle(el);
      const pen = globalThis.document.createElement('canvas').getContext('2d');
      pen.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`;
      const ink = pen.measureText(el.textContent);
      const box = el.getBoundingClientRect();
      const line = Number.parseFloat(look.lineHeight);
      const baseline = box.top + (line - ink.fontBoundingBoxAscent - ink.fontBoundingBoxDescent) / 2 + ink.fontBoundingBoxAscent;
      return Math.round(el.nextElementSibling.getBoundingClientRect().top - baseline - ink.actualBoundingBoxDescent);
    });
    check('the big number stands clear of the sentence under it', clear >= 6, `${clear}px`);
    check('and shows what the other one could do, both options of every day', (await ana.locator('.gr-story li').count()) === 3 && (await ana.locator('.gr-story em').count()) === 6 && (await ana.locator('.gr-story em[data-picked]').count()) === 3);
    const links = await nextGameOnly(ana.locator('.gr-end'), 'ground');
    check('another game is offered under it, and nothing to buy', links === '', links);
    await look(ana, 'over');

    // Again, with nobody else about: the computer, called the computer.
    await key(ana, /^(Start again|Find somebody new)$/).click();
    await ana.locator('.gr-place').first().waitFor({ timeout: 20_000 });
    check('after eight seconds the computer plays, and says so', (await text(ana.locator('.gr-who b'))) === 'Computer' && (await ana.locator('.gr-who button').count()) === 0);
    await look(ana, 'computer');
    check('the way out leads to the arcade', (await ana.locator('.gr-back').getAttribute('href')) === '/arcade');

    // Inside the iPhone app: its tab bar would lie over the plate, so the page asks for the whole screen.
    const app = await ana.context().newPage();
    await app.addInitScript(() => {
      window.asked = [];
      window.webkit = { messageHandlers: { afterclass: { postMessage: (message) => { window.asked.push(message); return Promise.resolve(true); } } } };
    });
    const screen = () => app.evaluate(() => window.asked.filter((m) => m.do === 'bleed').map((m) => m.on).join(' '));
    await go(app, `${WEB}/ground`);
    await app.locator('.gr-dock').waitFor();
    check('in the iPhone app a camp has the whole screen', (await until(screen, (s) => s === 'true')) === 'true', await screen());
    await app.locator('.gr-back').click();
    await app.waitForURL('**/arcade');
    check('and gives it back on the way out', (await until(screen, (s) => s === 'true false')) === 'true false', await screen());
  } finally {
    for (const context of contexts) await context.close();
  }
}
