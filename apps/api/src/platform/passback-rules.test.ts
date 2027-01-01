// Pass It Back, the rules alone (docs/PASSBACK.md): every number a player can feel, that no phone is ever
// sent another player's role, and that an exam can be passed and failed at every size of group.
import { describe, expect, it } from 'vitest';
import { party } from '@quad/core';
import { sitExam } from '../__tests__/passback-row.js';

const x = party.exam;
type State = party.exam.PassbackState;
type Slip = party.exam.Slip;
type Sitter = party.exam.Sitter;
const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const T = x.READY_MS;
const opened = (n: number, seed = 'exam'): State => x.passback.tick(x.passback.start({ players: names(n), seed, at: 0 }), T);
const set = (s: State, u: string, to: Partial<Sitter>): State => ({ ...s, sitters: { ...s.sitters, [u]: { ...s.sitters[u]!, ...to } } });
/** Everyone a cheater, so a test hands out roles itself. */
const plain = (s: State): State => s.table.seats.reduce((a, u) => set(a, u, { role: 'cheater', left: 0 }), s);
const laid = (s: State, ...things: Partial<Slip>[]): State => ({ ...s, things: things.map((t, i) => ({ id: 900 + i, on: 'p0', kind: 'sheet', under: false, outAt: T, ...t }) as Slip) });
const ta = (on: string, next: string, at = T): party.exam.Ta => ({ id: 800, on, at, until: at + x.STAND_MS, from: null, next, goal: null });
const go = (s: State, u: string, m: party.exam.PassbackMove, at = T + 100): State | null => x.passback.move(s, u, m, at);
const view = (s: State, u: string | null): party.exam.PassbackView => x.passback.view(s, u, (p) => `@${p}`) as party.exam.PassbackView;
const key = (s: State, q: number): string => s.questions[q]!.key;
const papered = (s: State, u: string, right: number): State => set(s, u, { paper: s.questions.map((q, i) => (i < right ? q.key : null)) });

describe('the numbers', () => {
  it('are the ones in docs/PASSBACK.md', () => {
    expect({
      players: [x.MIN_SITTERS, x.MAX_SITTERS], ready: x.READY_MS, exam: x.EXAM_MS, vote: x.VOTE_MS, questions: x.QUESTIONS, pass: x.PASS_MARK, hard: x.HARDNESS, brains: x.BRAINS,
      work: x.WORK_MS, sheet: x.SHEET_HAS, desk: x.DESK, strikes: x.STRIKES, look: x.LOOK_MS, calm: x.CALM_MS, stand: [x.STAND_MS, x.HURRY_MS], tas: [x.TA_FIRST_MS, x.TA_EVERY_MS, x.TWO_TAS_FROM],
      calls: x.CALLS, copies: x.COPIES, roles: x.ROLE_FROM, points: x.POINTS,
    }).toEqual({
      players: [4, 8], ready: 7_000, exam: 180_000, vote: 25_000, questions: 10, pass: 7, hard: [1, 2, 2, 3, 3, 4, 4, 5, 5, 6], brains: [5, 1, 3, 4, 2, 1, 2, 3],
      work: { head: 2_500, sheet: 1_500, phone: 3_500 }, sheet: 6, desk: 4, strikes: 2, look: 900, calm: 4_000, stand: [5_000, 1_500], tas: [6_000, 60_000, 8],
      calls: 3, copies: 1, roles: { snitch: 5, friend: 6, saboteur: 7 }, points: { side: 2, named: 1, hidden: 1 },
    });
  });

  it('let a 5 solve most questions and a 1 almost none', () => {
    const solves = (brain: number): number => x.HARDNESS.filter((h) => h <= brain).length;
    expect([1, 2, 3, 4, 5].map(solves)).toEqual([1, 3, 5, 7, 9]);
  });

  it('open the roles up as the group grows', () => {
    const special = (n: number): string[] => x.rolesFor(n).filter((r) => r !== 'cheater');
    expect([4, 5, 6, 7, 8].map(special)).toEqual([[], ['snitch'], ['snitch', 'friend'], ['snitch', 'friend', 'saboteur'], ['snitch', 'friend', 'saboteur']]);
    for (let n = 4; n <= 8; n += 1) expect(Object.values(opened(n).sitters).map((u) => u.role).sort()).toEqual([...x.rolesFor(n)].sort());
  });

  it('give the whole room one cheat sheet and one phone, with two different people, face down', () => {
    for (let i = 0; i < 20; i += 1) {
      const s = opened(6, `deal-${i}`);
      expect(s.things.map((t) => [t.kind, t.under])).toEqual([['sheet', true], ['phone', true]]);
      expect(s.things[0]!.on).not.toBe(s.things[1]!.on);
      expect(s.sheet).toHaveLength(x.SHEET_HAS);
      expect(s.sheet).toContain(s.questions.findIndex((q) => q.hard === 6));
    }
  });
});

