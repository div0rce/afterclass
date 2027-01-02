// @vitest-environment node
// Fat Sandwich in the iPhone app is this code, packed (docs/IOS.md §1n): the file the app carries is up to date, runs
// with no page and no Node round it, scores a run as the rules do, and asks the app only for strokes it knows.
// After changing the game: `node scripts/ios/sandwich.mjs`, then this test with `-u`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { beforeAll, describe, expect, it } from 'vitest';
import * as sw from '@quad/sandwich';
import { LESSON } from './sandwich-lesson';
import { SURFACE, TAPE, ink, lessonMark, type Ask, type Counter, type Frame, type Stroke } from './sandwich-native';
// @ts-expect-error a plain script, with no types of its own
import { PACKED, pack } from '../../../../scripts/ios/sandwich.mjs';

const file = (path: string): string => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));
const read = (path: string): string => readFileSync(file(path), 'utf8');
const NAMES = Object.keys(TAPE) as Stroke[];

/** The packed game on its own, as JavaScriptCore has it: nothing is there but the language. */
function open(ask: Ask = () => undefined, still = true): Counter {
  const { script } = JSON.parse(readFileSync(PACKED as string, 'utf8')) as { script: string };
  const alone = vm.createContext({ ask });
  vm.runInContext(script, alone);
  const counter = vm.runInContext('Sandwich.makeCounter(ask)', alone) as Counter;
  counter.size(390, 600, 3);
  const food = readFileSync(file('apps/web/public/sandwich/food.png'));
  counter.open(food.readUInt32BE(16), food.readUInt32BE(20), still);
  return counter;
}
const strokes = (c: Counter): { readonly name: Stroke; readonly nums: readonly number[] }[] => {
  const out = [];
  const tape = c.tape();
  for (let i = 0; i < c.length(); ) {
    const name = NAMES[tape[i] as number] as Stroke;
    expect(name, `stroke ${tape[i]} at ${i}`).toBeDefined();
    out.push({ name, nums: [...tape.slice(i + 1, i + 1 + TAPE[name])] });
    i += 1 + TAPE[name];
  }
  return out;
};
const hudOf = (said: string): Frame['hud'] => (said ? (JSON.parse(said) as Frame).hud : undefined);

