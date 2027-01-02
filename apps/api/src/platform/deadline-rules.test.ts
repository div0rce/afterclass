// Drunk Deadline's rules (docs/DEADLINE.md), on the pure machine in @quad/core: what each hand does to
// the laptop, what the head does to the sentence, the one email after midnight, what counts, and that
// the phone and the server always agree.
import { describe, expect, it } from 'vitest';
import { deadline as dl, runs } from '@quad/core';

/** A round standing at one of its steps, with both hands lying at home. */
function at(step: dl.Step, over: Partial<dl.State> = {}): dl.State {
  const s = dl.start(6); // the night of the power cut, which moves nothing
  s.step = step;
  if (step !== 'lid') s.lid = 100;
  return Object.assign(s, over);
}
const run = (s: dl.State, ticks: number): dl.State => {
  for (let i = 0; i < ticks && s.phase !== 'over'; i += 1) dl.step(s);
  return s;
};
/** Puts a hand exactly there and brings it down. */
function slap(s: dl.State, x: number, y: number, i: 0 | 1 = 1): void {
  Object.assign(s.hands[i], { x, y, vx: 0, vy: 0, lie: 0, held: false, slap: 0, movedAt: -9 });
  expect(dl.touch(s, [0, i, x, y])).toBe(true);
  expect(dl.touch(s, [1, i])).toBe(true);
}
const key = (i: number): readonly [number, number] => [dl.KEYS.x + (i % 5) * dl.KEYS.w + dl.KEYS.w / 2, dl.KEYS.y + Math.floor(i / 5) * dl.KEYS.h + dl.KEYS.h / 2];
const word = (text: string): number => dl.WORDS.findIndex((w) => w.text === text);

describe('the numbers in the plan', () => {
  it('are these', () => {
    expect(dl.ROUND).toBe(90 * runs.TPS);
    expect(dl.EXTRA).toBe(20 * runs.TPS);
    expect(dl.KEYS_NEEDED).toBe(8);
    expect(dl.TAB_COUNT).toBe(6);
    expect(dl.CATCH).toBe(5);
    expect(dl.STEPS).toEqual(['lid', 'write', 'tabs', 'file', 'submit']);
    expect(dl.PTS).toEqual({ submit: 100, second: 10, clean: 150, awake: 150 });
    expect(dl.TROUBLES).toEqual(['cat', 'dark', 'fan', 'tabs', 'phone']);
    expect(dl.KEYS_PRACTICE).toBe(4);
  });

  it('start the clock at 11:57 and end it at midnight', () => {
    expect(dl.clockText({ t: 0 })).toBe('11:57:00');
    expect(dl.clockText({ t: dl.ROUND - 1 })).toBe('11:59:59');
    expect(dl.clockText({ t: dl.ROUND })).toBe('12:00:00');
  });

  it('never name a drink, a bottle or a party', () => {
    const said = [...dl.WORDS.map((w) => w.text), ...dl.LETTERS, ...dl.STEPS].join(' ');
    expect(said).not.toMatch(/beer|wine|vodka|shot|drink|drunk|bottle|party|booze|keg/i);
  });
});

describe('the laptop', () => {
  const lift = (held: boolean): dl.State => {
    const s = at('lid');
    if (held) Object.assign(s.hands[0], { x: 90, y: 1085, held: true, tx: 90, ty: 1085, grip: 'corner' });
    Object.assign(s.hands[1], { x: 400, y: dl.lidY(0), held: true, tx: 400, ty: 200, grip: 'lid' });
    for (let i = 0; i < 400 && s.step === 'lid'; i += 1) {
      s.drop = 0;
      if (held) s.hands[0].movedAt = s.at;
      dl.step(s);
    }
    return s;
  };

  it('opens with one hand on the base and the other on the lid', () => {
    expect(lift(true)).toMatchObject({ step: 'write', lid: 100 });
  });

  it('barely lifts when nothing holds it down', () => {
    const s = lift(false);
    expect(s.step).toBe('lid');
    expect(s.lid).toBeLessThanOrEqual(dl.LID_LOOSE);
  });

  it('keeps a hand that was left on the corner for six seconds, so one thumb can do it', () => {
    const s = at('lid');
    Object.assign(s.hands[0], { x: 90, y: 1085, held: true, tx: 90, ty: 1085, grip: 'corner' });
    dl.touch(s, [1, 0]);
    run(s, dl.REST - 2);
    expect(s.hands[0].grip).toBe('corner');
    run(s, 3);
    expect(s.hands[0].grip).toBe('none');
    expect(s.fx.some((f) => f.t === 'slip')).toBe(true);
  });
});

