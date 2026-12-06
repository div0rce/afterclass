import { defineConfig } from 'vitest/config';

// Integration tests — require the local Docker Compose Postgres (migrated). Run via:
//   docker compose up -d --wait postgres redis
//   pnpm --filter @quad/db db:migrate:deploy   # apply migrations to the test DB
//   DATABASE_URL=postgresql://quad:quad@127.0.0.1:5432/quad_test pnpm --filter api test:integration  # required: the tests empty its tables
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.integration.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
});
