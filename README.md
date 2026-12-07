# Afterclass

Afterclass ([afterclass.lol](https://afterclass.lol)) is a weekly games platform for college students. Every account is a verified student, every game is fair (no pay-to-win), and each campus is a tenant in configuration, not in code. The first game is **Quad**: a shared, campus-wide pixel canvas with one global cooldown that is the same for everyone, archived and replayable when the term ends.

## Repository layout

```text
afterclass/
├── apps/
│   ├── web/        # Next.js client: games, profiles, scoreboards, shop, archives, replay
│   ├── api/        # Fastify server: REST + WebSockets, event store, auth, moderation, payments
│   └── ops-mcp/    # read-only MCP server over the growth views (docs/OPERATIONS.md)
├── packages/       # @quad/* shared code: core contracts, db (Prisma), realtime, render, config, ui, testing, lint and TS configs
├── deploy/         # Caddyfile, home-host release scripts, status page, SQL
├── scripts/        # CI gates (invariants, migrations, copy lint, docs index), e2e, load, DR drill
├── docs/           # product, gameplay, platform, operations, security docs and ADRs; see docs/README.md
├── specs/ · templates/ · process/   # spec conventions, authoring templates, engineering operating model
└── .github/        # CI workflows, CODEOWNERS, PR template
```

Shared contracts live in `@quad/core` and are used by both apps. Pinned tool versions are in [`docs/TECH_BASELINE.md`](docs/TECH_BASELINE.md).

## Run it locally

```bash
nvm use 22                       # Node 22 + pnpm 10
pnpm install --frozen-lockfile
pnpm check                       # lint, typecheck, unit tests, build

docker compose up -d --wait postgres redis   # datastores for integration tests
pnpm --filter api test:integration
```

The full production stack, the home host and Vercel are covered in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) and [`docs/OPERATIONS.md`](docs/OPERATIONS.md); testing in [`docs/TESTING.md`](docs/TESTING.md).

## Docs

[`docs/README.md`](docs/README.md) indexes every doc by area. Architecture decisions are in [`docs/adr/`](docs/adr/); the repository structure is [ADR-0017](docs/adr/0017-repository-structure.md).

Strategy and execution state live in a separate private repository. This repository holds no secrets.

## Contributing, security, licence

- [`CONTRIBUTING.md`](CONTRIBUTING.md): the PR workflow and required checks.
- [`SECURITY.md`](SECURITY.md): report vulnerabilities to hello@afterclass.lol.
- [`LICENSE`](LICENSE): all rights reserved. The code is public to read, not licensed for reuse.
