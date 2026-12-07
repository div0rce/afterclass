// The market order book check (docs/WORKSHOP.md §8): seeded command streams (list, cancel, buy) run
// through the real matching (@quad/core `pickAsk`, `marketFee`) and through an independent oracle
// written from the rules: fixed-price asks, best price then oldest then id, never your own or a linked
// account's, filled at the ask's price. Both must agree on every verdict and the final state, and
// tickets must be conserved (paid in = paid out + fees). A failure is shrunk and printed with its seed.
// The pattern is quant-systems-lab's differential oracle and shrinker, as in the canvas replay check.
//
// MARKET_RUNS seeds (default 2000) from MARKET_SEED (default 1).
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { rng, shrink as shrinkWith } from '../__tests__/oracle.js';

const PLAYERS = 4;
const ITEMS = 2;
const FEE_BPS = 1000;
/** Players 0 and 1 are linked (same person, or a recent invite): they never trade with each other. */
const LINKED: ReadonlyArray<readonly [number, number]> = [[0, 1]];
const START = 60;

type Cmd =
  | { readonly t: 'list'; readonly p: number; readonly item: number; readonly price: number; readonly dt: number }
  | { readonly t: 'cancel'; readonly p: number; readonly item: number }
  | { readonly t: 'buy'; readonly p: number; readonly item: number; readonly max: number };

interface Open { readonly id: string; readonly seller: number; readonly item: number; readonly price: number; readonly at: number }

interface Outcome {
  readonly verdicts: string[];
  readonly balances: number[];
  readonly fees: number;
  /** `item:player` for every copy held. */
  readonly owners: string[];
  readonly open: string[];
}

const linkedTo = (p: number): Set<string> => new Set(LINKED.flatMap(([a, b]) => (a === p ? [`p${b}`] : b === p ? [`p${a}`] : [])));

/** Everyone starts with a copy of item 0; players 2 and 3 also hold item 1. */
const startingCopies = (): Set<string> => new Set(['0:0', '0:1', '0:2', '0:3', '1:2', '1:3']);
/** Ids sort the other way to creation order, so a tie on price and time is settled by id, not by luck. */
const idOf = (n: number): string => `L${String(9999 - n).padStart(4, '0')}`;

type Pick = typeof platform.pickAsk;

/** The system under test: the rules a sale runs in packages/db market.ts, with the real matching. */
function runEngine(cmds: readonly Cmd[], pick: Pick = platform.pickAsk): Outcome {
  const balances = Array.from({ length: PLAYERS }, () => START);
  const copies = startingCopies();
  let open: Open[] = [];
  let fees = 0;
  let clock = 0;
  let n = 0;
  const verdicts = cmds.map((c): string => {
    const own = `${c.item}:${c.p}`;
    if (c.t === 'list') {
      clock += c.dt;
      if (!copies.has(own)) return 'not_owned';
      if (open.some((o) => o.seller === c.p && o.item === c.item)) return 'listed';
      open.push({ id: idOf(n++), seller: c.p, item: c.item, price: c.price, at: clock });
      return 'ok';
    }
    if (c.t === 'cancel') {
      const before = open.length;
      open = open.filter((o) => !(o.seller === c.p && o.item === c.item));
      return open.length < before ? 'ok' : 'not_found';
    }
    const asks = open.filter((o) => o.item === c.item).map((o) => ({ id: o.id, sellerId: `p${o.seller}`, price: o.price, at: o.at }));
    const got = pick(asks, `p${c.p}`, c.max, linkedTo(c.p));
    if (got.kind !== 'fill') return got.kind;
    if (copies.has(own)) return 'owned';
    const ask = open.find((o) => o.id === got.ask.id) as Open;
    if (balances[c.p]! < ask.price) return 'insufficient';
    const fee = platform.marketFee(ask.price, FEE_BPS);
    balances[c.p]! -= ask.price;
    balances[ask.seller]! += ask.price - fee;
    fees += fee;
    copies.delete(`${c.item}:${ask.seller}`);
    copies.add(own);
    open = open.filter((o) => o.id !== ask.id);
    return `fill ${ask.id} ${ask.price}`;
  });
  return { verdicts, balances, fees, owners: [...copies].sort(), open: open.map((o) => o.id).sort() };
}