/** What the app's own pictures come to, drawn here the plain way: nearest cell, no smoothing. */
function paint(): { draw(c: Counter): void; at(id: number, x: number, y: number): number[]; size(id: number): number[] } {
  const sheets = new Map<number, { w: number; h: number; px: Uint8ClampedArray }>();
  const draw = (c: Counter): void => {
    let on: { w: number; h: number; px: Uint8ClampedArray } | undefined;
    let m = { sx: 1, sy: 1, x: 0, y: 0, clip: [-1e9, -1e9, 2e9, 2e9] };
    const kept: (typeof m)[] = [];
    const over = (left: number, top: number, rgba: readonly number[]): void => {
      // The right-hand counter starts half a cell in: what is drawn there lands on whole cells all the same.
      const [x, y] = [Math.floor(left), Math.floor(top)];
      if (!on || x < 0 || y < 0 || x >= on.w || y >= on.h) return;
      const [cx, cy, cw, ch] = m.clip as [number, number, number, number];
      if (x < cx || y < cy || x >= cx + cw || y >= cy + ch) return;
      const i = (y * on.w + x) * 4;
      const a = (rgba[3] as number) / 255;
      for (let k = 0; k < 3; k += 1) on.px[i + k] = (rgba[k] as number) * a + (on.px[i + k] as number) * (1 - a);
      on.px[i + 3] = Math.max(on.px[i + 3] as number, rgba[3] as number);
    };
    for (const { name, nums } of strokes(c)) {
      const n = nums as number[];
      if (name === 'target') {
        const [id, w, h] = n as [number, number, number];
        const old = sheets.get(id);
        on = old && old.w === w && old.h === h ? old : { w, h, px: new Uint8ClampedArray(w * h * 4) };
        sheets.set(id, on);
      } else if (name === 'save') kept.push({ ...m });
      else if (name === 'restore') m = kept.pop() ?? m;
      else if (name === 'clip') m = { ...m, clip: n };
      else if (name === 'fill') {
        const [color, a, atop, x, y, w, h] = n as [number, number, number, number, number, number, number];
        if (!atop) for (let j = y; j < y + h; j += 1) for (let i = x; i < x + w; i += 1) over(i + m.x, j + m.y, [(color >> 16) & 255, (color >> 8) & 255, color & 255, a * 255]);
      } else if (name === 'pixels') {
        const [k, x, y, w, h] = n as [number, number, number, number, number];
        const data = c.pixels(k) as Uint8ClampedArray;
        for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) over(x + i, y + j, [...data.slice((j * w + i) * 4, (j * w + i) * 4 + 4)]);
      } else if (name === 'draw') {
        const from = sheets.get(n[0] as number);
        const [, sx, sy, sw_, sh, x, y, w, h] = n as [number, number, number, number, number, number, number, number, number];
        // The food itself is not drawn here: only what the scene paints by itself is compared, in places no food reaches.
        if (from) for (let j = 0; j < h; j += 1) for (let i = 0; i < w; i += 1) {
          const at = (Math.floor(sy + (j * sh) / h) * from.w + Math.floor(sx + (i * sw_) / w)) * 4;
          if (from.px[at + 3]) over(x + i, y + j, [...from.px.slice(at, at + 4)]);
        }
      }
    }
  };
  const sheet = (id: number) => sheets.get(id) as { w: number; h: number; px: Uint8ClampedArray };
  return { draw, at: (id, x, y) => [...sheet(id).px.slice((y * sheet(id).w + x) * 4, (y * sheet(id).w + x) * 4 + 3)], size: (id) => [sheet(id).w, sheet(id).h] };
}

describe('the packed game', () => {
  let made = '';
  beforeAll(async () => {
    made = (await pack()) as string;
  });
  it('is what the code as it stands makes: run `node scripts/ios/sandwich.mjs` after changing it', () => {
    expect(readFileSync(PACKED as string, 'utf8') === made).toBe(true);
  });
  it('carries the one game, the engine as it is patched, and nothing that asks a page for anything', () => {
    const { script } = JSON.parse(made) as { script: string };
    expect(script.length).toBeLessThan(300_000);
    for (const asks of ['fetch(', 'localStorage', 'XMLHttpRequest', 'useState']) expect(script.includes(asks), asks).toBe(false);
    expect(script.includes('Erin Catto'), 'whoever wrote the engine is still named').toBe(true);
  });
  it('has the same food as the site', () => {
    expect(readFileSync(file('apps/ios/Afterclass/SandwichFood.png')).equals(readFileSync(file('apps/web/public/sandwich/food.png')))).toBe(true);
  });
});