describe('secrets', () => {
  /** Everything about the others that a phone must not hold, found by changing it and seeing that the picture stays the same. */
  const blind = (s: State, me: string): void => {
    const before = JSON.stringify(view(s, me));
    for (const other of s.table.seats.filter((u) => u !== me))
      for (const role of ['cheater', 'snitch', 'friend', 'saboteur'] as const) expect(JSON.stringify(view(set(s, other, { role, brain: 1, left: 9 }), me))).toBe(before);
    expect(JSON.stringify(view({ ...s, questions: s.questions.map((q) => ({ ...q, key: 'A' as const, wrong: 'B' as const })) }, me))).toBe(before);
  };

  it('no phone is ever sent another player\'s role, brain or the answers, all the way through an exam', () => {
    for (const n of [5, 8]) {
      let k = 0;
      const { state } = sitExam(n, `secret-${n}`, { beat: 2_500, watch: (s) => { if ((k += 1) % 150 === 0) s.table.seats.forEach((u) => blind(s, u)); } });
      expect(state.phase).toBe('vote');
      state.table.seats.forEach((u) => blind(state, u));
    }
  });

  it('shows someone watching the seats and nothing of anybody\'s', () => {
    const s = opened(8);
    expect(view(s, null).you).toBeNull();
    expect(JSON.stringify(view(s, null))).not.toMatch(/snitch|saboteur|friend|brain/);
  });

  it('does not say that a note is wrong, or who filled in a paper, or who has voted', () => {
    let s = laid(set(plain(opened(4)), 'p0', { role: 'saboteur' }), { on: 'p0', kind: 'note', q: 3, letter: opened(4).questions[3]!.key });
    s = go(s, 'p0', { t: 'throw', id: 900, way: 'right' })!;
    expect(view(s, 'p1').you!.things).toEqual([{ id: 900, kind: 'note', q: 3, letter: s.questions[3]!.wrong, under: false, flew: { by: 'left', at: T + 100 } }]);
    let f = papered(set(plain(opened(4)), 'p0', { role: 'friend', left: 1 }), 'p0', 5);
    f = go(f, 'p0', { t: 'point', seat: 3 })!;
    expect(view(f, 'p3').you).toMatchObject({ gift: T + 100, role: 'cheater' });
    expect(JSON.stringify(view(f, 'p3').you)).not.toContain('@p0"}]');
    const v = { ...opened(5), phase: 'vote' as const, phaseEnds: T + x.VOTE_MS };
    expect(view(go(v, 'p0', { t: 'vote', seat: 2 })!, 'p2')).toMatchObject({ votes: 1, you: { vote: null } });
  });

  it('tells everybody everything once it is over', () => {
    const { state } = sitExam(7, 'end');
    const s = x.passback.tick(state, state.phaseEnds);
    const end = x.passback.ending!(s, (u) => `@${u}`) as party.exam.PassbackEnding;
    expect(end.sitters.map((u) => u.role).sort()).toEqual([...x.rolesFor(7)].sort());
  });
});

