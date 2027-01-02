// Afterclass — Eyes Down in a real browser (docs/EYES_DOWN.md), walked by scripts/e2e-platform.mjs and, for
// its pictures, by the look check (scripts/look/flows.mjs).
//
// A run is three exams in under two minutes, and who looks up when comes from the run's seed. So the walk sits
// the same run beside the page: it knows the seed, plays the game's own rules here in step with the page's
// clock (which it moves by hand), and does on the page, by key or by thumb, what the rules' own player would
// do. Whatever the page then says must be what the rules say.
import { nextGameOnly } from './e2e-next-game.mjs';
import { cornerKey, HOW_TOS, howTosSeen } from './how-tos.mjs';
import { auditLayout } from './layout-audit.mjs';
import { dealtEarlier } from './e2e-dealt-earlier.mjs';

const { exam, runs } = await import(new URL('../packages/core/dist/index.js', import.meta.url).href);
export { exam };
const { DO } = exam;
/** One frame of the page. A tenth of a second, so an exam takes seconds to sit and not a minute. */
const FRAME_MS = 100;
const NAMES = ['Quiz', 'Midterm', 'Final'];

/** Stop the page's own clock, so that nothing happens in it but what `sit` lets happen. Once a page, before its address is opened. */
export const holdClock = (page) => page.clock.install();

/**
 * Leave the hall undrawn on the way to the moment that matters, and draw it again from the next frame. The game
 * runs all the same; a machine without a graphics card takes minutes to paint three exams nobody looks at.
 */
export const drawHall = (page, on) => page.evaluate((draw) => {
  const gl = globalThis.WebGL2RenderingContext.prototype;
  globalThis.realDraws ??= Object.fromEntries(['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'].map((name) => [name, gl[name]]));
  for (const [name, real] of Object.entries(globalThis.realDraws)) gl[name] = draw ? real : () => {};
}, on);

/** Press Play (or Again) and know the run's seed: the page's own dice for a visitor, the server's for a student. */
export async function deal(page, key, { counted = false, roll = 0.25, kit } = {}) {
  const at = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(at + 30000); // well ahead: on a busy machine the page's clock runs on before this arrives
  // And the page's stopwatch reads the same at the start of every run, so the class sways the same way in every picture.
  await page.evaluate(() => {
    const [now, from] = [performance.now.bind(performance), performance.now()];
    performance.now = () => 60000 + now() - from;
  });
  if (counted) {
    const answer = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/v1/runs/exam'));
    await key.click();
    const { seed } = await (await answer).json();
    await page.locator('.ex-paper').waitFor();
    return sitting(page, seed, kit);
  }
  await page.evaluate((n) => { Object.assign(globalThis, { realRandom: Math.random }); Math.random = () => n; }, roll);
  await key.click();
  await page.locator('.ex-paper').waitFor();
  await page.evaluate(() => { Math.random = globalThis.realRandom; });
  return sitting(page, 1 + Math.floor(roll * (runs.SEED_MAX - 1)), kit);
}

/** The steps of the first play (apps/web/src/platform/exam-lesson.ts), in order. */
export const TAUGHT = ['peek', 'go', 'again', 'seen', 'know'];
export const LESSON_MARK = `ac.how.exam.${HOW_TOS.find((how) => how.id === 'exam').version}`;
const answerTo = (ask) => exam.FACTS.find(([asked]) => asked === ask)[1];
/**
 * Do as the first play says until it says `until`, or to its end. Its clock stops when a move is due, so the page
 * is run on for longer than any wait and the move comes then. Answers whether each step came in its turn.
 */
export async function beTaught(page, until = 'end') {
  const says = (step) => page.locator(`.fp[data-step="${step}"]`).waitFor({ timeout: 10000 }).then(() => true, () => false);
  const runOn = async (frames) => {
    for (let i = 0; i < frames; i += 1) await page.clock.fastForward(FRAME_MS);
  };
  const box = await page.locator('[data-cheat="peek1"]').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (const step of [...TAUGHT, 'end']) {
    if (!(await says(step))) return false;
    if (step === until) return true;
    if (step === 'peek' || step === 'again') await page.mouse.down();
    else if (step === 'know') await page.getByRole('button', { name: answerTo(await page.locator('.ex-ask').textContent()), exact: true }).click();
    else {
      await runOn(150);
      await page.mouse.up();
    }
    await runOn(2);
  }
  return false;
}

