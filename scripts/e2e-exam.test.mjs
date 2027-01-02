// The player that sits Eyes Down beside the page (scripts/e2e-exam.mjs) may send a page only what a hand can
// do. It once pressed a key it was still holding: after a straight face that held by luck, the run here dove
// again while the page, which rightly takes a repeated key for no press, sat with its eyes up, and the page's
// run never ended. One seed in about 120 does that, so the browser suites stopped now and then for no fault
// of the game. Here the same player plays against a page made of the rules and of the page's own way with
// keys (apps/web/src/platform/exam.tsx, run-client.ts), with no browser. Needs @quad/core built.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exam, sitting } from './e2e-exam.mjs';

const { runs } = await import(new URL('../packages/core/dist/index.js', import.meta.url).href);
const { DO } = exam;
const CHEATS = { a: ['peek', 0], d: ['peek', 1], s: ['film', 0], w: ['note', 0] };
const fit = (n, most) => Math.max(0, Math.min(most, n));

/** What Playwright's page is to the walk, by keyboard: a clock moved by hand and keys that go down and come up. */
function pageOf(seed, kit) {
  const s = exam.start(seed, kit);
  /** Keys the browser holds down, and the ones among them the page is steering by. */
  const keys = new Set();
  const arrows = new Set();
  /** The key the page's dive came from. */
  let down = '';
  let target = { x: 400, y: 540 };
  let [now, last, owed, steered] = [0, null, 0, -1];
  /** Keys pressed while they were still down, and straight faces the page's run kept. */
  const seen = { repeats: [], kept: 0 };
  const playing = () => !exam.RULES.over(s);
  const act = (...nums) => playing() && exam.isTouch(nums) && exam.touch(s, nums);

  function onDown(key, repeat) {
    if (!playing()) return;
    const cheat = CHEATS[key.toLowerCase()];
    if (cheat) {
      if (repeat) return;
      target = { x: 400, y: 540 };
      if (cheat[0] === 'peek' ? act(DO.peek, cheat[1]) : act(cheat[0] === 'film' ? DO.film : DO.note)) down = key.toLowerCase();
    } else if (key.startsWith('Arrow')) arrows.add(key);
    else if ('1234'.includes(key)) act(DO.answer, Number(key) - 1);
    else if (key === 'e') act(DO.take);
    else if (key === 'q') act(DO.cough);
    else if ('zxc'.includes(key)) act(DO.cover, 'zxc'.indexOf(key));
    else if (key === 'Enter' && s.phase === 'graded') act(DO.next);
  }
  function onUp(key) {
    arrows.delete(key);
    if (!down || down !== key.toLowerCase()) return;
    down = '';
    if (s.act === 'none') return;
    if (s.act === 'note' && target.y < 530) act(DO.toss, Math.round(target.x), Math.round(target.y));
    else act(DO.up);
  }
  /** One frame: the run is brought up to the clock (run-client.ts), and then the arrows steer (exam.tsx). */
  function frame() {
    if (!playing()) return;
    const passed = last === null ? 0 : now - last;
    last = now;
    owed += passed;
    while (owed >= runs.TICK_MS && playing()) {
      owed -= runs.TICK_MS;
      const was = s.phase;
      exam.step(s);
      if (was === 'face' && s.phase === 'write') seen.kept += 1;
    }
    if (!playing()) return;
    const since = Math.min(4, s.at - steered);
    steered = s.at;
    if (since === 0) return;
    const on = (k) => (arrows.has(k) ? since : 0);
    const across = on('ArrowRight') - on('ArrowLeft');
    if (s.phase === 'face') act(DO.lean, Math.round(fit(50 + Math.sign(across) * 38, exam.PAGE)));
    else if (s.act === 'film') act(DO.aim, Math.round(fit(s.aim + across * 3, exam.PAGE)));
    else if (s.act === 'note') target = { x: fit(target.x + across * 9, exam.WIDE), y: fit(target.y + (on('ArrowDown') - on('ArrowUp')) * 9, exam.DEEP) };
  }

  const keyboard = {
    async down(key) {
      const repeat = keys.has(key);
      if (repeat) seen.repeats.push(`${key} at tick ${s.at}`);
      keys.add(key);
      onDown(key, repeat);
    },
    async up(key) {
      keys.delete(key);
      onUp(key);
    },
    async press(key) {
      await keyboard.down(key);
      await keyboard.up(key);
    },
  };
  return {
    state: s,
    seen,
    clock: {
      async fastForward(ms) {
        now += ms;
        frame();
      },
    },
    keyboard,
  };
}

/** One whole run by the walk's player, and how the page's own run stood when the walk's was over. */
async function sat(seed, kit, how) {
  const page = pageOf(seed, kit);
  const run = sitting(page, seed, kit);
  const ended = await run.play(null, how);
  return { ended, ...page.seen, here: run.state, there: page.state };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

test('the player that loses on purpose never presses a key it is still holding', async () => {
  let lucky = 0;
  for (let seed = 1; seed <= 400; seed += 1) {
    const { repeats, kept } = await sat(seed, {}, { bold: true });
    assert.deepEqual(repeats, [], `seed ${seed}: a key that is still down was pressed again`);
    lucky += kept > 0 ? 1 : 0;
  }
  // A face nobody is keeping straight holds by luck now and then, and the run goes on: those are the runs this is about.
  assert.ok(lucky >= 5, `${lucky} of 400 runs went on after a straight face: too few to prove anything`);
});

test('and the page ends that run when the walk does, to the same state, whatever the seed', async () => {
  for (const kit of [{}, undefined, { year: 1 }]) {
    for (let seed = 1; seed <= 400; seed += 1) {
      const { ended, here, there } = await sat(seed, kit, { bold: true });
      assert.ok(ended && exam.RULES.over(there), `seed ${seed}, ${JSON.stringify(kit)}: the page is in ${there.phase} of exam ${there.exam} at tick ${there.at} with the walk's run over at ${here.at}`);
      assert.ok(same(here, there), `seed ${seed}, ${JSON.stringify(kit)}: the two runs ended apart`);
    }
  }
});

test("the rules' own player by keyboard keeps the page in step too, through notes, films and faces", async () => {
  let [cheated, faces] = [0, 0];
  for (const kit of [{}, undefined, { year: 2, lens: 1 }]) {
    for (let seed = 1; seed <= 60; seed += 1) {
      const { ended, repeats, kept, here, there } = await sat(seed, kit, {});
      assert.ok(ended, `seed ${seed}: the run never ended`);
      assert.deepEqual(repeats, [], `seed ${seed}: a key that is still down was pressed again`);
      assert.ok(same(here, there), `seed ${seed}, ${JSON.stringify(kit)}: the page is in ${there.phase} of exam ${there.exam} at tick ${there.at}, the walk in ${here.phase} of exam ${here.exam} at ${here.at}`);
      cheated += here.cheated > 0 ? 1 : 0;
      faces += kept;
    }
  }
  // Or it proved nothing about a hand that dives and a face that is kept.
  assert.ok(cheated > 150 && faces > 0, `${cheated} runs cheated, and ${faces} straight faces were kept`);
});