describe('answers', () => {
  it('come out of your own head only up to your brain, and only after the time it takes', () => {
    const s = set(plain(opened(4)), 'p0', { brain: 3 });
    const easy = s.questions.findIndex((q) => q.hard === 3);
    const hard = s.questions.findIndex((q) => q.hard === 4);
    expect(go(s, 'p0', { t: 'work', q: hard, by: 'head' })).toBeNull();
    const on = go(s, 'p0', { t: 'work', q: easy, by: 'head' }, T)!;
    expect(go(on, 'p0', { t: 'done' }, T + x.WORK_MS.head - x.SLACK_MS - 1)).toBeNull();
    expect(go(on, 'p0', { t: 'done' }, T + x.WORK_MS.head)!.sitters['p0']!.paper[easy]).toBe(key(s, easy));
  });

  it('come off the sheet only where it has them, and off the phone always, and only for who holds it in the open', () => {
    const base = set(plain(opened(4)), 'p0', { brain: 0 });
    const has = base.sheet[0]!;
    const not = [...Array(10).keys()].find((q) => !base.sheet.includes(q))!;
    const sheet = laid(base, {});
    expect(go(sheet, 'p0', { t: 'work', q: has, by: 'sheet' })).not.toBeNull();
    expect(go(sheet, 'p0', { t: 'work', q: not, by: 'sheet' })).toBeNull();
    expect(go(sheet, 'p1', { t: 'work', q: has, by: 'sheet' })).toBeNull();
    expect(go(laid(base, { under: true }), 'p0', { t: 'work', q: has, by: 'sheet' })).toBeNull();
    expect(go(laid(base, { kind: 'phone' }), 'p0', { t: 'work', q: not, by: 'phone' })).not.toBeNull();
    // Passed on in the middle of it: the answer does not come.
    const mid = go(go(sheet, 'p0', { t: 'work', q: has, by: 'sheet' }, T)!, 'p0', { t: 'throw', id: 900, way: 'right' }, T + 500)!;
    expect(go(mid, 'p0', { t: 'done' }, T + 5_000)).toBeNull();
  });

  it('travel as notes that are used up by whoever copies them, and a full or dark desk sends them back', () => {
    const s = papered(plain(laid(opened(4), { on: 'p3' })), 'p0', 3);
    expect(go(s, 'p0', { t: 'note', q: 5 })).toBeNull();
    const made = go(s, 'p0', { t: 'note', q: 1 })!;
    const id = made.things.at(-1)!.id;
    const sent = go(made, 'p0', { t: 'throw', id, way: 'right' })!;
    expect(sent.things.find((t) => t.id === id)).toMatchObject({ on: 'p1', under: false });
    const got = go(sent, 'p1', { t: 'copy', id })!;
    expect([got.sitters['p1']!.paper[1], got.things.some((t) => t.id === id)]).toEqual([key(s, 1), false]);
    const full = { ...made, things: [...made.things, ...Array.from({ length: x.DESK }, (_, i) => ({ id: 950 + i, on: 'p1', kind: 'note' as const, q: 1, letter: 'A' as const, under: true, outAt: 0 }))] };
    expect(go(full, 'p0', { t: 'throw', id, way: 'right' })!.things.find((t) => t.id === id)).toMatchObject({ on: 'p0', flew: { back: 'full' } });
    expect(go(x.passback.dark!(made, ['p1'], T) as State, 'p0', { t: 'throw', id, way: 'right' })!.things.find((t) => t.id === id)).toMatchObject({ on: 'p0', flew: { back: 'dark' } });
    expect(go(made, 'p0', { t: 'throw', id, way: 'up' })).toBeNull();
  });

  it('are wrong from a saboteur, always the same wrong one, and right again on the saboteur\'s own paper', () => {
    const s = papered(set(plain(opened(4)), 'p0', { role: 'saboteur' }), 'p0', 10);
    const sent = go(go({ ...s, things: [] }, 'p0', { t: 'note', q: 2 })!, 'p0', { t: 'throw', id: s.nextId, way: 'down' })!;
    expect(sent.things[0]).toMatchObject({ on: 'p2', letter: s.questions[2]!.wrong });
    expect(s.questions.every((q) => q.wrong !== q.key)).toBe(true);
    expect(sent.sitters['p0']!.paper[2]).toBe(key(s, 2));
  });
});

