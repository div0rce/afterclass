// Sentinel's triage (docs/SENTINEL.md): the pure policy in @quad/core, S-01's split, and the synthetic
// labelled sample (docs/SENTINEL.md §5). The sample is synthetic and every rate in it is an assumption, so
// it grades the plumbing and the arithmetic (E0), not whether Sentinel helps real staff: that is S-01.
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { NAME_RULES, rejectName } from '@quad/config';

const { triage, sentinelArm, SENTINEL_REPORTS, seeded } = platform;
type Evidence = platform.SentinelEvidence;

const NONE: Evidence = { rule: null, ucompute: null, reports: ['r1'], upheld: [] };

describe('the triage policy', () => {
  it('clears a report with nothing behind it but itself', () => {
    expect(triage(NONE)).toEqual({ verdict: 'clear', why: [] });
    expect(triage({ ...NONE, reports: ['r1', 'r2'] }).verdict).toBe('clear');
  });

  it('flags on a broken name rule, a pre-screen flag, enough open reports or an upheld earlier one, and says which', () => {
    expect(triage({ ...NONE, rule: { id: 'blocked', version: 'names@x' } })).toEqual({ verdict: 'flag', why: ['The current name breaks the blocked name rule.'] });
    expect(triage({ ...NONE, ucompute: { suggestion: 's1', category: 'spam', version: 'prescreen@x' } }).why).toEqual(['The automatic name check flagged it (spam).']);
    const many = Array.from({ length: SENTINEL_REPORTS }, (_, i) => `r${i}`);
    expect(triage({ ...NONE, reports: many }).why).toEqual([`${SENTINEL_REPORTS} open reports about it.`]);
    expect(triage({ ...NONE, upheld: ['u1', 'u2'] }).why).toEqual(['Staff upheld 2 earlier reports about it.']);
    expect(triage({ rule: { id: 'reserved', version: 'v' }, ucompute: { suggestion: 's', category: 'other', version: 'v' }, reports: many, upheld: ['u'] }).why).toHaveLength(4);
  });
});

describe("S-01's split", () => {
  it('is fixed per report and about half and half', () => {
    const ids = Array.from({ length: 4000 }, (_, i) => `report-${i}`);
    const shown = ids.filter((id) => sentinelArm(id) === 'shown').length;
    expect(shown / ids.length).toBeGreaterThan(0.47);
    expect(shown / ids.length).toBeLessThan(0.53);
    expect(ids.map((id) => sentinelArm(id))).toEqual(ids.map((id) => sentinelArm(id)));
    expect(sentinelArm('any', 100)).toBe('held');
    expect(sentinelArm('any', 0)).toBe('shown');
  });
});

// ---- The synthetic labelled sample ---------------------------------------------------------------------

/** The assumptions, stated once. Change one and the result changes: that is the point of writing them down. */
const ASSUME = {
  seed: 18001,
  items: 600,
  /** What reaches the queue: harmless names (some reported by a pile-on), bad names the rules miss, and names a later rule change now catches. */
  mix: { clean: 0.6, piledOn: 0.05, subtle: 0.3, staleRule: 0.05 },
  /** The pre-screen's flag rate on bad and on harmless names. */
  ucompute: { recall: 0.6, falseFlag: 0.05 },
  /**
   * Of names a current rule catches, the share that really break the rules: a blocked fragment also catches
   * harmless names. Added after review (PR #165): before it, every caught name was labelled as breaking the
   * rules by the same rule the triage flags on, so the flag was right on them by construction.
   */
  rulePrecision: 0.7,
  /** Chance an earlier report about the same thing was upheld. */
  upheld: { bad: 0.15, fine: 0.02 },
  /** A reviewer alone is right this often, on any item. */
  reviewer: 0.8,
  /** Shown a flag, the reviewer follows it this often, and otherwise judges alone. Shown a clear, they judge alone. */
  follow: 0.5,
} as const;

interface Item {
  readonly label: 'breaks' | 'fine';
  readonly evidence: Evidence;
  /** The reviewer's two draws, shared by both arms so the arms differ only by the flag. */
  readonly right: boolean;
  readonly follows: boolean;
}

const SYLLABLES = ['mo', 'ka', 'ri', 'tu', 'ne', 'lo', 'sa', 'vi', 'ba', 'de'];

