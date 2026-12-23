#!/usr/bin/env node
// Rebuild Quad's score tallies (per day and per season) from the event log, which is the source of
// truth. Safe to run at any time and safe to repeat; it only writes rows that are wrong.
//
//   pnpm exec turbo run build --filter=@quad/db --filter=@quad/config
//   DATABASE_URL=postgresql://... node scripts/recount-game-days.mjs
//
// Two day tallies are rebuilt: game_days by UTC day and campus_days by each campus's own day
// (docs/LEADERBOARDS.md, Recount).
//
// A placement that commits while this runs can leave its day one off; run it again to settle.
import { listTenants } from '../packages/config/dist/index.js';
import { createPlatformRepository, createPrismaClient } from '../packages/db/dist/index.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('Set DATABASE_URL to the database to recount.');
  process.exit(1);
}

// Every campus in config, on its own clock. One that names none runs on UTC.
const zones = new Map(listTenants().map((t) => [t.id, t.timeZone ?? 'UTC']));
const prisma = createPrismaClient({ connectionString });
try {
  const fixed = await createPlatformRepository(prisma).scores.recountQuad(zones);
  console.log(`Recounted Quad from the event log: ${fixed.days} day row(s) and ${fixed.seasons} season row(s) corrected.`);
} finally {
  await prisma.$disconnect();
}