describe('TAs', () => {
  it('give a strike for what is out in front of them, after a look, and never for what is hidden', () => {
    const s = { ...laid(plain(opened(4)), {}, { kind: 'note', q: 1, letter: 'A' }), tas: [ta('p0', 'p1')] };
    expect(x.passback.tick(s, T + x.LOOK_MS - 1).sitters['p0']!.strikes).toBe(0);
    const hit = x.passback.tick(s, T + x.LOOK_MS);
    // They take the note. The sheet goes under the paper.
    expect([hit.sitters['p0']!.strikes, hit.things.map((t) => [t.kind, t.on, t.under])]).toEqual([1, [['sheet', 'p0', true]]]);
    expect(x.passback.tick(go(s, 'p0', { t: 'hide' })!, T + x.STAND_MS - 1).sitters['p0']!.strikes).toBe(0);
    expect(x.passback.tick({ ...s, tas: [ta('p1', 'p3')] }, T + x.STAND_MS - 1).sitters['p0']!.strikes).toBe(0);
  });

  it('give you a look\'s time to hide what somebody throws you', () => {
    const s = { ...laid(plain(opened(4)), { on: 'p1' }), tas: [ta('p0', 'p2', T - 2_000)] };
    const thrown = go(s, 'p1', { t: 'throw', id: 900, way: 'left' }, T + 100)!;
    expect(x.passback.tick(thrown, T + 100 + x.LOOK_MS - 1).sitters['p0']!.strikes).toBe(0);
    expect(x.passback.tick(thrown, T + 100 + x.LOOK_MS).sitters['p0']!.strikes).toBe(1);
  });

  it('put you out on the second strike: the sheet moves on, and you can still pass things along but not use them', () => {
    const s = { ...set(laid(plain(opened(4)), {}), 'p0', { strikes: 1 }), tas: [ta('p0', 'p1')] };
    const out = x.passback.tick(s, T + x.LOOK_MS);
    expect(view(out, 'p0').you!.caught).toBe(true);
    expect(out.things).toMatchObject([{ kind: 'sheet', on: 'p1', under: true }]);
    const handed = laid(out, {}, { id: 901, kind: 'note', q: 1, letter: 'A' });
    expect(go(handed, 'p0', { t: 'copy', id: 901 })).toBeNull();
    expect(go(handed, 'p0', { t: 'work', q: 0, by: 'sheet' })).toBeNull();
    expect(go(handed, 'p0', { t: 'throw', id: 901, way: 'down' })!.things[1]).toMatchObject({ on: 'p2' });
  });

  it('walk from a phone to one beside it, one more each minute, two at once with eight', () => {
    for (const n of [4, 8]) {
      let s = { ...opened(n), things: [] as Slip[] };
      const count: number[] = [];
      let was = new Map<number, string>();
      for (let at = T; at < T + x.EXAM_MS; at += 250) {
        s = x.passback.tick(s, at) as typeof s;
        for (const t of s.tas) {
          const from = was.get(t.id);
          if (from && from !== t.on) expect(party.edgeTo(s.table, from, t.on)).not.toBeNull();
        }
        was = new Map(s.tas.map((t) => [t.id, t.on]));
        count[Math.floor((at - T) / 60_000)] = s.tas.length;
      }
      expect(count).toEqual(n === 8 ? [2, 3, 4] : [1, 2, 3]);
    }
  });

  it('come to the phone a snitch points at, three times and no more', () => {
    for (const to of ['p1', 'p7']) {
      let s: State = { ...set(plain(opened(8)), 'p0', { role: 'snitch', left: 1 }), things: [], tas: [ta('p4', 'p5')], nextTaAt: Infinity };
      s = go(s, 'p0', { t: 'point', seat: Number(to[1]) })!;
      expect(go(s, 'p0', { t: 'point', seat: Number(to[1]) })).toBeNull();
      let there = Infinity;
      for (let at = T + 200; at < T + 15_000; at += 100) {
        s = x.passback.tick(s, at);
        if (s.tas[0]!.on === to) there = Math.min(there, at);
      }
      expect(there).toBeLessThan(T + 7_000);
    }
    expect(opened(5).table.seats.map((u) => opened(5).sitters[u]!.left).sort()).toEqual([0, 0, 0, 0, x.CALLS]);
    expect(go(plain(opened(4)), 'p0', { t: 'point', seat: 1 })).toBeNull();
  });
});

