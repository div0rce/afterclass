// @quad/core — who paid what, and the three jars (docs/HOUSEHOLD.md §6). Pure arithmetic in whole
// cents. Afterclass never moves this money: it keeps the count and nothing more.

/** One cost or payment back: who paid, and what of it is whose. */
export interface Cost {
  readonly paidBy: string;
  readonly shares: readonly { readonly who: string; readonly cents: number }[];
}

export interface Payment {
  readonly from: string;
  readonly to: string;
  readonly cents: number;
}

/** The most one cost or jar may be: $10,000. */
export const MAX_CENTS = 1_000_000;
export const isCents = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= MAX_CENTS;
/** A payment back settles many costs at once, so it may be more than any one of them: as much as the column holds. */
export const isPayback = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2_147_483_647;

/** A cost split as evenly as cents allow: the shares add up to it exactly, and no two differ by more than one. */
export function split(cents: number, people: readonly string[]): { readonly who: string; readonly cents: number }[] {
  const each = Math.floor(cents / people.length);
  const over = cents - each * people.length;
  return [...people].sort().map((who, i) => ({ who, cents: each + (i < over ? 1 : 0) }));
}

/** What each person is owed (over zero) or owes (under zero). It always adds up to nothing. */
export function nets(costs: readonly Cost[]): Map<string, number> {
  const net = new Map<string, number>();
  const add = (who: string, cents: number): void => void net.set(who, (net.get(who) ?? 0) + cents);
  for (const cost of costs) {
    for (const share of cost.shares) {
      add(cost.paidBy, share.cents);
      add(share.who, -share.cents);
    }
  }
  return net;
}

/** Past this many people with something open, the groups are not searched for. A household is at most eight. */
const SEARCHED = 12;

/**
 * The fewest payments that settle everyone up. People who add up to nothing among themselves settle
 * without the rest, and a group of k needs at most k - 1 payments, so the most such groups is the
 * fewest payments.
 */
export function settleUp(net: ReadonlyMap<string, number>): Payment[] {
  const open = [...net].filter(([, cents]) => cents !== 0).sort(([a], [b]) => (a < b ? -1 : 1));
  return groupsOf(open).flatMap(settleGroup);
}

type Open = readonly [who: string, cents: number];

/** As many groups as there are that each add up to nothing. */
function groupsOf(open: readonly Open[]): Open[][] {
  const n = open.length;
  if (n === 0) return [];
  if (n > SEARCHED) return [[...open]];
  const full = (1 << n) - 1;
  const sum = new Array<number>(full + 1).fill(0);
  const best = new Array<number>(full + 1).fill(0);
  const last = new Array<number>(full + 1).fill(-1);
  for (let mask = 1; mask <= full; mask++) {
    for (let i = 0; i < n; i++) {
      if (!(mask & (1 << i))) continue;
      const rest = mask ^ (1 << i);
      sum[mask] = sum[rest]! + open[i]![1];
      if (last[mask] === -1 || best[rest]! > best[mask]!) {
        best[mask] = best[rest]!;
        last[mask] = i;
      }
    }
    if (sum[mask] === 0) best[mask]!++;
  }
  // Take people off one at a time the way the best was reached: a group ends where what is left adds up to nothing.
  const groups: Open[][] = [];
  let group: Open[] = [];
  for (let mask = full; mask !== 0; ) {
    if (sum[mask] === 0 && group.length > 0) {
      groups.push(group);
      group = [];
    }
    group.push(open[last[mask]!]!);
    mask ^= 1 << last[mask]!;
  }
  groups.push(group);
  return groups;
}

function settleGroup(group: readonly Open[]): Payment[] {
  const left = group.map(([who, cents]) => ({ who, cents }));
  const out: Payment[] = [];
  for (;;) {
    // The one who owes most pays the one owed most: each payment closes at least one of the two.
    const from = left.reduce((a, b) => (b.cents < a.cents ? b : a));
    const to = left.reduce((a, b) => (b.cents > a.cents ? b : a));
    const cents = Math.min(-from.cents, to.cents);
    if (cents <= 0) return out;
    out.push({ from: from.who, to: to.who, cents });
    from.cents += cents;
    to.cents -= cents;
  }
}

/** What a month is budgeted for. */
export const JARS = ['food', 'bills', 'fun'] as const;
export type Jar = (typeof JARS)[number];
export const isJar = (value: unknown): value is Jar => typeof value === 'string' && (JARS as readonly string[]).includes(value);

/** How full a jar is, 0 to 1. It empties as the household spends, and an overspent one is empty, not below it. */
export const jarLevel = (budget: number, spent: number): number => (budget <= 0 ? 0 : Math.max(0, Math.min(1, (budget - spent) / budget)));