describe('the sentence', () => {
  it('is any eight keys', () => {
    const s = at('write');
    for (let i = 0; i < dl.KEYS_NEEDED; i += 1) slap(s, ...key(i));
    expect(s).toMatchObject({ step: 'tabs', typed: 8, text: 'QWERTASD', clean: true });
  });

  it('is not clean once a hand comes down between two keys', () => {
    const s = at('write');
    slap(s, dl.KEYS.x + dl.KEYS.w, key(0)[1]);
    expect(s).toMatchObject({ typed: 1, clean: false });
    expect(s.text).toHaveLength(2);
  });

  it('is ruined by a face on the keys, which takes three taps to lift', () => {
    const s = at('write', { drop: 99.9 });
    dl.step(s);
    expect(s).toMatchObject({ asleep: true, faces: 1, clean: false });
    expect(s.text.length).toBeGreaterThan(3);
    const { text } = s;
    slap(s, ...key(0));
    expect(s.text).toBe(text);
    for (let i = 0; i < dl.NUDGES; i += 1) {
      expect(s.asleep).toBe(true);
      expect(dl.touch(s, [2])).toBe(true);
      run(s, 6);
    }
    expect(s.asleep).toBe(false);
  });
});

describe('the head', () => {
  it('sinks by itself, and a tap lifts it', () => {
    const s = run(at('write'), 90);
    const { drop } = s;
    expect(drop).toBeGreaterThan(dl.HEAD_LOW);
    expect(dl.touch(s, [2])).toBe(true);
    expect(s.drop).toBeLessThan(drop);
    expect(dl.touch(s, [2])).toBe(false);
  });
});

describe('the class page and the file', () => {
  it('opens on the right tab, and shows a wrong one for a second and a half', () => {
    const tile = (s: dl.State, i: number): readonly [number, number] => [dl.TILES.x + (i % 3) * dl.TILES.w + dl.TILES.w / 2, dl.TILES.y + Math.floor(i / 3) * dl.TILES.h + dl.TILES.h / 2];
    const s = at('tabs');
    const right = s.tabs.indexOf(0);
    slap(s, ...tile(s, (right + 1) % 6));
    expect(s.step).toBe('tabs');
    expect(s.wrongFor).toBe(1.5 * runs.TPS);
    slap(s, ...tile(s, right), 0);
    expect(s.step).toBe('tabs');
    run(s, dl.WRONG);
    slap(s, ...tile(s, right), 0);
    expect(s.step).toBe('file');
  });

  it('puts the right tab anywhere', () => {
    expect(new Set(Array.from({ length: 200 }, (_, i) => dl.start(i * 7919 + 1).tabs.indexOf(0))).size).toBe(6);
  });

  it('takes the file when it is let go over the box, and not before', () => {
    const s = at('file');
    Object.assign(s.file, { x: s.boxX, y: dl.BOX.y });
    Object.assign(s.hands[1], { x: s.boxX, y: dl.BOX.y, tx: Math.round(s.boxX), ty: dl.BOX.y, held: true, grip: 'file' });
    dl.step(s);
    expect(s.step).toBe('file');
    dl.touch(s, [1, 1]);
    dl.step(s);
    expect(s.step).toBe('submit');
  });
});