/** The oracle: the same rules, written without @quad/core, by scanning instead of sorting. */
function runOracle(cmds: readonly Cmd[]): Outcome {
  const balances = new Map<number, number>();
  for (let p = 0; p < PLAYERS; p += 1) balances.set(p, START);
  const held = new Map<string, boolean>();
  for (const c of startingCopies()) held.set(c, true);
  const book = new Map<string, Open>();
  let fees = 0;
  let clock = 0;
  let made = 0;
  const tied = (a: number, b: number): boolean => LINKED.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const verdicts: string[] = [];
  for (const c of cmds) {
    const mine = held.get(`${c.item}:${c.p}`) === true;
    const listing = [...book.values()].find((o) => o.seller === c.p && o.item === c.item);
    if (c.t === 'list') {
      clock += c.dt;
      if (!mine) verdicts.push('not_owned');
      else if (listing) verdicts.push('listed');
      else {
        const id = idOf(made++);
        book.set(id, { id, seller: c.p, item: c.item, price: c.price, at: clock });
        verdicts.push('ok');
      }
      continue;
    }
    if (c.t === 'cancel') {
      if (listing) book.delete(listing.id);
      verdicts.push(listing ? 'ok' : 'not_found');
      continue;
    }
    let best: Open | null = null;
    let sawSelf = false;
    let sawLinked = false;
    for (const o of book.values()) {
      if (o.item !== c.item || o.price > c.max) continue;
      if (o.seller === c.p) sawSelf = true;
      else if (tied(o.seller, c.p)) sawLinked = true;
      else if (!best || o.price < best.price || (o.price === best.price && (o.at < best.at || (o.at === best.at && o.id < best.id)))) best = o;
    }
    if (!best) {
      verdicts.push(sawSelf ? 'self' : sawLinked ? 'linked' : 'none');
      continue;
    }
    if (mine) {
      verdicts.push('owned');
      continue;
    }
    if ((balances.get(c.p) ?? 0) < best.price) {
      verdicts.push('insufficient');
      continue;
    }
    const fee = Math.ceil((best.price * FEE_BPS) / 10_000);
    balances.set(c.p, (balances.get(c.p) ?? 0) - best.price);
    balances.set(best.seller, (balances.get(best.seller) ?? 0) + best.price - fee);
    fees += fee;
    held.delete(`${c.item}:${best.seller}`);
    held.set(`${c.item}:${c.p}`, true);
    book.delete(best.id);
    verdicts.push(`fill ${best.id} ${best.price}`);
  }
  return {
    verdicts,
    balances: [...balances.entries()].sort(([a], [b]) => a - b).map(([, v]) => v),
    fees,
    owners: [...held.keys()].sort(),
    open: [...book.keys()].sort(),
  };
}

function generate(seed: number): Cmd[] {
  const r = rng(seed);
  const int = (k: number): number => Math.floor(r() * k);
  // Few distinct prices, so ties on price are common; some listings in the same ms, so ties on time too.
  const price = (): number => [10, 20, 20, 30, 50, 120][int(6)] as number;
  return Array.from({ length: 5 + int(60) }, (): Cmd => {
    const k = r();
    const p = int(PLAYERS);
    const item = int(ITEMS);
    if (k < 0.45) return { t: 'list', p, item, price: price(), dt: r() < 0.4 ? 0 : 1 + int(5) };
    if (k < 0.55) return { t: 'cancel', p, item };
    return { t: 'buy', p, item, max: r() < 0.2 ? 1_000 : price() };
  });
}