describe('the end', () => {
  const all = (s: State, right: number): State => s.table.seats.reduce((a, u) => papered(a, u, right), s);

  it('is a pass the moment everyone who counts has seven right, and not before', () => {
    const s = plain({ ...opened(4), things: [{ id: 900, on: 'p0', kind: 'note', q: 6, letter: opened(4).questions[6]!.key, under: false, outAt: T }] as Slip[] });
    const ready = papered(all(s, x.PASS_MARK), 'p0', x.PASS_MARK - 1);
    expect(x.passback.results(ready)).toBeNull();
    const won = go(ready, 'p0', { t: 'copy', id: 900 })!;
    expect(won).toMatchObject({ passed: true, phase: 'over' });
    expect(x.passback.results(won)!.every((r) => r.place === 1)).toBe(true);
  });

  it('is a fail at the bell when one who is left has not passed, and a caught player is not counted', () => {
    const s = { ...papered(all(plain(opened(4)), 9), 'p0', 6), things: [] };
    expect(x.passback.tick(s, T + x.EXAM_MS)).toMatchObject({ passed: false, phase: 'over' });
    expect(x.passback.tick(set(s, 'p0', { strikes: 2 }), T + x.EXAM_MS)).toMatchObject({ passed: true });
  });

  it('does not let a snitch or a saboteur fail the room by leaving their own paper blank', () => {
    let s: State = { ...all(plain(opened(7)), 8), things: [] };
    for (const [u, role] of [['p0', 'snitch'], ['p1', 'saboteur']] as const) s = papered(set(s, u, { role }), u, 0);
    expect(x.passback.tick(s, T + x.EXAM_MS)).toMatchObject({ passed: true, phase: 'vote' });
  });

  it('is called off when half the hall is caught', () => {
    expect([4, 5, 6, 7, 8].map(x.calledOffAt)).toEqual([2, 3, 3, 4, 4]);
    const s = { ...set(set(laid(plain(opened(4)), {}), 'p0', { strikes: 1 }), 'p3', { strikes: 2 }), tas: [ta('p0', 'p1')] };
    expect(x.passback.tick(s, T + x.LOOK_MS)).toMatchObject({ passed: false, phase: 'over' });
  });

  it('goes to a vote when there was a snitch, and pays for your side, for naming them and for hiding', () => {
    let s: State = { ...opened(5), things: [] };
    s = set(set(plain(s), 'p4', { role: 'snitch' }), 'p0', {});
    s = x.passback.tick(s, T + x.EXAM_MS);
    expect(s).toMatchObject({ phase: 'vote', passed: false });
    expect(go(s, 'p1', { t: 'vote', seat: 1 }, s.phaseAt)).toBeNull();
    const end = (votes: Record<string, string>): Record<string, number> => {
      let v = s;
      for (const [u, at] of Object.entries(votes)) v = go(v, u, { t: 'vote', seat: Number(at[1]) }, s.phaseAt + 10)!;
      v = x.passback.tick(v, s.phaseEnds);
      return Object.fromEntries(x.passback.results(v)!.map((r) => [r.userId, r.score]));
    };
    expect(end({ p0: 'p4', p1: 'p4', p2: 'p4', p3: 'p0', p4: 'p0' })).toEqual({ p0: 1, p1: 1, p2: 1, p3: 0, p4: 2 });
    expect(end({ p0: 'p1', p1: 'p2' })).toEqual({ p0: 0, p1: 0, p2: 0, p3: 0, p4: 3 });
  });

  it('a player who leaves takes their seat, never the sheet, the phone or the exam', () => {
    for (let i = 0; i < 30; i += 1) {
      let s = opened(8, `leave-${i}`);
      for (let n = 8, at = T + 7_000; n > 4; n -= 1, at += 9_000) {
        s = x.passback.drop(s, s.table.seats[(i * 3 + n) % n]!, at);
        expect(s.things.filter((t) => t.kind !== 'note').map((t) => t.kind).sort()).toEqual(['phone', 'sheet']);
        for (const t of s.things) expect(s.table.seats).toContain(t.on);
        for (const t of s.tas) expect([s.table.seats.includes(t.on), s.table.seats.includes(t.next)]).toEqual([true, true]);
      }
      expect(['vote', 'over']).toContain(x.passback.tick(s, T + x.EXAM_MS).phase);
    }
  });
});

describe('the balance', () => {
  const passes = (n: number, how: Parameters<typeof sitExam>[2]): number => Array.from({ length: 20 }, (_, i) => sitExam(n, `b${i}`, how).passed).filter(Boolean).length;

  it('a quick row that hides in time mostly passes, and a clumsy slow one often does not', () => {
    for (let n = 4; n <= 8; n += 1) {
      expect(passes(n, {}), `${n} quick`).toBeGreaterThanOrEqual(12);
      expect(passes(n, { beat: 3_500, careful: false }), `${n} clumsy`).toBeLessThanOrEqual(12);
    }
  });

  it('nobody passes by sitting still', () => {
    for (let n = 4; n <= 8; n += 1) expect(x.passback.tick(opened(n), T + x.EXAM_MS).passed).toBe(false);
  });

  it('plays out the same however late the passes come', () => {
    const a = x.passback.tick(opened(8), T + 100_000);
    let b = opened(8);
    for (let at = T; at <= T + 100_000; at += 700) b = x.passback.tick(b, at);
    expect(x.passback.tick(b, T + 100_000)).toEqual(a);
  });
});