describe('Submit', () => {
  it('pays a hundred, ten for each second left, and for a clean sentence and a face kept off the keys', () => {
    const s = at('submit', { t: dl.ROUND - 30 * runs.TPS });
    slap(s, dl.BUTTON.x, dl.BUTTON.y);
    expect(s).toMatchObject({ phase: 'sent', left: 900 });
    expect(dl.points(s)).toEqual({ submit: 100, time: 300, clean: 150, awake: 150 });
    expect(dl.score(s)).toBe(700);
    expect(dl.score({ ...s, clean: false, faces: 2 })).toBe(400);
    run(s, dl.END);
    expect(s.phase).toBe('over');
  });

  it('pays nothing until it is pressed', () => {
    expect(dl.score(at('submit'))).toBe(0);
  });
});

describe('the email after midnight', () => {
  const email = (texts: readonly string[]): dl.State => {
    const s = at('write', { t: dl.ROUND - 1 });
    dl.step(s);
    expect(s).toMatchObject({ phase: 'email', wait: dl.EMAIL });
    for (const text of texts) {
      s.words = [{ w: word(text), x: 400, y: 440, v: 4 }];
      slap(s, 400, 440);
      Object.assign(s.hands[1], { lie: 0 });
    }
    s.words = [];
    run(s, texts.length >= dl.CATCH ? 1 : dl.EMAIL);
    expect(s.phase).toBe('reply');
    run(s, dl.REPLY);
    return s;
  };

  it('gets twenty more seconds for a polite one, even with one "bro" in it, where you left off', () => {
    const s = email(['sorry', 'please', 'professor', 'tomorrow', 'bro']);
    expect(s).toMatchObject({ phase: 'play', step: 'write', extended: true });
    expect(s.limit - s.t).toBe(20 * runs.TPS);
    run(s, dl.EXTRA);
    expect(s.phase).toBe('missed');
  });

  it('leaves the laptop open, for somebody who never got that far', () => {
    const s = at('lid', { t: dl.ROUND - 1 });
    dl.step(s);
    s.caught = ['sorry', 'please'].map(word);
    run(s, dl.EMAIL + dl.REPLY);
    expect(s).toMatchObject({ phase: 'play', step: 'write', lid: 100 });
  });

  it('gets nothing for "bro"', () => {
    expect((dl.WORDS[word('sorry')] as dl.Word).worth).toBeGreaterThan(0);
    expect((dl.WORDS[word('bro')] as dl.Word).worth).toBeLessThan(0);
    const s = email(['bro', 'lol', 'dude', 'yo', 'sorry']);
    expect(s).toMatchObject({ phase: 'missed', extended: false });
    run(s, dl.END);
    expect(s.phase).toBe('over');
    expect(dl.score(s)).toBe(0);
  });

  it('gets nothing for an email with nothing in it', () => {
    expect(email([])).toMatchObject({ phase: 'missed' });
  });
});

