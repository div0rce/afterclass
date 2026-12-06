// apps/ops-mcp — entry point. A read-only MCP server over stdio for the operator's Claude sessions
// (docs/OPERATIONS.md §9b). It connects as the ops login role (deploy/sql/ops-readonly-role.sql),
// which can read only the ops_* views, so the database is what keeps it read-only and nameless.
import { fileURLToPath } from 'node:url';
import { createPlatformRepository, createPrismaClient } from '@quad/db';
import { serve } from './server.js';
import { TOOLS } from './tools.js';

const log = (msg: string): void => void process.stderr.write(`[ops-mcp] ${msg}\n`);

const connectionString = process.env['OPS_DATABASE_URL'];
if (!connectionString) {
  log('OPS_DATABASE_URL is not set: point it at the database as the ops login role (docs/OPERATIONS.md §9b)');
  process.exit(1);
}

const prisma = createPrismaClient({ connectionString });
await serve(
  process.stdin,
  process.stdout,
  TOOLS,
  {
    growth: createPlatformRepository(prisma).growth,
    fetch,
    now: () => new Date(),
    experimentsPath: process.env['OPS_EXPERIMENTS_PATH'] ?? fileURLToPath(new URL('../../../docs/EXPERIMENTS.md', import.meta.url)),
    readyzUrl: process.env['OPS_READYZ_URL'] ?? 'https://quad.afterclass.lol/readyz',
    statusUrl: process.env['OPS_STATUS_URL'] ?? 'https://status.afterclass.lol/json',
  },
  log,
);
await prisma.$disconnect();
