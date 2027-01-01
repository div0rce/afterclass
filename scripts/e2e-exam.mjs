// Afterclass — Eyes Down in a real browser (docs/EYES_DOWN.md), walked by scripts/e2e-platform.mjs and, for
// its pictures, by the look check (scripts/look/flows.mjs).
//
// A run is four exams of up to 75 seconds, and who looks up when comes from the run's seed. So the walk sits
// the same run beside the page: it knows the seed, plays the game's own rules here in step with the page's
// clock (which it moves by hand), and does on the page, by key or by thumb, what the rules' own player would
// do. Whatever the page then says must be what the rules say.
import { auditLayout } from './layout-audit.mjs';

const { exam, runs } = await import(new URL('../packages/core/dist/index.js', import.meta.url).href);
export { exam };
const { DO, ITEMS } = exam;
/** One frame of the page. A tenth of a second, so an exam takes seconds to sit and not a minute. */
const FRAME_MS = 100;
const NAMES = ['Quiz', 'Midterm', 'Midterm 2', 'Final'];

/** Stop the page's own clock, so that nothing happens in it but what `sit` lets happen. Once a page, before its address is opened. */
export const holdClock = (page) => page.clock.install();

/**
 * Leave the hall undrawn on the way to the moment that matters, and draw it again from the next frame. The game
 * runs all the same; a machine without a graphics card takes minutes to paint four exams nobody looks at.
 */
export const drawHall = (page, on) => page.evaluate((draw) => {
  const gl = globalThis.WebGL2RenderingContext.prototype;
  globalThis.realDraws ??= Object.fromEntries(['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'].map((name) => [name, gl[name]]));
  for (const [name, real] of Object.entries(globalThis.realDraws)) gl[name] = draw ? real : () => {};
}, on);

/** Press Play (or Again) and know the run's seed: the page's own dice for a visitor, the server's for a student. */
export async function deal(page, key, { counted = false, roll = 0.25 } = {}) {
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
    return sitting(page, seed);
  }
  await page.evaluate((n) => { Object.assign(globalThis, { realRandom: Math.random }); Math.random = () => n; }, roll);
  await key.click();
  await page.locator('.ex-paper').waitFor();
  await page.evaluate(() => { Math.random = globalThis.realRandom; });
  return sitting(page, 1 + Math.floor(roll * (runs.SEED_MAX - 1)));
}