/** A run kept in step with the one on the page. `page` is asked for its clock, its keyboard and its mouse, and for a box only by thumb. */
export function sitting(page, seed, kit) {
  const s = exam.start(seed, kit);
  let owed = 0;
  let first = true;
  let steered = -1;
  let grip = null;
  let target = { x: 400, y: 540 };
  let held = '';
  const arrows = new Set();
  const fit = (n, most) => Math.max(0, Math.min(most, n));
  const on = (k, since) => (arrows.has(k) ? since : 0);

  /** One frame of the page, and the same one here: the clock, and then whatever the thumb or the arrows steer. */
  async function frame() {
    await page.clock.fastForward(FRAME_MS);
    owed += first ? 0 : FRAME_MS;
    first = false;
    while (owed >= runs.TICK_MS && !exam.RULES.over(s)) {
      owed -= runs.TICK_MS;
      exam.step(s);
    }
    if (exam.RULES.over(s)) return;
    const since = Math.min(4, s.at - steered);
    steered = s.at;
    if (since <= 0) return;
    const across = on('ArrowRight', since) - on('ArrowLeft', since);
    if (s.phase === 'face') exam.touch(s, [DO.lean, Math.round(fit(grip ? 50 + ((grip.x - grip.px) / (grip.wide * 0.4)) * 50 : 50 + Math.sign(across) * 38, 100))]);
    else if (s.act === 'film') exam.touch(s, [DO.aim, Math.round(fit(grip ? 50 + ((grip.x - grip.px) / (grip.wide * 0.7)) * 100 : s.aim + across * 3, 100))]);
    else if (s.act === 'note') target = { x: fit(target.x + across * 9, exam.WIDE), y: fit(target.y + (on('ArrowDown', since) - on('ArrowUp', since)) * 9, exam.DEEP) };
  }

  const press = async (want) => {
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      if (want.includes(key) === arrows.has(key)) continue;
      if (arrows.delete(key)) await page.keyboard.up(key);
      else {
        arrows.add(key);
        await page.keyboard.down(key);
      }
    }
  };
  const land = async (where) => {
    const box = await page.locator(where).boundingBox();
    const at = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    grip = { ...at, px: at.x, py: at.y, wide: await page.locator('.ex-stage').evaluate((el) => el.clientWidth) };
  };
  const slide = async (dx) => {
    grip.x = Math.round(grip.px + dx);
    await page.mouse.move(grip.x, grip.y);
  };
  /** Eyes up, here and on the page. */
  async function letGo() {
    if (held) await page.keyboard.up(held);
    else if (grip) await page.mouse.up();
    held = '';
    grip = null;
    await press([]);
    if (s.act === 'note' && target.y < 530) exam.touch(s, [DO.toss, Math.round(target.x), Math.round(target.y)]);
    else exam.touch(s, [DO.up]);
  }
  /** What the rules' player does now, done on the page. `thumb`: cheats are held by finger and not by key. A note is always thrown by key. */
  async function act(did, thumb) {
    const [what, a] = did;
    if (what === DO.aim || what === DO.lean || what === DO.toss) return;
    if (what === DO.up) return letGo();
    if (!exam.touch(s, did)) return;
    if (what === DO.peek || what === DO.film || what === DO.note) {
      target = { x: 400, y: 540 };
      const key = what === DO.peek ? 'ad'[a] : what === DO.film ? 's' : 'w';
      if (thumb && what !== DO.note) await land(`[data-cheat="${what === DO.peek ? `peek${a}` : 'film'}"]`);
      else await page.keyboard.down((held = key));
    } else if (what === DO.answer) await page.keyboard.press(String(a + 1));
    else if (what === DO.take) await page.keyboard.press('e');
    else if (what === DO.cough) await page.keyboard.press('q');
    else if (what === DO.cover) await page.keyboard.press('zxc'[a]);
    else if (what === DO.next) await page.keyboard.press('Enter');
  }
  /**
   * The bell, or somebody coming over, ends a dive with the hand still down. The hand comes up before it does
   * anything else: a key pressed while it is still down reaches the page as a repeat, which is not a press, and
   * the page would sit there with its eyes up while the run here dives again.
   */
  async function comeUp() {
    if (s.act !== 'none' || !(held || (grip && !grip.face))) return;
    if (held) await page.keyboard.up(held);
    else await page.mouse.up();
    held = '';
    grip = null;
  }
  /** Keep the phone on the line, the note on a friend, or the face straight. */
  async function steer(thumb) {
    if (s.phase === 'face') {
      if (!thumb) return press(s.slip > 6 ? ['ArrowLeft'] : s.slip < -6 ? ['ArrowRight'] : []);
      if (!grip?.face) {
        await page.locator('.ex-face').waitFor();
        await land('.ex-face');
        grip.face = true;
      }
      return slide((fit(50 - s.slip * 1.4, 100) - 50) * 0.008 * grip.wide);
    }
    if (grip?.face) {
      await page.mouse.up();
      grip = null;
    }
    if (s.act === 'film') return grip ? slide(((s.line - 50) / 100) * 0.7 * grip.wide) : press(s.line - s.aim > 5 ? ['ArrowRight'] : s.aim - s.line > 5 ? ['ArrowLeft'] : []);
    if (s.act !== 'note') return press([]);
    const seat = exam.SEATS[2];
    if (Math.abs(target.x + s.shake.x - seat.x) < 32 && Math.abs(target.y + s.shake.y - seat.y) < 32) return letGo();
    return press([...(seat.x - target.x > 14 ? ['ArrowRight'] : target.x - seat.x > 14 ? ['ArrowLeft'] : []), ...(target.y - seat.y > 14 ? ['ArrowUp'] : seat.y - target.y > 14 ? ['ArrowDown'] : [])]);
  }

  return {
    state: s,
    /** Play on until `until(state)` or the end, and answer whether it got there. `bold` films and never lets go. `habits`: how the rules' player plays. */
    async play(until, { thumb = false, bold = false, habits = {} } = {}) {
      for (let n = 0; n < 2500; n += 1) {
        if (until?.(s)) return true;
        if (exam.RULES.over(s)) return !until;
        await comeUp();
        const did = bold ? (s.phase === 'write' ? (s.act === 'none' ? [exam.ready(s, 'film') ? DO.film : DO.peek, ...(exam.ready(s, 'film') ? [] : [0])] : null) : s.phase === 'graded' ? exam.bot(s) : null) : exam.bot(s, { every: 1, slow: 2, ...habits });
        if (did && !(bold && s.phase === 'face')) await act(did, thumb);
        if (!(bold && s.phase === 'face')) await steer(thumb);
        await frame();
      }
      return false;
    },
    frame,
    letGo,
  };
}

