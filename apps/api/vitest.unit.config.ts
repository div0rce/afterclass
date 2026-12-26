import { defineConfig } from 'vitest/config';

// Unit tests (no Docker). Runs in `pnpm check`. Integration tests use vitest.integration.config.ts.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: ['node_modules', 'dist', 'src/**/*.integration.test.ts'],
    // Some of these draw or play thousands of cases. GitHub runs every package's tests side by side, about eight times
    // slower than one alone; a test that hangs still stops.
    testTimeout: 30_000,
  },
});
