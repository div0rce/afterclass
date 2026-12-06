// apps/api — the database the integration tests use. They empty its tables before each test, so
// there is no default: a run with no DATABASE_URL (say a bare `npx vitest run`, which picks up the
// integration files too) stops here instead of wiping whatever local database the default named.
const url = process.env['DATABASE_URL'];
if (!url) {
  throw new Error(
    'Integration tests empty every table of the database they use. Set DATABASE_URL to a database you can lose, ' +
      'e.g. DATABASE_URL=postgresql://quad:quad@127.0.0.1:5432/quad_test (docs/TESTING.md §8a).',
  );
}
export const DATABASE_URL: string = url;
