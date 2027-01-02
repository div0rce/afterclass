# Working in this repository

Short rules for anyone, person or agent, changing Afterclass. The long versions are linked; when this file and a doc disagree, the doc wins and this file gets fixed.

## What this is

Afterclass is a campus arcade: one account, a new game every week. Quad (a shared pixel canvas) is the first game. One Next.js app serves two kinds of host: the platform root (Afterclass) and a game host per campus (Quad). The repository is public.

- `apps/api`: Fastify API. `apps/web`: Next.js app (`src/proxy.ts` is the middleware). `apps/ios`: the iPhone shell ([IOS.md](docs/IOS.md)). `packages/core`: shared rules and contracts. `packages/db`: Prisma and Postgres. `packages/config`: hosts and tenants.
- The docs in `docs/` are the source of truth ([index](docs/README.md)). Read the owning doc before changing a feature, and change it in the same PR.

## Before you write code

1. Find the owning doc: [FRONTEND.md](docs/FRONTEND.md) for pages, [API.md](docs/API.md) for routes, [SECURITY.md](docs/SECURITY.md), [PAYMENTS.md](docs/PAYMENTS.md), [TESTING.md](docs/TESTING.md).
2. A page or anything a player sees follows [DESIGN.md](docs/DESIGN.md): art first, few words, the Afterclass look, every state designed.
3. A thing the product will not do is in [NON_GOALS.md](docs/NON_GOALS.md). Changing one takes an ADR in `docs/adr/`.

## Rules that are never bent

- No secrets, credentials or production data anywhere in the repository, including tests, logs and snapshots.
- The server decides. A page never trusts its own state for a price, a balance, a role or a result; every write is checked again in the API and has a rate limit ([SECURITY.md](docs/SECURITY.md) §15a).
- Page scripts run only with the per-response nonce ([SECURITY.md](docs/SECURITY.md) §15b). No inline handlers, no third-party script tags.
- Money follows ADR-0015: real numbers only, no fake scarcity, no paid chance, easy cancel, labeled ads. `pnpm check:copy` reads player-facing copy for it.
- Payments are decided by Stripe webhooks, never by a redirect or the browser ([PAYMENTS.md](docs/PAYMENTS.md)).
- No hardcoded campus. No person's real name in the product.
- Commits and PR text carry no tool or authorship attribution and no co-author trailers ([CONTRIBUTING.md](CONTRIBUTING.md)).
- Never skip, disable or weaken a test or a check to get green.
- **Regression tests for everything.** No change lands without a test that would fail if the change were undone or broken later: a bug fix ships with the test that would have caught the bug; a new or changed screen is covered by the look check; a new journey is walked by a browser suite; a new email is in the email catalogue. "It looked right when I ran it" is not a test. If something cannot be tested, say so in the PR and say what was checked by hand.

## How a change lands

1. Branch from `main`. One thing per branch.
2. Write the tests [TESTING.md](docs/TESTING.md) asks for, the regression test first. Update the docs in the same PR.
3. Run what you touched, then the gates:
   - `pnpm check` (lint, typecheck, unit tests, build)
   - `pnpm --filter api test:integration` when the database or realtime path changed (needs Postgres and Redis)
   - `pnpm check:meta`, `check:null`, `check:copy`, `check:docs-index`, `check:migrations`, `check:invariants`
   - the browser suites when a page changed: `pnpm test:e2e:platform`, `pnpm test:e2e:quad`, `pnpm test:e2e:layout` (the header of each script has the stack recipe)
   - `pnpm test:look` when anything a player sees changed, an email included ([TESTING.md](docs/TESTING.md) §5.3)
4. Open a PR from the template with the commands you ran and their real results. Squash merge once `verify` is green and the branch is up to date.
5. Merging does not deploy. A deploy is a separate, deliberate step ([DEPLOYMENT.md](docs/DEPLOYMENT.md)).

## Things that bite

- **Every screen is compared with `main` on every PR** (the look check, `pnpm test:look`). A screen that changes without a file in `look/changes/` naming it fails the PR; so does an email whose picture a mail app cannot fetch. Meant the change? Add `look/changes/<short-name>.txt` (a `#` line saying why, then the page paths). Did not mean it? That is the regression: fix it. Anything on a page that moves by itself gets `data-look="live"`. Empty pages prove little: give your feature a step in `scripts/look/seed.mjs`, and a flow in `scripts/look/flows.mjs` for screens behind a tap.
- **Stylesheets are global.** Every sheet a player has loaded stays on the page. Give a new sheet its own class prefix; `apps/web/src/stylesheets.test.ts` fails when two sheets style one class.
- **A new page is walked for fit and photographed the day it is added.** A path with a `[part]` needs an entry in `PARTS` in `scripts/e2e-layout.mjs`. Art meant to bleed opts out with `data-layout="free"`.
- **A new page, route module, env var or metadata route** must be named in `docs/meta/surfaces.json` or the latest review in `docs/meta/null/`; `pnpm check:meta` and `check:null` say which.
- **A new page needs a way in.** One row in `scripts/ways-in.mjs`: the page its key stands on, what is pressed, and the line that draws it, on the site and in the iPhone app where that page is Swift. `ways-in.test.ts` fails without it and writes `docs/WAYS_IN.md` (run it with `-u`). A game with a page also hangs from the arcade in `ways-back.ts` and `arcadeHolds`.
- **Migrations are additive** and checked by `pnpm check:migrations`. Number a new one after the newest on `main`, and renumber it if `main` gains one first.
- **Two hosts, one app.** Anything that builds an address reads the host it was asked on and trusts it only if it is a host we serve (`isTrustedHost`).
- **A local Redis started from the repo root** writes `dump.rdb` there. It is ignored; never commit it (`apps/api/src/repo-tree.test.ts` fails if one is tracked).

## Reporting

Say what you ran and what it printed. If a step was skipped or failed, say so. Never report a result that was not run.
