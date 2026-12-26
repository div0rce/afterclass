// @quad/core — a shop's monthly proof (ADR-0041, docs/SPONSORS.md §16): what a shop is told came of being
// in the game, once the visits and deals nobody honest made are taken out. The rules are FIRST's
// (div0rce/first, `first-integrity`): plain rules anyone can read, evidence that is missing is never
// evidence of cheating, and how good a number looks never argues a flagged one back in. Pure.

/** Something one account did at a shop: claimed its drop, took its deal, or activated that deal (as often as the shop allows). */
export const PROOF_ACTS = ['visit', 'took', 'activated'] as const;
export type ProofActKind = (typeof PROOF_ACTS)[number];

export interface ProofAct {
  readonly kind: ProofActKind;
  readonly sponsorId: string;
  /** The campus of the drop or placement; '' for one shown at every campus. */
  readonly tenantId: string;
  /** The drop or the placement. */
  readonly ref: string;
  readonly userId: string;
  readonly at: Date;
  /** A visit to a tap tag or a rotating code: it cannot be made from a photo. */
  readonly tapped: boolean;
  /** A visit by an account that had already claimed another drop of the same shop. */
  readonly repeat: boolean;
  /** The account works the desk at a campus. */
  readonly staff: boolean;
  readonly banned: boolean;
  /** Equal for two accounts of one mailbox. Null: not known, which says nothing. */
  readonly person: string | null;
  readonly inviterId: string | null;
  /** The account played something more than an hour before or after this. */
  readonly played: boolean;
}

/** Why an act is not counted. Each act has one reason: the first here that fits. */
export const SET_ASIDE = ['staff', 'banned', 'twin', 'two_places', 'farm'] as const;
export type SetAside = (typeof SET_ASIDE)[number];
export const SET_ASIDE_SAYS: Readonly<Record<SetAside, string>> = {
  staff: 'Staff accounts',
  banned: 'Banned accounts',
  twin: 'A second account of the same person',
  two_places: 'At two shops in the same minute',
  farm: 'Accounts made only to scan',
};

/** One account at two shops closer together than this did not walk there. */
export const TWO_PLACES_MS = 60_000;
/** This many accounts of one inviter, at one drop or offer within FARM_MS, that never play: a farm. */
export const FARM_MIN = 4;
export const FARM_MS = 30 * 60_000;

const byTime = (a: ProofAct, b: ProofAct): number => a.at.getTime() - b.at.getTime() || (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0) || (a.ref < b.ref ? -1 : a.ref > b.ref ? 1 : 0);

/** One account's deal from one offer: taken once, activated any number of times. */
const dealOf = (a: ProofAct): string => `${a.ref}|${a.userId}`;

/**
 * Why each act is set aside, by its place in `acts`; an act with no entry counts. It is read over every
 * shop at once, because one account at two counters only shows across shops. The answer does not depend
 * on the order the acts came in.
 */
export function setAside(acts: readonly ProofAct[]): Map<ProofAct, SetAside> {
  const out = new Map<ProofAct, SetAside>();
  const mark = (act: ProofAct, why: SetAside): void => {
    const had = out.get(act);
    if (had === undefined || SET_ASIDE.indexOf(why) < SET_ASIDE.indexOf(had)) out.set(act, why);
  };
  const ordered = [...acts].sort(byTime);
  const groups = (key: (a: ProofAct) => string | null): ProofAct[][] => {
    const map = new Map<string, ProofAct[]>();
    for (const a of ordered) {
      const k = key(a);
      if (k !== null) map.set(k, [...(map.get(k) ?? []), a]);
    }
    return [...map.values()];
  };

  for (const a of ordered) {
    if (a.staff) mark(a, 'staff');
    if (a.banned) mark(a, 'banned');
  }
  // One person, two accounts, the same thing: the first counts.
  for (const same of groups((a) => (a.person === null ? null : `${a.kind}|${a.ref}|${a.person}`))) {
    for (const a of same.slice(1)) if (a.userId !== (same[0] as ProofAct).userId) mark(a, 'twin');
  }
  // The first of the two counters counts. A tap is made at the counter, so it is never the one set aside.
  for (const mine of groups((a) => (a.kind === 'visit' ? a.userId : null))) {
    for (const a of mine) {
      if (a.tapped) continue;
      if (mine.some((b) => b.sponsorId !== a.sponsorId && Math.abs(a.at.getTime() - b.at.getTime()) < TWO_PLACES_MS && (b.tapped || byTime(b, a) < 0))) mark(a, 'two_places');
    }
  }
  // Accounts, not acts: two friends who each use a deal twice are two.
  for (const ring of groups((a) => (a.inviterId === null || a.played ? null : `${a.kind}|${a.ref}|${a.inviterId}`))) {
    for (let from = 0; from + FARM_MIN <= ring.length; from += 1) {
      const start = (ring[from] as ProofAct).at.getTime();
      const wave = ring.slice(from).filter((a) => a.at.getTime() - start <= FARM_MS);
      if (new Set(wave.map((a) => a.userId)).size >= FARM_MIN) for (const a of wave) mark(a, 'farm');
    }
  }
  // A deal taken by a farm is not a customer's whenever it is activated: nobody at the shop confirms one.
  const farmed = new Set(ordered.filter((a) => a.kind === 'took' && out.get(a) === 'farm').map(dealOf));
  for (const a of ordered) if (a.kind === 'activated' && farmed.has(dealOf(a))) mark(a, 'farm');
  return out;
}

