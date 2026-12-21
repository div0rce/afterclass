<p align="center"><img src="docs/readme/banner.svg" alt="Afterclass" width="100%"></p>

A weekly games platform for college students: verified school accounts, no pay-to-win, and each campus is a tenant in configuration, not in code. The first game is **Quad**, a shared campus-wide pixel canvas with one cooldown that is the same for everyone. Site: [afterclass.lol](https://afterclass.lol).

**The hard part.** Many players write to one canvas at once, and every client has to converge on the same picture. Each placement is appended to an event log and applied to the live projection in a single Postgres transaction, then fanned out over WebSockets through Redis pub/sub. Because the log is the source of truth, a finished canvas can be archived and replayed move by move, and moderation is a compensating event, never a delete.

## How it works

<p align="center"><img src="docs/readme/how-it-works.svg" alt="Animated diagram, step by step: 1. You tap a cell and pick a color. 2. The API checks your cooldown. Same for everyone. 3. One transaction: append the event, update the canvas. 4. Redis fans it out. Every screen on campus updates. 5. It&#x27;s all events, so a canvas replays move by move. 6. Playing earns tickets. No cash value, just cosmetics." width="720"></p>

## Highlights

- **Event-sourced real-time API.** Fastify 5 REST + WebSockets over a Postgres 17 event store with projections; Redis 8 for cooldown checks, pub/sub fan-out, and presence.
- **Multi-tenant by configuration.** A campus is an entry in `@quad/config`, resolved by host. There is no default tenant, and cross-tenant requests return 404.
- **About 1,400 test cases in 136 test files.** Unit tests, integration tests against real Postgres and Redis, and Playwright browser suites.
- **5 CI jobs gate every merge**, including a job that builds the production Docker images and runs browser E2E against them. The quality job also runs a differential replay check: 20,000 seeded command streams through the real rules and an independent reference model, with a shrinker that reduces any mismatch to a minimal case.
- **17 architecture decision records** in [`docs/adr/`](docs/adr/).

<p align="center"><img src="docs/evidence/quad-mobile/after-desktop.png" alt="Quad, the shared campus pixel canvas, on a laptop" width="70%"> <img src="docs/evidence/quad-mobile/after-phone-placed.png" alt="Quad on a phone right after placing a pixel" width="24%"></p>

<p align="center"><sub>Quad on a laptop and a phone, on a local stack with test accounts. Not live traffic.</sub></p>

## Architecture

```mermaid
flowchart LR
  WEB["apps/web<br/>Next.js 16 client<br/>canvas renderer (@quad/render)"]
  API["apps/api<br/>Fastify 5<br/>REST + WebSockets"]
  PG[("Postgres 17<br/>event log + projections")]
  REDIS[("Redis 8<br/>cooldown, pub/sub, presence")]
  CORE["@quad/core<br/>shared contracts and game rules"]
  CFG["@quad/config<br/>tenants"]

  WEB -- "REST commands" --> API
  API -- "WebSocket deltas" --> WEB
  API -- "append event + update projection<br/>(one transaction)" --> PG
  API -- "cooldown check, publish" --> REDIS
  REDIS -- "fan-out to API instances" --> API
  WEB -.-> CORE
  API -.-> CORE
  WEB -.-> CFG
  API -.-> CFG
```

The client holds no authoritative state: cooldown, identity, and placement validity are decided on the server. The canvas renders outside React state, with dirty-region updates coalesced per animation frame. Details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), [`docs/EVENT_SOURCING.md`](docs/EVENT_SOURCING.md), [`docs/WEBSOCKETS.md`](docs/WEBSOCKETS.md), [`docs/MULTI_TENANCY.md`](docs/MULTI_TENANCY.md).

## Quick start

Requires Node 22, pnpm 10, and Docker.

```bash
nvm use 22
pnpm install --frozen-lockfile
pnpm check                       # lint, typecheck, unit tests, build
pnpm check:replay                # differential replay check, 20,000 seeds

# integration tests against real Postgres and Redis (they empty the database they run on)
docker compose up -d --wait postgres redis
export DATABASE_URL=postgresql://quad:quad@localhost:5432/quad REDIS_URL=redis://localhost:6379
pnpm --filter @quad/db run db:migrate:deploy
pnpm test:integration
```

The full production stack, the home host, and Vercel are covered in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) and [`docs/OPERATIONS.md`](docs/OPERATIONS.md); testing in [`docs/TESTING.md`](docs/TESTING.md).

## Status

Early stage. The site is deployed at afterclass.lol with Quad as the first game. This repository records no user or traffic numbers, and the closed pilot and soft launch described in [`docs/LAUNCH_PLAN.md`](docs/LAUNCH_PLAN.md) are not recorded here as completed. The latency figures in [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md) are budgets to validate, not measurements; a socket load harness exists (`pnpm load:sockets`) but no result from it is committed, and the CI load gate only exercises the dependency-free liveness path. Solo project.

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

## Docs

[`docs/README.md`](docs/README.md) indexes every doc by area. Architecture decisions are in [`docs/adr/`](docs/adr/); the repository structure is [ADR-0017](docs/adr/0017-repository-structure.md).

Strategy and execution state live in a separate private repository. This repository holds no secrets.

## Contributing, security, licence

- [`CONTRIBUTING.md`](CONTRIBUTING.md): the PR workflow and required checks.
- [`SECURITY.md`](SECURITY.md): report vulnerabilities to hello@afterclass.lol.
- [`LICENSE`](LICENSE): all rights reserved. The code is public to read, not licensed for reuse.

---

Built by Moustafa Nasr · [github.com/div0rce](https://github.com/div0rce) · [linkedin.com/in/mn801](https://www.linkedin.com/in/mn801)