describe('what is wrong tonight', () => {
  const on = (trouble: dl.Trouble | null, step: dl.Step, over: Partial<dl.State> = {}): dl.State => at(step, { trouble, ...over });

  it('is read off the seed, so the server plays the same night', () => {
    expect([5, 6, 7, 8, 9].map(dl.troubleOf)).toEqual(dl.TROUBLES);
    expect(dl.RULES.nights).toBe(dl.TROUBLES.length);
    for (const seed of [1, 2, 7919, runs.SEED_MAX - 1, runs.SEED_MAX]) {
      for (const [night, trouble] of dl.TROUBLES.entries()) {
        const dealt = runs.seedFor(dl.TROUBLES.length, seed, night);
        expect(runs.isSeed(dealt)).toBe(true);
        expect(Math.abs(dealt - seed)).toBeLessThan(2 * dl.TROUBLES.length);
        expect(dl.start(dealt).trouble).toBe(trouble);
      }
    }
  });

  it('moves on by one each day, over the end of a month and a year', () => {
    const days = ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].map((day) => runs.nightOf(5, day));
    expect(days.slice(1).map((n, i) => (n - (days[i] as number) + 5) % 5)).toEqual([1, 1, 1, 1, 1]);
  });

  it('a cat covers four keys, types nothing, and gets up when it is touched', () => {
    const s = on('cat', 'write', { cat: 1 });
    expect(dl.LETTERS.filter((_, i) => dl.underCat(s, i))).toEqual(['W', 'E', 'S', 'D']);
    slap(s, ...key(1));
    expect(s).toMatchObject({ typed: 0, text: '', clean: true });
    expect(s.cat).not.toBe(1);
    slap(s, ...key(dl.LETTERS.findIndex((_, i) => !dl.underCat(s, i))), 0);
    expect(s.typed).toBe(1);
  });

  it('the cat never lies off the keys, and moves by itself after five seconds', () => {
    const s = on('cat', 'write');
    const seen = new Set<number>();
    for (let i = 0; i < 60; i += 1) {
      const was = s.cat;
      run(Object.assign(s, { t: 0, drop: 0 }), dl.CAT_STAYS);
      expect(s.cat).not.toBe(was);
      expect(dl.LETTERS.filter((_, k) => dl.underCat(s, k))).toHaveLength(4);
      seen.add(s.cat);
    }
    expect(seen.size).toBe(8);
  });

  it('the power goes for three seconds in seven, and fades instead of flashing', () => {
    const night = Array.from({ length: dl.DARK.every }, (_, t) => dl.darkness({ trouble: 'dark', phase: 'play', t }));
    expect(night.filter((d) => d > 0).length).toBeGreaterThan(80);
    expect(night.filter((d) => d > 0).length).toBeLessThanOrEqual(dl.DARK.off);
    night.forEach((d, t) => expect(Math.abs(d - (night[t - 1] ?? 0))).toBeLessThan(0.1));
    expect(dl.darkness({ trouble: 'dark', phase: 'email', t: dl.DARK.every - 30 })).toBe(0);
  });

  it('the fan pushes a hand and a loose file, one way and then the other', () => {
    const blown = (from: number): number => {
      const s = on('fan', 'file', { t: from });
      Object.assign(s.file, { x: 400, y: 600 });
      run(s, 20);
      return s.file.x - 400;
    };
    const gust = dl.FAN.every - dl.FAN.on;
    expect(blown(0)).toBe(0);
    expect(blown(gust)).toBeGreaterThan(20);
    expect(blown(dl.FAN.every + gust)).toBeLessThan(-20);
  });

  it('two tabs trade places, and the class page is always one of the six', () => {
    const s = on('tabs', 'tabs', { t: 1 });
    const was = [...s.tabs];
    run(s, dl.SWAP_EVERY);
    expect(s.tabs.filter((page, i) => page !== was[i])).toHaveLength(2);
    expect([...s.tabs].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    const still = on('tabs', 'tabs', { t: 1, wrongFor: 45 });
    const open = [...still.tabs];
    run(still, 40);
    expect(still.tabs).toEqual(open);
  });

  it('the phone rings until a hand comes down on it, or it gives up', () => {
    const s = on('phone', 'write');
    run(s, dl.PHONE.first);
    expect(s.ring).toBe(dl.PHONE.rings);
    slap(s, dl.PHONE.x, dl.PHONE.y);
    expect(s).toMatchObject({ ring: 0, typed: 0 });
    expect(s.ringIn).toBeGreaterThanOrEqual(dl.PHONE.quiet);
    const left = on('phone', 'write', { ring: 2 });
    run(left, 2);
    expect(left.ring).toBe(0);
  });

  it('can be handed in on every one of the five nights', () => {
    for (const night of dl.TROUBLES.keys()) {
      const sent = Array.from({ length: 30 }, (_, i) => dl.botRun(runs.seedFor(5, (i + 1) * 104729, night), 6).state).filter((s) => s.left !== null).length;
      expect(sent, dl.TROUBLES[night]).toBeGreaterThan(26);
    }
  });
});