/** A run kept in step with the one on the page. */
function sitting(page, seed) {
  const s = exam.start(seed);
  let owed = 0;
  let first = true;
  let aimedAt = -1;
  let grip = null;
  const arrows = new Set();
  const sheet = {};

  /** One frame of the page, and the same one here: the clock, and then the phone where the thumb or the arrows have it. */
  async function frame() {
    await page.clock.fastForward(FRAME_MS);
    owed += first ? 0 : FRAME_MS;
    first = false;
    while (owed >= runs.TICK_MS && !exam.RULES.over(s)) {
      owed -= runs.TICK_MS;
      const was = s.fx.at(-1);
      exam.step(s);
      if (grip && s.fx.slice(s.fx.lastIndexOf(was) + 1).some((e) => e.t === 'photo')) grip.fresh = true;
    }
    if (exam.RULES.over(s)) return;
    const since = Math.min(4, s.at - aimedAt);
    aimedAt = s.at;
    if (s.held.phone && since > 0) {
      let { x, y } = s.aim;
      if (grip) {
        x = grip.ax + ((grip.x - grip.px) / sheet.width) * exam.PAGE;
        y = grip.ay + ((grip.y - grip.py) / sheet.height) * exam.PAGE;
      }
      const on = (k) => (arrows.has(k) ? 2 * since : 0);
      const fit = (n) => Math.round(Math.max(0, Math.min(exam.PAGE, n)));
      exam.touch(s, [DO.aim, fit(x + on('ArrowRight') - on('ArrowLeft')), fit(y + on('ArrowDown') - on('ArrowUp'))]);
    }
    // After the phone has moved, as on the page: the next box starts from the bottom under the same thumb.
    if (grip?.fresh) grip = { x: grip.x, y: grip.y, px: grip.x, py: grip.y, ax: s.aim.x, ay: s.aim.y };
  }

  const letter = (item) => (exam.levelOf(s).items.indexOf(item) === 0 ? 'a' : 's');
  const point = async (x, y) => {
    await page.mouse.move(x, y);
    if (grip) Object.assign(grip, { x, y });
  };
  /** What the rules' player does now, done on the page. `thumb`: the phone is dragged, not steered with the arrows. */
  async function act(did, thumb) {
    const [what, a] = did;
    if (what === DO.aim) return;
    if (!exam.touch(s, did)) return;
    if (what === DO.use && thumb) {
      const key = await page.locator('.ex-key').nth(exam.levelOf(s).items.indexOf(ITEMS[a])).boundingBox();
      Object.assign(sheet, await page.locator('.ex-paper').evaluate((el) => ({ width: el.clientWidth, height: el.clientHeight })));
      const at = { x: Math.round(key.x + key.width / 2), y: Math.round(key.y + key.height / 2) };
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      if (ITEMS[a] === 'phone') grip = { ...at, px: at.x, py: at.y, ax: s.aim.x, ay: s.aim.y };
    } else if (what === DO.use) await page.keyboard.down(letter(ITEMS[a]));
    else if (what === DO.hide && thumb) {
      await page.mouse.up();
      grip = null;
    } else if (what === DO.hide) await page.keyboard.up(letter(ITEMS[a]));
    else if (what === DO.answer) await page.keyboard.press(String(a + 1));
    else if (what === DO.ask) await page.keyboard.press('qwe'[a]);
    else if (what === DO.next) await page.keyboard.press('Enter');
  }
  async function steer(thumb) {
    const going = s.phase === 'write' && s.held.phone;
    if (thumb) {
      if (going && grip) await point(Math.round(grip.px + ((s.spot.x - grip.ax) / exam.PAGE) * sheet.width), Math.round(grip.py + ((s.spot.y - grip.ay) / exam.PAGE) * sheet.height));
      return;
    }
    const want = {
      ArrowRight: going && s.spot.x - s.aim.x > 4, ArrowLeft: going && s.aim.x - s.spot.x > 4,
      ArrowDown: going && s.spot.y - s.aim.y > 4, ArrowUp: going && s.aim.y - s.spot.y > 4,
    };
    for (const [key, on] of Object.entries(want)) {
      if (on === arrows.has(key)) continue;
      if (on) arrows.add(key);
      else arrows.delete(key);
      await page.keyboard[on ? 'down' : 'up'](key);
    }
  }

  return {
    state: s,
    /**
     * Play on until `until(state)` or the end, and answer whether it got there. `bold` never lets go of what it
     * holds. `rush(state)`: how many questions of this paper to cheat on; it guesses the rest, which takes seconds.
     */
    async play(until, { thumb = false, bold = false, rush = () => exam.QUESTIONS } = {}) {
      for (let n = 0; n < 4000; n += 1) {
        if (until?.(s)) return true;
        if (exam.RULES.over(s)) return !until;
        const guess = s.phase === 'write' && s.marks.length >= rush(s);
        const did = guess ? (exam.anyOut(s) ? [DO.hide, ITEMS.findIndex((i) => s.held[i])] : s.pen === 0 && exam.current(s) ? [DO.answer, 0] : null) : bold ? (s.phase === 'write' && !exam.anyOut(s) ? [DO.use, ITEMS.indexOf(exam.levelOf(s).items[0])] : s.phase === 'graded' ? exam.bot(s, 1) : null) : exam.bot(s, 1);
        if (did) await act(did, thumb);
        await steer(thumb);
        await frame();
      }
      return false;
    },
    frame,
    /** Put down whatever is held, here and on the page. */
    async letGo(thumb = false) {
      for (const [i, item] of ITEMS.entries()) if (s.held[item]) await act([DO.hide, i], thumb);
    },
  };
}