/** Whether the page shows what the rules say: the exam, the grade so far, the clock, the question and what the thumb is doing. */
const agrees = async (page, s) => {
  const now = await page.evaluate(() => {
    const at = (where) => globalThis.document.querySelector(where);
    return { name: at('.ex-name')?.textContent.trim(), clock: at('.ex-clock')?.textContent, act: at('.ex-stage')?.dataset.act, ask: at('.ex-ask')?.textContent };
  });
  const want = { name: `${NAMES[s.exam - 1]} ${exam.gradeOf(s.points, exam.targetOf(s)).letter}`, clock: String(Math.max(0, Math.ceil((exam.paperOf(s).ticks - s.t) / runs.TPS))), act: s.act, ask: s.question.ask };
  return { ok: JSON.stringify(now) === JSON.stringify(want), why: `${JSON.stringify(now)} for ${JSON.stringify(want)}` };
};

/** `t` is what the platform suite already has: its browser, its checks and a signed-in player's cookies. */
export async function walkExam(t) {
  const { browser, WEB, TENANT, go, shots, check, text, sql, json, playerContext, sizes, errors } = t;
  const open = async (storageState, { taught = true } = {}) => {
    const context = await browser.newContext({ viewport: sizes.phone, ...(storageState ? { storageState } : {}) });
    if (taught) await howTosSeen(context);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`eyes down: ${e.message}`));
    await holdClock(page);
    await go(page, `${WEB}/exam`);
    return { context, page };
  };
  const fits = async (page, name) => {
    const size = page.viewportSize();
    for (const viewport of [{ width: 320, height: 568 }, { width: 375, height: 667 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(viewport);
      // The site's own top bar is held to its sizes by scripts/e2e-layout.mjs.
      const problems = (await auditLayout(page)).filter((p) => !p.includes('ac-bar-'));
      check(`Eyes Down, ${name}, fits ${viewport.width}x${viewport.height}`, problems.length === 0, problems.slice(0, 3).join(' | '));
    }
    await page.setViewportSize(size);
  };
  const play = (page) => page.getByRole('button', { name: /^Play/ });
  const today = (page) => page.getByRole('button', { name: /^Today/ });
  const gpa = (page) => text(page.locator('.ex-gpa b'));

  await Promise.all([newcomer(), visitor(), student()]);

  // ---- The first play: the game teaches itself, once, and leads into a real run ----
  async function newcomer() {
    const { context, page } = await open(undefined, { taught: false });
    const asked = [];
    page.on('request', (r) => r.url().includes('/api/v1/runs/') && asked.push(r.url()));
    const line = () => text(page.locator('.fp'));
    const marked = () => page.evaluate((key) => globalThis.localStorage.getItem(key), LESSON_MARK);
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 30000);
    await play(page).click();
    const began = await beTaught(page, 'peek');
    for (let i = 0; i < 200; i += 1) await page.clock.fastForward(FRAME_MS);
    check('the first Play opens a practice round that waits for the first move', began && (await line()).includes('Practice') && (await line()).includes('Hold Peek') && (await page.locator('.ex-quit').count()) === 0, await line());
    await fits(page, 'the first thing it teaches');
    await shots(page, 'exam-taught');
    const through = await beTaught(page);
    check('doing what each line says is enough to finish it', through && (await marked()) === null, await line());
    await fits(page, 'the end of its first play');
    await page.locator('.fp').getByRole('button', { name: 'Play' }).click();
    await page.locator('.ex-quit').waitFor();
    check('its last key starts a real quiz, and the server heard nothing of the practice', (await page.locator('.fp').count()) === 0 && (await text(page.locator('.ex-name'))).startsWith('Quiz') && (await marked()) === '1' && asked.length === 0, asked.join(' '));
    await go(page, `${WEB}/exam`);
    await play(page).click();
    await page.locator('.ex-quit').waitFor();
    check('it teaches once', (await page.locator('.fp').count()) === 0);
    const clock = () => page.locator('.ex-clock').textContent();
    await page.clock.fastForward(FRAME_MS);
    const before = await clock();
    await page.locator('.ex-quit').click();
    for (let i = 0; i < 60; i += 1) await page.clock.fastForward(FRAME_MS);
    check('Quit asks first, and the exam stands still under the question', (await text(page.locator('dialog[data-quit-ask] p'))) === 'Practice. It counts nowhere.' && (await clock()) === before, `${before} ${await clock()}`);
    await page.locator('dialog[data-quit-ask] [data-quit-no]').click();
    const shut = await page.locator('dialog[data-quit-ask]').waitFor({ state: 'detached', timeout: 10000 }).then(() => true, () => false);
    for (let i = 0; i < 60; i += 1) await page.clock.fastForward(FRAME_MS);
    check('and Keep playing goes on with it', shut && (await clock()) !== before, `${shut} ${before} ${await clock()}`);
    await page.locator('.ex-quit').click();
    await page.locator('dialog[data-quit-ask] [data-quit-yes]').click();
    check('leaving on purpose is the lobby again', await play(page).waitFor().then(() => true, () => false));
    const key = await cornerKey(page, 'How to play');
    check('the "?" hangs clear in the corner of the hall', key.ok, JSON.stringify(key));
    await page.getByRole('button', { name: 'How to play' }).click();
    await page.locator('.fp').waitFor();
    await page.goBack().catch(() => null);
    check('Back during the practice round skips it, and stays on the page', (await play(page).waitFor().then(() => true, () => false)) && new URL(page.url()).pathname === '/exam', page.url());
    await page.getByRole('button', { name: 'How to play' }).click();
    await page.locator('.fp').getByRole('button', { name: 'Skip' }).click();
    check('the "?" plays it again, and Skip goes back to the lobby', await play(page).isVisible());
    await context.close();
  }

  // ---- Practice, by thumb, from Play to the GPA; caught in the next one; and a note thrown by thumb ----
  async function visitor() {
    const { context, page } = await open();
    const asked = [];
    page.on('request', (r) => r.url().includes('/api/v1/runs/') && asked.push(r.url()));
    await shots(page, 'exam-lobby');
    const run = await deal(page, play(page), { kit: {} });
    await run.frame();
    await shots(page, 'exam-ready');
    await run.play((s) => s.phase === 'write', { thumb: true });
    check('the first move comes within five seconds of Play', run.state.at <= 5 * runs.TPS && (await page.locator('[data-cheat="peek0"]').isEnabled()), `${run.state.at} ticks`);
    check('a first exam has one way to cheat, and no rules to read', (await page.locator('.ex-key:enabled').count()) === 2 && (await page.locator('dialog[open]').count()) === 0);
    await run.play((s) => s.act === 'peek' && s.arms[s.side].open, { thumb: true });
    let same = await agrees(page, run.state);
    check('a held key leans over, and one line says when to let go', same.ok && (await text(page.locator('.ex-tip'))) === 'Let go when the arm moves', same.why);
    await fits(page, 'copying');
    await shots(page, 'exam-peek');
    await run.play((s) => s.phase === 'graded', { thumb: true });
    await run.frame();
    check('the quiz is marked with the grade the rules give', (await text(page.locator('.ex-letter'))) === run.state.grades[0].letter);
    await fits(page, 'a mark');
    await shots(page, 'exam-graded');
    await run.play((s) => s.exam === 2 && s.act === 'film' && s.shots >= 2, { thumb: true });
    same = await agrees(page, run.state);
    check('a phone kept on the line by thumb films answers, as the rules say', same.ok && (await text(page.locator('.ex-rec b b'))) === String(run.state.pot), same.why);
    await fits(page, 'filming');
    await shots(page, 'exam-film');
    await run.play((s) => s.exam === 3 && s.mail > 0, { thumb: true });
    same = await agrees(page, run.state);
    check('a friend writes back, and the answer lies there to be picked up', same.ok && (await page.locator('.ex-mail').isVisible()), same.why);
    await fits(page, 'a note');
    await shots(page, 'exam-note');
    const done = await run.play(null, { thumb: true });
    await page.locator('.ex-gpa').waitFor();
    check('a run ends on the GPA the rules give', done && run.state.cheated > 0 && (await gpa(page)) === exam.gpaText(exam.RULES.score(run.state)), `${await gpa(page)} for ${run.state.grades.map((g) => g.letter)}`);
    check('practice asks the server for nothing', asked.length === 0 && (await text(page.locator('.ex-over'))).includes('Practice'), asked.join(' '));
    await fits(page, 'the result');
    await shots(page, 'exam-result');

    const again = await deal(page, page.getByRole('button', { name: 'Again' }), { roll: 0.5, kit: {} });
    check('Again sits the next one in one press', (await page.locator('.ex-over').count()) === 0);
    await again.play((s) => s.phase === 'face' && s.wait < exam.FACE - 15, { bold: true });
    check('full suspicion brings the professor over, and a face to keep straight', await page.locator('.ex-face').isVisible());
    await fits(page, 'the straight face');
    await shots(page, 'exam-face');
    await again.play((s) => s.phase === 'caught', { bold: true });
    await again.frame();
    const who = { prof: 'The professor', ta: 'A TA', snitch: 'The student beside you' }[again.state.by];
    check('being caught says who saw what', (await text(page.locator('.ex-card .ex-plate'))) === `${who} saw you copying.`, await text(page.locator('.ex-card')));
    await shots(page, 'exam-caught');
    await again.play(null, { bold: true });
    await page.locator('.ex-gpa').waitFor();
    check('a loss says what got you, and leads to no shop', (await text(page.locator('.ex-over'))).includes(who) && (await page.locator('.ex-over a').evaluateAll((els) => els.every((a) => a.pathname === '/signin'))));
    await fits(page, 'a lost run');
    await shots(page, 'exam-lost');

    // The day's exam has all three from the start. The thumb pulls a note to the friend straight ahead.
    await page.getByRole('button', { name: 'Done' }).click();
    const note = await deal(page, today(page));
    await note.play((s) => exam.ready(s, 'note'), { habits: { honest: true, knows: 0 } });
    await note.frame();
    const [left, ahead, right] = await page.locator('.ex-friend').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x + el.clientWidth / 2));
    const k = (right - left) / (exam.SEATS[2].x - exam.SEATS[0].x);
    const key = await page.locator('[data-cheat="note"]').boundingBox();
    const from = { x: key.x + key.width / 2, y: key.y + key.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, from.y - ((540 - exam.SEATS[1].y) * k) / 1.3, { steps: 4 });
    await note.frame();
    await page.mouse.up();
    for (let i = 0; i < 7; i += 1) await note.frame();
    check('a note pulled toward a friend by thumb and let go lands on their desk', (await page.locator('.ex-friend').nth(1).getAttribute('data-busy')) === '', `${[left, ahead, right]}`);

    // No key has to be held down: one press leans over and the next comes back. And the cough works best mid-cheat.
    const doing = async (name, press) => {
      await page.locator(`[data-cheat="${name}"]`).press(press);
      for (let i = 0; i < 2; i += 1) await note.frame();
      return page.locator('.ex-stage').getAttribute('data-act');
    };
    const acts = [await doing('peek0', 'Enter')];
    const cough = page.locator('.ex-cough');
    const reach = (await cough.count()) === 1 && (await cough.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(globalThis.document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }));
    await shots(page, 'exam-cough');
    await fits(page, 'a cough to use');
    if (reach) await cough.dispatchEvent('pointerdown');
    for (let i = 0; i < 2; i += 1) await note.frame();
    check('the cough is in reach during a cheat, and coughing does not end it', reach && (await cough.count()) === 0 && (await page.locator('.ex-stage').getAttribute('data-act')) === 'peek');
    acts.push(await doing('peek0', 'Enter'), await doing('film', 'Space'), await doing('film', 'Space'));
    check('a cheat starts and ends with a press, for somebody who cannot hold a key', acts.join() === 'peek,none,film,none', acts.join());
    await context.close();
  }

  // ---- The keyboard, the server's own word on the score, and credits ----
  async function student() {
    const { context, page } = await open(await playerContext.storageState());
    // The page's clock runs ahead of the server's, which would call a run too quick to be real. Each was dealt long ago.
    const older = () => dealtEarlier(sql, TENANT, 'exam');
    const over = async () => {
      await page.locator('.ex-gpa').waitFor();
      await page.getByRole('button', { name: 'Again' }).and(page.locator(':enabled')).waitFor({ timeout: 15000 });
    };
    const run = await deal(page, today(page), { counted: true });
    await older();
    await run.play(null);
    await over();
    const score = exam.RULES.score(run.state);
    const home = await json(playerContext, '/api/v1/runs/exam');
    check('the server works out the same GPA from what the keyboard did', score > 0 && home.best === score && (await gpa(page)) === exam.gpaText(score), `${home.best} for ${score}`);
    check("and says where it stands today, with today's exam paying no credits", /\d+(st|nd|rd|th) of \d+ today/.test(await text(page.locator('.ex-over'))) && home.gear.coins === 0, await text(page.locator('.ex-over')));
    const links = await nextGameOnly(page.locator('.ex-over'), 'exam');
    check('the result offers another game, and no key leads to a shop', links === '', links);
    await page.getByRole('button', { name: 'Done' }).click();
    await page.locator('.ex-board').waitFor();
    check("the lobby has today's best, as GPAs", (await text(page.locator('.ex-board li[data-you] em'))) === exam.gpaText(score));
    await fits(page, 'the lobby');
    await shots(page, 'exam-board');

    // A run in the year they are in: lost on purpose, and it still pays.
    const kit = await deal(page, play(page), { counted: true, kit: {} });
    await older();
    await kit.play(null, { bold: true });
    await over();
    const earned = exam.creditsOf(kit.state);
    const after = await json(playerContext, '/api/v1/runs/exam');
    check('a lost run in your own year pays credits and is ranked nowhere', after.gear.coins === earned && after.today === score && (await text(page.locator('.ex-earned'))).includes(`+${earned} credits`), `${JSON.stringify(after.gear)}: ${await text(page.locator('.ex-over'))}`);
    check('and says how far the next upgrade is', (await text(page.locator('.ex-earned'))).includes(`${30 - earned} more for Better camera`), await text(page.locator('.ex-earned')));
    await shots(page, 'exam-credits');
    await page.getByRole('button', { name: 'Done' }).click();

    await sql("UPDATE solo_progress SET earned = 75 WHERE game = 'exam' AND user_id = (SELECT user_id FROM solo_runs WHERE tenant_id = $1 AND game = 'exam' ORDER BY began_at DESC LIMIT 1)", [TENANT]);
    await go(page, `${WEB}/exam`);
    await page.getByRole('button', { name: 'Sophomore year: 60 credits' }).click();
    await page.getByRole('button', { name: 'Junior year: 150 credits' }).waitFor();
    check('credits buy the next year, and Play goes there', (await text(play(page))).includes('Sophomore year') && (await text(page.locator('.ex-bag h2'))).includes('15 credits') && (await json(playerContext, '/api/v1/runs/exam')).gear.kit.year === 1, await text(page.locator('.ex-lobby')));
    const second = await deal(page, play(page), { counted: true, kit: { year: 1 } });
    await second.play((s) => s.phase === 'write' && s.t > 30);
    const same = await agrees(page, second.state);
    check('a sophomore has all three ways to cheat from the first paper', same.ok && (await page.locator('.ex-key:enabled').count()) === 4, same.why);
    await context.close();
  }
}