describe('the practice round', () => {
  it('cannot be lost, however long nobody plays', () => {
    const s = dl.PRACTICE.start(11);
    expect(s).toMatchObject({ practice: true, trouble: null });
    run(s, 10 * dl.RULES.maxTicks);
    expect(s).toMatchObject({ phase: 'play', asleep: false, faces: 0 });
    expect(s.t).toBeLessThan(dl.ROUND);
  });

  it('asks for a short sentence, and the head sinks once, after the first key', () => {
    const s = dl.lesson(11);
    Object.assign(s, { step: 'write', lid: 100 });
    run(s, 300);
    expect(s.drop).toBe(0);
    slap(s, ...key(0));
    run(s, 40);
    expect(s).toMatchObject({ drop: 95, asleep: false });
    while (s.drop > dl.HEAD_LOW) {
      dl.touch(s, [2]);
      run(s, 6);
    }
    for (let i = 1; i < dl.KEYS_PRACTICE; i += 1) slap(s, ...key(i));
    expect(s).toMatchObject({ step: 'tabs' });
  });

  it('is finished by anybody who does as they are told, in under a minute', () => {
    for (const every of [6, 14, 20]) {
      const s = dl.lesson(11);
      for (let i = 0; i < 60 * runs.TPS && s.phase !== 'over'; i += 1) {
        for (const did of dl.bot(s, every)) dl.touch(s, did);
        dl.step(s);
      }
      expect(s.phase, `${every}`).toBe('over');
      expect(s.left).not.toBeNull();
    }
  });
});

describe('a touch', () => {
  it('is one of three things, in whole numbers on the desk', () => {
    expect([[0, 0, 0, 0], [0, 1, 800, 1420], [1, 0], [2]].every((t) => dl.isTouch(t))).toBe(true);
    for (const bad of [[], [3], [2, 1], [1], [1, 2], [0, 0, 1], [0, 2, 1, 1], [0, 0, 801, 1], [0, 0, 1, 1421], [0, 0, -1, 1]]) expect(dl.isTouch(bad), JSON.stringify(bad)).toBe(false);
  });
});

describe('a whole round', () => {
  it('is the same round on the server, touch for touch', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const { log, state } = dl.botRun(seed * 7919, 3 + (seed % 25));
      const again = runs.replay(dl.RULES, seed * 7919, JSON.parse(JSON.stringify(log)) as runs.Log);
      expect(again.finished).toBe(true);
      expect(again.state, `seed ${seed}`).toEqual(state);
      expect(runs.readLog(dl.RULES, log)).not.toBeNull();
      expect(again.ticks).toBeLessThanOrEqual(dl.RULES.maxTicks);
    }
  });

  it('comes to these numbers', () => {
    // Pinned: a change here scores old rounds differently, so it goes with a new RULES.version.
    expect(dl.RULES.version).toBe(2);
    expect([11, 222, 3333].map((seed) => {
      const { state } = dl.botRun(seed, 10);
      return [dl.score(state), state.left, state.faces, state.text, state.at];
    })).toMatchInlineSnapshot(`
      [
        [
          843,
          1330,
          0,
          "QGWFSRAT",
          1415,
        ],
        [
          656,
          770,
          0,
          "QGWFSRAT",
          1975,
        ],
        [
          860,
          1380,
          0,
          "QGWFSRAT",
          1365,
        ],
      ]
    `);
  });

  it('is passable when quick, hard when slow, and lost when nobody plays', () => {
    const sent = (every: number): number => Array.from({ length: 40 }, (_, i) => dl.botRun((i + 1) * 104729, every).state).filter((s) => s.left !== null).length;
    expect(sent(6)).toBeGreaterThan(35);
    const slow = sent(20);
    expect(slow).toBeGreaterThan(4);
    expect(slow).toBeLessThan(25);
    expect(sent(1e9)).toBe(0);
  });
});