/** Null when engine and oracle agree and the engine conserved tickets and copies; else what is wrong. */
function check(cmds: readonly Cmd[], pick?: Pick): string | null {
  const engine = runEngine(cmds, pick);
  const oracle = runOracle(cmds);
  for (let i = 0; i < cmds.length; i += 1) {
    if (engine.verdicts[i] !== oracle.verdicts[i]) return `verdict #${i}: engine "${engine.verdicts[i]}" oracle "${oracle.verdicts[i]}"`;
  }
  const total = engine.balances.reduce((a, b) => a + b, 0);
  if (total + engine.fees !== START * PLAYERS) return `tickets not conserved: ${total} held + ${engine.fees} fees`;
  if (engine.owners.length !== startingCopies().size) return 'a copy was made or lost';
  for (const key of ['balances', 'fees', 'owners', 'open'] as const) {
    if (JSON.stringify(engine[key]) !== JSON.stringify(oracle[key])) return `${key}: engine ${JSON.stringify(engine[key])} oracle ${JSON.stringify(oracle[key])}`;
  }
  return null;
}

const shrink = (cmds: readonly Cmd[], fails: (c: readonly Cmd[]) => boolean): Cmd[] => shrinkWith(cmds, fails, [{ dt: 0 }, { p: 0 }, { item: 0 }, { price: 10 }, { max: 1_000 }]);

function report(seed: number, original: readonly Cmd[], minimal: readonly Cmd[], why: string): string {
  return [
    `market book check failed: ${why}`,
    `seed ${seed} (reproduce: MARKET_SEED=${seed} MARKET_RUNS=1)`,
    `original length ${original.length}, minimal length ${minimal.length}:`,
    ...minimal.map((c) => `  ${JSON.stringify(c)}`),
  ].join('\n');
}

const RUNS = Number(process.env['MARKET_RUNS'] ?? 2000);
const FROM = Number(process.env['MARKET_SEED'] ?? 1);

describe('market order book check', () => {
  it('matches every generated stream exactly as the oracle does, and conserves tickets and copies', () => {
    for (let seed = FROM; seed < FROM + RUNS; seed += 1) {
      const cmds = generate(seed);
      const why = check(cmds);
      if (why === null) continue;
      const minimal = shrink(cmds, (c) => check(c) !== null);
      expect.fail(report(seed, cmds, minimal, check(minimal) ?? why));
    }
  }, 120_000);

  it('exercises what it claims to: fills, ties, self and linked refusals, misses and short balances', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 300; seed += 1) {
      const cmds = generate(seed);
      runEngine(cmds).verdicts.forEach((v, i) => seen.add(`${cmds[i]?.t} ${v.split(' ')[0]}`));
    }
    for (const want of ['list ok', 'list listed', 'list not_owned', 'cancel ok', 'cancel not_found', 'buy fill', 'buy self', 'buy linked', 'buy none', 'buy owned', 'buy insufficient']) {
      expect(seen, want).toContain(want);
    }
  });

  it('shrinks a planted matching bug to a minimal reproduction and names its seed', () => {
    // The planted bug: newest first on a tie in price, instead of oldest.
    const lifo: Pick = (asks, buyer, max, linked) => platform.pickAsk(asks.map((a) => ({ ...a, at: -a.at })), buyer, max, linked);
    const seed = Array.from({ length: 200 }, (_, i) => i + 1).find((s) => check(generate(s), lifo) !== null);
    expect(seed).toBeDefined();
    const original = generate(seed as number);
    const minimal = shrink(original, (c) => check(c, lifo) !== null);
    expect(check(minimal, lifo)).not.toBeNull();
    expect(check(minimal)).toBeNull();
    // Two asks at one price, at different times, and a buy.
    expect(minimal.map((c) => c.t)).toEqual(['list', 'list', 'buy']);
    expect(report(seed as number, original, minimal, 'x')).toContain(`MARKET_SEED=${seed}`);
  });

  it('takes a fee of at least one ticket and never more than the price', () => {
    expect(platform.marketFee(10, 1000)).toBe(1);
    expect(platform.marketFee(11, 1000)).toBe(2);
    expect(platform.marketFee(1, 1000)).toBe(1);
    expect(platform.marketFee(100, 0)).toBe(0);
    expect(platform.marketFee(100, 10_000)).toBe(100);
  });
});