describe('the app', () => {
  const swift = read('apps/ios/Afterclass/Rules/SandwichScript.swift');
  it('carries out the same strokes, in the same order, with as many numbers each', () => {
    const [, cases] = /enum Stroke: Int, CaseIterable \{\s*case ([^\n]+)/.exec(swift) as unknown as [string, string];
    expect(cases.split(', ')).toEqual(NAMES);
    const counts = Object.fromEntries([...swift.matchAll(/case ((?:\.\w+(?:, )?)+): (\d)\n/g)].flatMap(([, names, n]) => (names as string).split(', ').map((name) => [name.slice(1), Number(n)])));
    expect(counts).toEqual(TAPE);
    const [, ids] = /static let (stage = .+)\n/.exec(swift) as unknown as [string, string];
    expect(Object.fromEntries(ids.split(', ').map((one) => one.split(' = ')).map(([k, v]) => [k, Number(v)]))).toEqual(SURFACE);
  });
  it('opens on the game from any link to it, and remembers the same first play', () => {
    const screens = read('apps/ios/Afterclass/Screens.swift');
    expect(screens).toMatch(/static let paths: \[String\] = \[.*"\/sandwich"/);
    expect(screens).toContain('case "/sandwich": SandwichScreen()');
    expect(lessonMark).toBe(`ac.how.sandwich.${LESSON.version}`);
    expect(read('apps/ios/Afterclass/Rules/HowRules.swift')).toMatch(new RegExp(`case daily, sandwich[\\s\\S]*version: Int \\{ ${LESSON.version} \\}[\\s\\S]*"ac\\.how\\.`));
  });
});

describe('the counter on its own', () => {
  it('scores a run exactly as the rules do, and draws it with numbers only', () => {
    const c = open();
    c.skipTo(7, 5000);
    const hud = hudOf(c.frame(0));
    expect(hud).toMatchObject({ stage: 'over', counts: sw.botRun(7, 0).state.sides.map(sw.count) });
    expect(hud?.end).toMatchObject({ practice: true, near: 'Practice. It counts nowhere.' });
    for (const { name, nums } of strokes(c)) expect(nums.every(Number.isFinite), `${name} ${nums.join()}`).toBe(true);
    // Unless something changed there is nothing to say.
    expect(c.frame(17)).toBe('');
    c.again();
    expect(hudOf(c.frame(34))).toEqual(expect.objectContaining({ stage: 'over' }));
  });
  it('asks the server for a run that counts, plays the special of its day, and sends what was touched', async () => {
    const asked: [string, unknown][] = [];
    const answers: ((status: number, body: string, message: string) => void)[] = [];
    const c = open((path, body, answer) => {
      asked.push([path, JSON.parse(body)]);
      answers.push(answer);
    });
    c.know(true, 12, 2, '2027-01-08');
    c.play();
    expect(asked).toEqual([['/api/v1/runs/sandwich', { kind: 'plain' }]]);
    answers[0]?.(200, JSON.stringify({ id: 'r1', seed: 99, version: sw.RULES.version, rung: 2, day: '2027-01-08' }), '');
    await new Promise((done) => setTimeout(done, 0));
    const beside = sw.RULES.start(99, { rung: 2, day: '2027-01-08' });
    let now = 0;
    let notes = 0;
    const first = hudOf(c.frame(now));
    expect(first).toMatchObject({ stage: 'run', cook: sw.COOKS[2], big: { text: sw.SPECIALS[beside.special as sw.Special].name } });
    const log: number[][] = [];
    for (let tick = 0; !sw.over(beside); tick += 1) {
      const nums = sw.bot(beside, 2);
      if (nums) {
        const done = nums[0] === 0 ? c.drop() : nums[0] === 1 ? c.toss() : c.use(nums[1] as number);
        expect(done).toBe(sw.touch(beside, nums));
        if (done) log.push([tick, ...nums]);
      }
      sw.step(beside);
      const said = c.frame((now += 1000 / sw.TPS));
      if (said) notes += (JSON.parse(said) as Frame).notes?.length ?? 0;
    }
    expect(notes).toBeGreaterThan(10);
    expect(asked[1]).toEqual(['/api/v1/runs/sandwich/r1', { log }]);
    answers[1]?.(500, '', 'Something went wrong. Try again.');
    await new Promise((done) => setTimeout(done, 0));
    expect(hudOf(c.frame((now += 17)))?.end).toMatchObject({ unsent: true, near: 'Something went wrong. Try again.' });
    c.resend();
    expect(asked[2]).toEqual(asked[1]);
    answers[2]?.(200, JSON.stringify({ score: sw.count(beside.sides[0]), before: 12, place: 3, of: 40, cleared: sw.beaten(beside) }), '');
    await new Promise((done) => setTimeout(done, 0));
    const last = JSON.parse(c.frame((now += 17))) as Frame;
    expect(last.hud?.end).toMatchObject({ unsent: false, place: [3, 40] });
    expect(last.stale, 'and the lobby is asked for again').toBe(true);
  });
  it('teaches the first play, step by step, and starts a real run from it', () => {
    const c = open();
    c.teach();
    expect(hudOf(c.frame(0))).toMatchObject({ stage: 'teach', coach: { at: 'counter' } });
    let now = 0;
    const said = new Set<string>();
    for (let i = 0; i < 6000; i += 1) {
      const hud = hudOf(c.frame((now += 1000 / 60)));
      if (hud?.coach) said.add(hud.coach.say);
      if (hud?.coach?.waits) {
        if (hud.coach.at === 'throw') c.toss();
        else if (hud.coach.at === 'prizes') c.use(1);
        else c.drop();
      }
      if (hud?.coach?.say === '') break;
    }
    expect([...said]).toEqual([...LESSON.steps.map((s) => s.say), '']);
    c.play();
    expect(hudOf(c.frame((now += 17)))).toMatchObject({ stage: 'run', coach: null });
  });
  it('tells an app older than the server to update, not to reload a page', async () => {
    const c = open((_, __, answer) => answer(200, JSON.stringify({ id: 'r', seed: 5, version: sw.RULES.version + 1 }), ''));
    c.know(true, -1, 0, '');
    c.play();
    await new Promise((done) => setTimeout(done, 0));
    expect(hudOf(c.frame(0))).toMatchObject({ stage: 'lobby', problem: 'The game was updated. Update the app to play.' });
  });
  it('draws only from pictures it has made, those it makes as it opens among them, so a pressed layer is never missing', () => {
    const c = open();
    const made = new Set<number>([SURFACE.food]);
    const missing = (): number[] => {
      const none: number[] = [];
      for (const { name, nums } of strokes(c)) {
        if (name === 'target') made.add(nums[0] as number);
        if (name === 'draw' && !made.has(nums[0] as number)) none.push(nums[0] as number);
      }
      return none;
    };
    expect(c.length(), 'opening draws').toBeGreaterThan(0);
    const opening = strokes(c).filter(({ name }) => name === 'target').map(({ nums }) => nums[0]);
    expect(missing()).toEqual([]);
    c.skipTo(7, 1600);
    c.frame(0);
    expect(strokes(c).some(({ name, nums }) => name === 'draw' && opening.includes(nums[0])), 'the run has a pressed layer in it').toBe(true);
    expect(missing()).toEqual([]);
    // The app reads that first tape before it asks for a frame.
    expect(read('apps/ios/Afterclass/Rules/SandwichScript.swift')).toMatch(/call\("open"[^\n]+\n(?:\s*\/\/[^\n]+\n)*\s*draw\(\)/);
  });
  it('reads every kind of color the scene uses', () => {
    expect([ink('#fff8ea'), ink('#abc'), ink('rgba(96, 32, 0, 0.2)')]).toEqual([[0xfff8ea, 1], [0xaabbcc, 1], [0x602000, 0.2]]);
  });
  it('comes to what the app is checked against on a Mac (apps/ios/Checks/SandwichChecks.swift)', async () => {
    const c = open();
    const easel = paint();
    const cases = [[7, 0], [7, 1500], [3, 2600]].map(([seed, ticks]) => {
      c.skipTo(seed as number, ticks as number);
      const hud = hudOf(c.frame(0));
      easel.draw(c);
      const tape = c.tape().slice(0, c.length());
      const size = easel.size(SURFACE.stage);
      const [w, h] = size as [number, number];
      // The sky over each sandwich, and the line between them.
      const spots: [number, number][] = [[2, 2], [Math.floor(w / 4), 3], [w - 3, 2], [Math.floor(w / 2), 5], [Math.floor(w / 2), h - 5], [2, 60]];
      return { seed, ticks, counts: hud?.counts, left: hud?.left, strokes: tape.length, sum: tape.reduce((sum, n, i) => sum + n * ((i % 97) + 1), 0), size, cells: spots.map(([x, y]) => [x, y, ...easel.at(SURFACE.stage, x, y)]) };
    });
    for (const { cells } of cases) expect(cells[2]?.slice(2), 'one sky over both sandwiches').toEqual(cells[0]?.slice(2));
    await expect(`${JSON.stringify(cases, null, 1)}\n`).toMatchFileSnapshot('../../../ios/Checks/sandwich.json');
  });
});