/** One shop's counters for one month at one campus, as counted when they happened. */
export interface ProofCounts {
  readonly sponsorId: string;
  readonly tenantId: string;
  readonly views: number;
  readonly clicks: number;
  readonly claimed: number;
  readonly redeemed: number;
  readonly visits: number;
  readonly repeats: number;
}

/** A shop's month, kept as it was told. Counts are after the set aside ones are taken out. */
export interface ProofNumbers extends ProofCounts {
  /** Of the visits, the ones made at the counter for certain: a tap tag or a rotating code. */
  readonly tapped: number;
  readonly setAside: Readonly<Partial<Record<SetAside, number>>>;
}

/**
 * The month's proof for every shop that has a count. `acts` are the month's, every shop's. `others` are
 * acts of other months at the same drops and offers (a farm that took its deals then, a person whose first
 * account came then): judged with the rest, never counted. A count can
 * be more than the acts behind it (an account deleted since takes its rows with it, and it did visit);
 * so what was set aside is taken off the count, and the count is never rebuilt from the acts.
 */
export function monthProof(counts: readonly ProofCounts[], acts: readonly ProofAct[], others: readonly ProofAct[] = []): ProofNumbers[] {
  const aside = setAside([...acts, ...others]);
  return counts.map((c) => {
    const own = acts.filter((a) => a.sponsorId === c.sponsorId && a.tenantId === c.tenantId);
    const off = own.filter((a) => aside.has(a));
    const less = (n: number, kind: ProofActKind, repeat = false): number => Math.max(0, n - off.filter((a) => a.kind === kind && (!repeat || a.repeat)).length);
    const why: Partial<Record<SetAside, number>> = {};
    // A deal taken and activated five times is one deal set aside, not six, also when it was taken in another month.
    const deals = new Set<string>();
    for (const reason of SET_ASIDE) {
      const acts = off.filter((a) => aside.get(a) === reason);
      const fresh = new Set(acts.filter((a) => a.kind !== 'visit').map(dealOf).filter((d) => !deals.has(d)));
      for (const d of fresh) deals.add(d);
      const n = acts.filter((a) => a.kind === 'visit').length + fresh.size;
      if (n > 0) why[reason] = n;
    }
    const visits = less(c.visits, 'visit');
    return {
      ...c, claimed: less(c.claimed, 'took'), redeemed: less(c.redeemed, 'activated'), visits, repeats: Math.min(visits, less(c.repeats, 'visit', true)),
      tapped: Math.min(visits, own.filter((a) => a.kind === 'visit' && a.tapped && !aside.has(a)).length), setAside: why,
    };
  });
}

/** How many days into the next month a month is settled: late counts are in, and who only came once is known. */
export const PROOF_SETTLE_DAYS = 4;
/** How many past months the pass looks back for. Deals are kept longer than this, so each can still be read. */
export const PROOF_BACK_MONTHS = 3;

/** The months (YYYY-MM) that are over and settled at `now`, oldest first, going back PROOF_BACK_MONTHS. */
export function settledMonths(now: Date): string[] {
  const settled = new Date(now.getTime() - (PROOF_SETTLE_DAYS - 1) * 86_400_000);
  return Array.from({ length: PROOF_BACK_MONTHS }, (_, i) => new Date(Date.UTC(settled.getUTCFullYear(), settled.getUTCMonth() - (PROOF_BACK_MONTHS - i), 1)).toISOString().slice(0, 7));
}

/** The first day of the month after `month` (YYYY-MM), as YYYY-MM-DD. */
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
}

/** What the shop's own page shows of its last settled month. No reasons, no accounts: counts. */
export interface ShopProof {
  readonly month: string;
  readonly views: number;
  readonly claimed: number;
  readonly redeemed: number;
  readonly visits: number;
}

/** One row of the staff read: GET /api/v1/staff/sponsor-proof. */
export interface StaffProof extends ShopProof {
  readonly sponsor: { readonly id: string; readonly name: string };
  readonly campus: string | null;
  readonly clicks: number;
  readonly repeats: number;
  readonly tapped: number;
  readonly setAside: ReadonlyArray<{ readonly why: SetAside; readonly n: number }>;
  readonly says: string;
}
export interface StaffProofResponse {
  readonly proofs: readonly StaffProof[];
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (month: string): string => MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
const many = (n: number, one: string, more: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : more}`;

/** The month in words, for staff to send as it is. Only counts on record: no dollars, because nobody measures the sale. */
export function proofSays(shop: string, p: Omit<ProofNumbers, 'sponsorId' | 'tenantId'> & { readonly month: string }): string {
  const got: string[] = [];
  // "Activated", never "used" or "sold": nobody at the counter confirms it (SPONSORS.md §9.1).
  if (p.redeemed > 0) got.push(`your deal was activated ${many(p.redeemed, 'time', 'times')}`);
  if (p.claimed > 0) got.push(`${many(p.claimed, 'student', 'students')} took your deal`);
  if (p.visits > 0) got.push(`${many(p.visits, 'visit', 'visits')} to scan your item${p.repeats > 0 ? `, ${p.repeats.toLocaleString('en-US')} by someone who had been before` : ''}`);
  if (p.views > 0) got.push(`${many(p.views, 'time', 'times')} your card was shown${p.clicks > 0 ? ` and ${p.clicks.toLocaleString('en-US')} tapped` : ''}`);
  const off = Object.values(p.setAside).reduce((n, v) => n + v, 0);
  return `${shop}, ${monthName(p.month)} ${p.month.slice(0, 4)}: ${got.length > 0 ? got.join('; ') : 'nothing to report'}.${off > 0 ? ` We left out ${off.toLocaleString('en-US')} that did not look like real customers.` : ''}`;
}