/** What the page shows, in the rules' words. */
const shown = (page) => page.evaluate(() => ({
  name: globalThis.document.querySelector('.ex-name')?.firstChild?.textContent,
  answered: globalThis.document.querySelectorAll('.ex-marks [data-mark]').length,
  clock: globalThis.document.querySelector('.ex-clock')?.textContent,
  seen: globalThis.document.querySelector('.ex-stage')?.hasAttribute('data-seen'),
}));
const clock = (ticks) => {
  const sec = Math.max(0, Math.ceil(ticks / runs.TPS));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};
const agrees = async (page, s) => {
  const now = await shown(page);
  const want = { name: NAMES[s.exam - 1], answered: s.marks.length, clock: clock(exam.EXAM - s.t), seen: s.phase === 'write' && exam.anyOut(s) && exam.watched(s) };
  return { ok: JSON.stringify(now) === JSON.stringify(want), why: `${JSON.stringify(now)} for ${JSON.stringify(want)}` };
};

/** `t` is what the platform suite already has: its browser, its checks and a signed-in player's cookies. */
export async function walkExam(t) {
  const { browser, WEB, TENANT, go, shots, check, text, sql, json, playerContext, sizes, errors } = t;
  const open = async (storageState) => {
    const context = await browser.newContext({ viewport: sizes.phone, ...(storageState ? { storageState } : {}) });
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

  await Promise.all([visitor(), student()]);

  // ---- Practice, by thumb, from Play to the marks, and then caught ----
  async function visitor() {
    const { context, page } = await open();
    const asked = [];
    page.on('request', (r) => r.url().includes('/api/v1/runs/') && asked.push(r.url()));
    await shots(page, 'exam-lobby');
    const run = await deal(page, page.getByRole('button', { name: 'Play', exact: true }));
    await run.frame();
    await shots(page, 'exam-ready');
    await run.play((s) => s.phase === 'write', { thumb: true });
    check('the first move comes within five seconds of Play', run.state.at <= 5 * runs.TPS && (await page.locator('.ex-key').isEnabled()), `${run.state.at} ticks`);
    check('how to play is said on the thing to hold, and nowhere else', (await text(page.locator('.ex-key small'))) === 'Hold to cheat' && (await page.locator('dialog[open]').count()) === 0);
    await run.play((s) => s.marks.length === 2, { thumb: true });
    await run.frame();
    let same = await agrees(page, run.state);
    check('holding the calculator fills answers in, as the rules say', same.ok, same.why);
    await fits(page, 'the quiz');
    await shots(page, 'exam-quiz');
    await run.play((s) => s.phase === 'graded', { thumb: true, rush: () => 4 });
    await run.frame();
    check('the quiz is marked with the grade the rules give', (await text(page.locator('.ex-letter'))) === run.state.grades[0].letter);
    await fits(page, 'a mark');
    await shots(page, 'exam-graded');
    await run.play((s) => s.exam === 2 && s.marks.length === 1, { thumb: true });
    await run.frame();
    check('a paper that was cheated on is followed by one with more choices', run.state.questions[0].choices.length > exam.CHOICES && (await page.locator('.ex-choice').count()) === run.state.questions[0].choices.length, `${run.state.questions[0].choices.length}`);
    await fits(page, 'the midterm');
    await run.play((s) => s.exam === 3 && s.marks.length === 1, { thumb: true, rush: () => 1 });
    await run.frame();
    same = await agrees(page, run.state);
    check('the second midterm has both things to hold, and the page is still in step', same.ok && (await page.locator('.ex-key').count()) === 2, same.why);
    await fits(page, 'the second midterm');
    await shots(page, 'exam-second');
    await run.play((s) => s.exam === 4 && s.held.phone && exam.linedUp(s), { thumb: true, rush: () => 1 });
    await fits(page, 'the final');
    await shots(page, 'exam-final');
    await run.play((s) => s.exam === 4 && s.marks.includes('cheat'), { thumb: true });
    await run.frame();
    same = await agrees(page, run.state);
    check('the phone dragged onto its mark and held still answers two questions', same.ok && run.state.marks.filter((m) => m === 'cheat').length >= 2, same.why);
    const done = await run.play(null, { thumb: true, rush: () => 4 });
    await page.locator('.ex-gpa').waitFor();
    check('a run ends on the GPA the rules give', done && (await text(page.locator('.ex-gpa b'))) === exam.gpaText(exam.RULES.score(run.state)), `${await text(page.locator('.ex-gpa b'))} for ${run.state.grades.map((g) => g.letter)}`);
    check('practice asks the server for nothing', asked.length === 0 && (await text(page.locator('.ex-over'))).includes('Practice'), asked.join(' '));
    await fits(page, 'the result');
    await shots(page, 'exam-result');

    const again = await deal(page, page.getByRole('button', { name: 'Again' }), { roll: 0.5 });
    check('Again sits the next one in one press', (await page.locator('.ex-over').count()) === 0);
    await again.play((s) => s.exam === 1 && s.phase === 'write' && exam.anyOut(s) && exam.watched(s), { bold: true });
    await again.frame();
    same = await agrees(page, again.state);
    check('somebody looking while it is out is said on the key', same.ok && (await page.locator('.ex-key em').isVisible()), same.why);
    await shots(page, 'exam-seen');
    await again.play((s) => s.phase === 'caught', { bold: true });
    await again.frame();
    const who = { prof: 'The professor', ta: 'A TA', snitch: 'The student beside you' }[again.state.by];
    check('being caught says who saw what', (await text(page.locator('.ex-card .ex-plate'))).startsWith(`${who} saw your `), await text(page.locator('.ex-card')));
    await shots(page, 'exam-caught');
    await again.play(null, { bold: true });
    await page.locator('.ex-gpa').waitFor();
    check('a loss says what got you, and leads to no shop', (await text(page.locator('.ex-over'))).includes(who) && (await page.locator('.ex-over a').evaluateAll((els) => els.every((a) => a.pathname === '/signin'))));
    await fits(page, 'a lost run');
    await shots(page, 'exam-lost');
    await context.close();
  }

  // ---- The keyboard, and the server's own word on the score ----
  async function student() {
    const { context, page } = await open(await playerContext.storageState());
    const run = await deal(page, page.getByRole('button', { name: 'Play', exact: true }), { counted: true });
    // The page's clock runs ahead of the server's, which would call this run too quick to be real. It was dealt long ago.
    await sql("UPDATE solo_runs SET began_at = began_at - interval '20 minutes' WHERE tenant_id = $1 AND game = 'exam' AND ended_at IS NULL", [TENANT]);
    await run.play(null, { rush: (s) => (s.exam === 1 ? 8 : 1) });
    await page.locator('.ex-gpa').waitFor();
    await page.getByRole('button', { name: 'Again' }).and(page.locator(':enabled')).waitFor({ timeout: 15000 });
    const score = exam.RULES.score(run.state);
    const home = await json(playerContext, '/api/v1/runs/exam');
    check('the server works out the same GPA from what the keyboard did', home.best === score && (await text(page.locator('.ex-gpa b'))) === exam.gpaText(score), `${home.best} for ${score}`);
    check('and says where it stands today', /\d+(st|nd|rd|th) of \d+ today/.test(await text(page.locator('.ex-over'))), await text(page.locator('.ex-over')));
    await page.getByRole('button', { name: 'Done' }).click();
    await page.locator('.ex-board').waitFor();
    check("the lobby has today's best, as GPAs", (await text(page.locator('.ex-board li[data-you] em'))) === exam.gpaText(score));
    await fits(page, 'the lobby');
    await shots(page, 'exam-board');
    await context.close();
  }
}
