#!/usr/bin/env node
// Rebuild Quad's score tallies (per day and per season) from the event log, which is the source of
// truth. Safe to run at any time and safe to repeat; it only writes rows that are wrong.
//
//   pnpm exec turbo run build --filter=@quad/db
//   DATABASE_URL=postgresql://... node scripts/recount-game-days.mjs
//
// A placement that commits while this runs can leave its day one off; run it again to settle.
import { createPlatformRepository, createPrismaClient } from '../packages/db/dist/index.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error('Set DATABASE_URL to the database to recount.');
  process.exit(1);
}

const prisma = createPrismaClient({ connectionString });
try {
  const fixed = await createPlatformRepository(prisma).scores.recountQuad();
  console.log(`Recounted Quad from the event log: ${fixed.days} day row(s) and ${fixed.seasons} season row(s) corrected.`);
} finally {
  await prisma.$disconnect();
}