function labelledSample(follow: number = ASSUME.follow, reviewer: number = ASSUME.reviewer): Item[] {
  const rand = seeded(ASSUME.seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)] as T;
  const name = (): string => {
    for (;;) {
      const n = Array.from({ length: 3 }, () => pick(SYLLABLES)).join('') + String(Math.floor(rand() * 100));
      if (rejectName(n) === null) return n;
    }
  };
  const extra = (n: number, p: number): number => Array.from({ length: n }, () => rand() < p).filter(Boolean).length;
  const items: Item[] = [];
  for (let i = 0; i < ASSUME.items; i++) {
    const u = rand();
    const kind = u < ASSUME.mix.clean ? 'clean' : u < ASSUME.mix.clean + ASSUME.mix.piledOn ? 'piledOn' : u < 1 - ASSUME.mix.staleRule ? 'subtle' : 'staleRule';
    const label = kind === 'clean' || kind === 'piledOn' ? 'fine' : kind === 'staleRule' && rand() >= ASSUME.rulePrecision ? 'fine' : 'breaks';
    // A stale-rule name was saved before the fragment joined the list; the current rules catch it.
    const current = kind === 'staleRule' ? `x${pick(NAME_RULES.blocked)}${Math.floor(rand() * 10)}` : name();
    const reporters = 1 + (kind === 'piledOn' ? 2 + extra(1, 0.5) : label === 'breaks' ? extra(3, 0.4) : extra(1, 0.05));
    const flagged = rand() < (label === 'breaks' ? ASSUME.ucompute.recall : ASSUME.ucompute.falseFlag);
    const upheld = rand() < (label === 'breaks' ? ASSUME.upheld.bad : ASSUME.upheld.fine);
    const rule = rejectName(current);
    items.push({
      label,
      evidence: {
        rule: rule ? { id: rule, version: 'names@sample' } : null,
        ucompute: flagged ? { suggestion: `s${i}`, category: 'other', version: 'prescreen@sample' } : null,
        reports: Array.from({ length: reporters }, (_, k) => `r${i}-${k}`),
        upheld: upheld ? [`u${i}`] : [],
      },
      right: rand() < reviewer,
      follows: rand() < follow,
    });
  }
  return items;
}

/** Staff agreement with the label, alone and with Sentinel's flag shown, and Sentinel's own precision and recall. */
function agreement(items: readonly Item[], policy: (e: Evidence) => platform.SentinelVerdict = (e) => triage(e).verdict) {
  let alone = 0;
  let withFlag = 0;
  let flagged = 0;
  let flaggedBad = 0;
  const bad = items.filter((x) => x.label === 'breaks').length;
  for (const x of items) {
    const own = x.right ? x.label : x.label === 'breaks' ? 'fine' : 'breaks';
    const verdict = policy(x.evidence);
    const assisted = verdict === 'flag' && x.follows ? 'breaks' : own;
    alone += own === x.label ? 1 : 0;
    withFlag += assisted === x.label ? 1 : 0;
    if (verdict === 'flag') {
      flagged += 1;
      flaggedBad += x.label === 'breaks' ? 1 : 0;
    }
  }
  return { n: items.length, alone, withFlag, flagged, flaggedBad, bad };
}

describe('the synthetic labelled sample (E0)', () => {
  it('is deterministic', () => {
    expect(labelledSample()).toEqual(labelledSample());
  });

  it('does not label by the evidence the triage reads: some names a rule catches are fine', () => {
    const caught = labelledSample().filter((x) => x.evidence.rule !== null);
    expect(caught.length).toBeGreaterThan(0);
    expect(caught.some((x) => x.label === 'fine')).toBe(true);
    expect(caught.some((x) => x.label === 'breaks')).toBe(true);
  });

  // Pinned so docs/SENTINEL.md §5 cannot drift from the code. Counts of 600 items.
  it('at the assumptions as first written, staff with Sentinel flags do not beat staff alone: the flags are no more precise than the reviewer', () => {
    const read = agreement(labelledSample());
    console.log('sentinel sample, reviewer 0.8, follow 0.5:', read);
    expect(read).toEqual(PINNED.base);
    expect(read.withFlag).toBeLessThanOrEqual(read.alone + 1);
  });

  it('a reviewer who follows flags 90% of the time moves toward the flags\' precision, here below their own', () => {
    const read = agreement(labelledSample(0.9));
    console.log('sentinel sample, reviewer 0.8, follow 0.9:', read);
    expect(read).toEqual(PINNED.overTrust);
  });

  it('a less accurate reviewer (70%) gains from the same flags', () => {
    const read = agreement(labelledSample(ASSUME.follow, 0.7));
    console.log('sentinel sample, reviewer 0.7, follow 0.5:', read);
    expect(read).toEqual(PINNED.weaker);
    expect(read.withFlag).toBeGreaterThan(read.alone);
  });

  it('can fail: a policy that flags everything makes staff agree less than alone', () => {
    const read = agreement(labelledSample(), () => 'flag');
    console.log('sentinel sample, flag everything:', read);
    expect(read.withFlag).toBeLessThan(read.alone);
  });
});

const PINNED = {
  base: { n: 600, alone: 476, withFlag: 476, flagged: 219, flaggedBad: 160, bad: 197 },
  overTrust: { n: 600, alone: 476, withFlag: 469, flagged: 219, flaggedBad: 160, bad: 197 },
  weaker: { n: 600, alone: 413, withFlag: 426, flagged: 219, flaggedBad: 160, bad: 197 },
};
