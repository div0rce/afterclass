#!/usr/bin/env node
// U-01's read (docs/EXPERIMENTS.md, docs/UCOMPUTE.md §2a): the name pre-screen against the human-only
// queue, per arm, and the registered gate applied to it. Read-only.
//
//   pnpm exec turbo run build --filter=@quad/db
//   DATABASE_URL=postgresql://... node scripts/ucompute/u01-read.mjs [--since 2027-01-01] [--tenant <id>]
//
// --since is the day UCompute was turned on in production (the Cherry Null review records it).
import { pathToFileURL } from 'node:url';

export const MIN_SAVED = 300;
export const MIN_UPHELD = 30;
export const MAX_FELL_BACK = 0.1;
export const MAX_DISMISSED_FLAGS = 0.5;
export const MAX_REFUSED = 0.02;

/**
 * The registered gate. `rows` are `experiments.prescreenRead` rows. Returns `met` (true, false, or
 * null when the read is void or underpowered: both count as not met on the last read date) and why.
 */
export function u01Gate(rows) {
  const arm = (name) => rows.find((r) => r.arm === name);
  const pre = arm('prescreen');
  const human = arm('human');
  if (!pre || !human) return { met: null, why: ['an arm has no names yet'] };
  const short = [pre, human].filter((r) => r.saved < MIN_SAVED || r.upheld < MIN_UPHELD).map((r) => `${r.arm}: ${r.saved} saved, ${r.upheld} upheld`);
  if (short.length) return { met: null, why: [`underpowered (needs ${MIN_SAVED} saved and ${MIN_UPHELD} upheld per arm): ${short.join('; ')}`] };
  const fellBack = pre.fellBack / pre.saved;
  if (fellBack > MAX_FELL_BACK) return { met: null, why: [`void: the pre-screen fell back on ${(fellBack * 100).toFixed(1)}% of names (limit ${MAX_FELL_BACK * 100}%), so the arms barely differed`] };
  const why = [];
  if (!(pre.medianHours <= human.medianHours / 2)) why.push(`median ${pre.medianHours} h is not at most half of ${human.medianHours} h`);
  if (pre.wrongApprovals / pre.saved > human.wrongApprovals / human.saved) why.push('more wrong approvals than the human-only arm');
  if (pre.flagged > 0 && pre.dismissedFlags / pre.flagged > MAX_DISMISSED_FLAGS) why.push(`staff dismissed ${pre.dismissedFlags} of ${pre.flagged} flags (limit ${MAX_DISMISSED_FLAGS * 100}%)`);
  if (pre.refused / (pre.saved + pre.refused) > MAX_REFUSED) why.push(`refused ${pre.refused} of ${pre.saved + pre.refused} names (limit ${MAX_REFUSED * 100}%)`);
  return { met: why.length === 0, why };
}

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('Set DATABASE_URL to the database to read.');
    process.exit(1);
  }
  const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const { createPlatformRepository, createPrismaClient } = await import('../../packages/db/dist/index.js');
  const prisma = createPrismaClient({ connectionString });
  try {
    const rows = await createPlatformRepository(prisma).experiments.prescreenRead({
      experiment: 'prescreen-1', since: new Date(arg('--since') ?? 0), now: new Date(), tenantId: arg('--tenant') ?? null,
    });
    console.table(rows);
    const gate = u01Gate(rows);
    console.log(`U-01 ${gate.met === true ? 'met' : gate.met === false ? 'not met' : 'not readable yet'}${gate.why.length ? `: ${gate.why.join('; ')}` : ''}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
