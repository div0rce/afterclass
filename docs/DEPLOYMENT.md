# Quad: Deployment & Infrastructure

> **This document owns deployment: environment strategy, topology, CI/CD shape, secrets posture, migrations, release/rollback, tenant onboarding, and infrastructure assumptions.** It conforms to all completed docs and does **not** rewrite their contracts.
>
> **Altitude:** topology + strategy. **No** real Dockerfiles/compose/CI/env/IaC/migration files in this doc, those live in the repo (`apps/api/Dockerfile`, `apps/web/Dockerfile`, `docker-compose.prod.yml`, `deploy/Caddyfile`, `.github/workflows/ci.yml`). **No** versions (`TECH_BASELINE.md`). Tenant-neutral (Rutgers Quad = tenant #1). The deployment **provider** is deferred to **`ADR-0010`**.

---

## 1. Purpose & Scope
Define how Quad runs everywhere, from a laptop to production, reproducibly, securely, and rollback-ready, so the architecture's guarantees (fairness, permanence, isolation, performance) hold in the real world. **In scope:** environments, topologies, deployment units, routing, secrets, DB/Redis/object-storage deployment, CI/CD, release/rollback, tenant onboarding, jobs, data protection, DR/perf/security/observability deployment concerns, failure modes, deployment tests, invariants. **Out of scope:** dashboards/alerts (`OBSERVABILITY.md`), runbooks (`OPERATIONS.md`), RPO/RTO + restore drills (`DISASTER_RECOVERY.md`), contract definitions (their docs).

## 2. Responsibilities vs. Non-Responsibilities
| Deployment **owns** | It does **not** own |
| --- | --- |
| Environment/topology/CI-CD/secrets/migration/rollback strategy | Contract definitions (API/WS/DB/auth/tenant/etc.) |
| Infrastructure assumptions + provider-agnostic shape | The chosen provider (`ADR-0010`) |
| Tenant onboarding deployment steps | Dashboards/alerts (`OBSERVABILITY.md`), runbooks (`OPERATIONS.md`) |
| Migration/release safety rules | RPO/RTO + restore drills (`DISASTER_RECOVERY.md`) |

## 3. Deployment Principles
- **`D-DP-1` Reproducible environments**: Docker-first; same image promoted across envs.
- **`D-DP-2` No secrets in the repo**: injected at runtime, rotatable, per-env (`DEPLOY-INV-2`).
- **`D-DP-3` Staging mirrors production shape**: same topology, isolated data/secrets.
- **`D-DP-4` Tenant-neutral deployment**: tenants added by config, never by deploy changes (`DEPLOY-INV-3`).
- **`D-DP-5` Safe migrations**: controlled step, backup-first, expand/contract (`§11`).
- **`D-DP-6` Rollback-ready releases**: app images instantly revertible; data migrations forward-fix (`§16`).
- **`D-DP-7` Observability from day one**: logs/metrics/traces wired before launch.

## 4. Environment Model
| Env | Purpose | Data/secrets |
| --- | --- | --- |
| **Local** | dev on a laptop (Docker-first) | disposable; no real secrets |
| **Test/CI** | automated gates | ephemeral, seeded |
| **Staging** | production-like rehearsal (load/security/migration) | isolated; separate secrets + tenant config |
| **Production** | live Rutgers Quad (+ future tenants) | managed; least-privilege secrets |

## 5. Local Development Topology
`docker compose` brings up: **`apps/web`** (Next.js), **`apps/api`** (Fastify REST+WS+jobs), **Postgres**, **Redis/Valkey**, an **object-storage substitute** (e.g., S3-compatible local), an **email/IdP substitute** (mailcatcher/local provider), and a lightweight **observability substitute**. Gives every engineer/dev identical infra (`ARCHITECTURE.md` §16). No real secrets; `.env` from `.env.example` (Phase 4).

```mermaid
flowchart TB
  subgraph Local["docker compose (local)"]
    WEB["apps/web"] --> API["apps/api (REST/WS/jobs)"]
    API --> PG[("Postgres")]
    API --> RDS[("Redis/Valkey")]
    API --> OBJ[("object-storage substitute")]
    API --> MAIL["email/IdP substitute"]
    API --> OBS["observability substitute"]
  end
```

## 6. Staging Topology
Production-like but fully isolated: separate **tenant config**, **secrets**, datastores, and object storage. Serves as the **migration rehearsal**, **load test**, and **security test** target (`PERFORMANCE.md` `LG-5`, `SECURITY.md` §18). The archive **dry-run gate** (`LG-7`) runs here before any real term close.

**How staging runs today.** There is no staging machine. `deploy/host/staging.sh` runs a staging API on the operator host beside production, reachable on loopback only, and takes it down again when the run is over:

| Part | Staging | Production, untouched |
| --- | --- | --- |
| Database | `quad_staging`, created in production's Postgres with production's credentials (read from `~/quad/quad.env` in a subshell, never printed), migrated with `prisma migrate deploy` and seeded with the `rutgers` tenant and one 256×256 canvas | `quad` |
| Redis | its own `redis-server` on `127.0.0.1:6391`, no persistence. Not a second logical database on production's server: pub/sub ignores the database number, so staging's fan-out would reach production's API | `127.0.0.1:6379`, db 0 |
| API | transient unit `qstaging-api` (`systemd-run --user`) on `127.0.0.1:3021`, built from a `git archive` of the commit under test in `~/quad-staging/app` | `quad-api` on 3001 |
| Hosts | tenant `quad.staging.localhost`, platform `staging.afterclass.localhost` | the public hosts |
| Secrets | a fresh `SYNTHETIC_SIGNIN_SECRET` in `~/quad-staging/staging.env` (mode 600), read only by the staging unit and the load step; deleted by `down` | never set |
| Web, edge, tunnel | none: the socket harness talks to the API directly | as deployed |

Commands, on the host: `staging.sh up` (builds the tree if it has no `dist`, refuses any port in use, creates and seeds the database, starts both units, waits for `/readyz`), `staging.sh status`, `staging.sh load <clients> [rate] [seconds]` (`PERFORMANCE.md` §21a), `staging.sh replay` (the replay check on `quad_staging`, `TESTING.md` §5.1) and `staging.sh down` (stops both units, which empties the staging Redis since it keeps nothing on disk, drops `quad_staging`, deletes the secret). Every command refuses production's ports and the Redis default (`STAGING_API_PORT`, `STAGING_REDIS_PORT` move staging); every step logs production's `/readyz`, load average and free memory to `~/quad-staging/reports/health.log` and stops if production is not ready or the load average stays above the core count; reports stay in `~/quad-staging/reports/`. The source goes over first from a checkout: `git archive <ref> | ssh <host> "rm -rf quad-staging/app && mkdir -p quad-staging/app && tar -x -C quad-staging/app && echo <sha> > quad-staging/app/REVISION"`.

What it does not isolate: Postgres itself (same cluster, same WAL and disk, so staging's writes compete with production's commits) and the machine's CPU and memory. Run it when real traffic is near zero. A staging host of its own, with the shape above, is still the target.

## 6a. The private test site
Staging above is an API for load runs. The private test site is the whole app (web, API, edge, a database and a Redis of its own) on the operator host, opened from a phone through a tunnel of its own, with real sign-in and data that stays. It is where a build is used before it replaces the live site. `deploy/host/testsite.sh` owns it; nothing of it lives under `~/quad`.

| Part | Test site | Production, untouched |
| --- | --- | --- |
| Files | `~/afterclass-test` (mode 700): the tree, the release, `test.env`, the data | `~/quad`, read for its programs (`bin/`, `env/bin/`) and compared against, never written |
| Database | its own Postgres server on `127.0.0.1:5442`, its own data directory, user and password; database `afterclass_test`, empty until someone signs in. No archive, and a commit does not wait for the disk | `127.0.0.1:5432`, WAL archived |
| Redis | its own server on `127.0.0.1:6392`, append-only, 96 MB at most, never evicting | `127.0.0.1:6379` |
| API, web, edge | `actest-api` on 3031, `actest-web` on 3032, `actest-edge` on 8098, loopback only | 3001, 3002, 8088 |
| Hosts | a root host of its own and `quad.<root>` under it, the same shape as production. The root is a domain of its own: Cloudflare's free certificate covers a domain and one name below it, so a root under the production domain would leave the game host without a certificate, and would share the production domain's cookies | the public hosts |
| Tunnel | its own tunnel and credentials (`~/afterclass-test/tunnel/`), DNS names created without overwriting any that exist | `quad-tunnel`, its token and its routes |
| Who gets in | one person. A Cloudflare Access application covers both hosts, and the tunnel itself checks the Access sign-in on every request (`originRequest.access.required`), so removing or misnaming the application closes the site instead of opening it. `open` asks both hosts as a stranger and stops the tunnel again unless each answers with the sign-in page | everyone |
| Mail | production's sender, limited by `AFTERCLASS_MAIL_ONLY_TO` to the one address given at setup: the API sends nobody else anything (§10). Without that setting naming an address, no command starts the site, however the mail key is given | every player |
| Start over | `AFTERCLASS_TEST_SITE=1` (setup writes it; `up` adds it to an older site) puts a **Start over** key at the top of Settings: it deletes the player's own account and clears the browser, so the app opens as it does for a new player. The API ignores the setting unless `AFTERCLASS_MAIL_ONLY_TO` names an address, so it stays off on a site that mails its players (`apps/api/src/platform/test-site.ts`) | never set |
| Payments, texts | none: no Stripe and no Telnyx key. A live Stripe key (`sk_live_`, `rk_live_`) or any Telnyx key in `test.env` stops every command. Test-mode Stripe keys are allowed | live |
| Edge | sends to the test API and web ports only (`QUAD_API_UPSTREAM`, `QUAD_WEB_UPSTREAM`; any other value stops every command), with a Caddy admin socket of its own under `run/` | `quad-edge`, Caddy's default admin address |
| Secrets | generated at setup. A value that equals production's, the mail key aside, stops every command | `~/quad/quad.env` |
| Priority | every unit runs at `Nice=10` with idle disk priority, a memory ceiling, and first in line when the kernel must free memory. Builds run at the lowest CPU and disk priority, one task at a time | default |

Commands, on the host: `check` (read-only: programs present, production ready, load, memory, free disk, how long a durable write takes, ports free), `setup <root host> <owner's email>` (the address must be one the campus signs in with, and the root may not be production's host, sit under it or hold it), `take <commit>`, `build`, `up`, `status`, `staff <username>`, `demo [--friend <username>] [prompts.json ...]`, `tunnel-login`, `tunnel-create`, `access <team> <aud tag>`, `open`, `close`, `down`, `destroy --yes`. The header of the script has the one line that sends a committed tree. `build` refuses, every time, with less memory available than the build wants or with under 15% of the disk free. `build`, `up` and `open` log production's `/readyz`, the load, free memory and free disk to `~/afterclass-test/run/health.log` before and after, and stop if production is not ready or the load stays above the core count.

**An update that may hold unmerged work.** A migration not yet on `main` can get a new number before it lands, and the test database has it applied under the old one. So between `take` and `build` run `deploy/host/testsite-before-update.sh` (`take` puts it in `~/afterclass-test/bin`): it saves the test database to `~/afterclass-test/dumps` (the newest ten stay), reads the whole copy back, and gives a migration whose text is unchanged its new number in the test database's list. It stops, changing nothing, when an applied migration was edited or is missing from the tree, or when the address is not the test database. After a stop, don't build: put back a copy from before that migration, or take another tree. `bash deploy/host/testsite-before-update.test.sh` walks each case on a throwaway Postgres (CI runs it).

**Made-up players.** An empty campus shows nothing of what the app does, so `demo` puts 16 made-up players and a front desk on the test site: a character each, crews, friends, rooms with things in them, today's daily played, quick matches, an RPS tournament played out and one to join, a hunt, a season of drops, a cup and a heart on the canvas (`scripts/demo-campus.mjs`). Give it prompt drafts (the files the daily's staff page takes) and they go into the test bank, approved by the made-up desk: a trial on this site, and no word on whether they may run on the live one. With `--friend` four of the players ask that account to be friends. Run it again any day: what is there stays, what a run that stopped halfway left out is added, and a new day's daily, the week's hunt, a cup and a tournament to join are made when the last ones are over.

It changes no other account: a real player's pixels, crew and profile stay as they are, and only `--friend` writes to one (four friend requests). Two things a real player may notice are the game itself: a quick match hand they left waiting meets a made-up player's, and the daily's crowd includes them. To be able to take it all out again, copy the data first: `testsite.sh down`, `cp -a ~/afterclass-test/data ~/afterclass-test/data-before-demo`, `testsite.sh up`, then `testsite.sh open` if the tunnel was open. To go back, `down`, put the copy in the place of `data`, and `up`: everything since the copy is gone, a real player's own days included.

It does everything over the API as a player would. That needs mailed sign-in tokens, which the test site never logs and only ever sends to its owner, so `demo` starts a second API for as long as it runs: on `127.0.0.1:3033`, on the test database, with no mail provider, answering the made-up addresses only (each starts with `demo-`), and writing their tokens to a file only this user can read, which is deleted when it ends. The settings in `test.env` are not touched, and `demo` checks them first, like every other command. None of it can run against the live site: the script talks to this machine only, and only to an API whose log says it may write to the made-up addresses and no others.

It steps aside by itself. `actest-watch.timer` runs `testsite.sh watch` every two minutes: when production fails `/readyz` twice running, under 200 MB of memory is available, or under 12% of the disk is free, the test site stops a build or a `demo` that is running (each runs in a session of its own, and the timer starts with a build) and all its units, writes why to `run/stepped-aside`, and stays down until someone runs `up`.

What it needs, measured on the tree of 2026-12-23: about 1.5 GB of disk (1.0 GB of `node_modules`, 0.25 GB for the release; `check` wants 6 GB free and 15% of the disk free afterwards), about 2 GB of memory at the peak of the web build, and about 0.5 GB to run when idle. What it does not isolate: the machine. Its build and its database share production's disk, CPU and memory at lower priority, and the disk priority only holds under a scheduler that honours it. Build when real traffic is near zero.

The owner's part, once: a domain for it on Cloudflare; approving `tunnel-login`'s link in a browser; and an Access application for `<root>` and `*.<root>` whose only policy allows their own address, from which `access` takes the team name and the application's audience tag. Neither is a secret. `bash deploy/host/testsite.test.sh` runs the refusals, the wall and stepping aside against stand-ins (CI runs it).

## 7. Production Topology
| Component | Role |
| --- | --- |
| **Web hosting** | serves `apps/web` (SSR shell + static) behind CDN |
| **API hosting** | horizontally-scaled `apps/api` instances behind a WS-capable load balancer |
| **Managed Postgres** | event log + projections (+ read replicas for queries) |
| **Managed Redis/Valkey** | cooldown, pub/sub fan-out, presence, sessions |
| **Object storage + CDN** | archive artifacts, replay assets, final images |
| **Email/IdP provider** | verification (MVP) / SSO (future), per tenant |
| **Logging/metrics/tracing** | telemetry sink (`DC5`, no `DC3`) |
| **CI/CD** | build → scan → migrate → deploy → smoke → promote |

```mermaid
flowchart TB
  CDN["CDN"] --> WEBH["web hosting (apps/web)"]
  LB["WS-capable load balancer + tenant routing"] --> API1["apps/api #1..N"]
  WEBH --> LB
  API1 --> PG[("managed Postgres (+replicas)")]
  API1 --> RDS[("managed Redis/Valkey")]
  API1 --> OBJ[("object storage")] --> CDN
  API1 --> IDP["email/IdP provider"]
  API1 --> OBS["logging/metrics/tracing"]
  RDS -. pub/sub fan-out .- API1
```

## 8. Application Deployment Units
- **`apps/web`**: stateless web tier; **no direct DB access** (`DEPLOY-INV-6`); talks to `apps/api`.
- **`apps/api`**: stateless server tier; REST + WS; scales horizontally.
- **Background jobs/workers**: cooldown recompute, projection jobs, archive/replay generation, cleanup (`§18`); deployable **in-api or as a separate worker** (topology deferred); must be **idempotent**.
- **Migration runner**: a **separate, controlled one-shot step** in the pipeline, **not** app boot (`§11`, `DEPLOY-INV-4`).

## 9. Networking & Routing
- **Host/subdomain tenant routing**: the edge maps Host → tenant (`MULTI_TENANCY.md` §6); **unknown host → no tenant context** (platform landing / reject; `DEPLOY-INV-10`, `TENANT-INV-1`).
- **Platform root host**: `AFTERCLASS_PLATFORM_HOST` (e.g. `afterclass.lol`) is not a tenant; `apps/web` serves the Afterclass homepage there and redirects every other path to `/`. Route it to the same edge as the game hosts (one tunnel public hostname per host). The homepage reads only the game registry and never calls the API, so tenant isolation is untouched (`MULTI_TENANCY.md` §12a).
- **Custom-domain future path**: config maps a custom domain → tenant; TLS provisioning per domain (deferred).
- **TLS everywhere**: HTTPS + **WSS**; the LB must support **WS upgrade** + long-lived connections.
- **Single-host live deploy** (`docker-compose.prod.yml`): set `QUAD_SITE_ADDRESS` to the public host(s) and publish the edge on 80/443 (`EDGE_PORT=80`, `EDGE_TLS_PORT=443`); Caddy then obtains and renews the TLS certificate itself. Set the same host in `QUAD_TENANT_HOSTS` (`rutgers=<host>`), and the sign-in mail settings (`EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM`, `WEB_BASE_URL=https://<host>`). With `QUAD_SITE_ADDRESS` unset the edge serves plain HTTP on :80 (local and CI).
- **Behind a Cloudflare Tunnel** (no open ports; e.g. an operator-owned machine): run with `--profile tunnel` and `CLOUDFLARE_TUNNEL_TOKEN`, route the tunnel's public hostname to `http://edge:80`, keep `QUAD_SITE_ADDRESS=:80` (Cloudflare terminates HTTPS), bind `EDGE_PORT=127.0.0.1:8088`, and set `QUAD_EDGE_TRUSTED_PROXIES=private_ranges`. Caddy takes the rightmost untrusted `X-Forwarded-For` entry as the client and forwards only that address, so a client-supplied entry can't bypass the per-IP rate limit.
- **Without containers** (an operator-owned Linux host, no root): Postgres and Redis from conda-forge, Node 22, the `pnpm deploy` trees, Caddy and cloudflared run as `systemd --user` units with lingering enabled; see `deploy/host/README.md`. Releases are scripted there: `deploy/host/ship.sh` sends a committed tree, and `release.sh` builds it, proves it on spare ports, switches, and can roll back. The same `deploy/Caddyfile` serves it with `QUAD_API_UPSTREAM`/`QUAD_WEB_UPSTREAM` pointing at loopback ports. Backups: continuous WAL archiving (`archive_timeout = 60`, so about a minute of loss at most) with weekly base backups for point-in-time recovery, plus nightly `pg_dump`. Every backup stays on the production disk by the owner's decision of 2026-12-06 (`DISASTER_RECOVERY.md` §5a), and a weekly restore check proves the newest dump restores (§8a).
- **Vercel (evaluated, not used):** Nothing in this repository deploys to Vercel, and no workflow deploys anywhere: a merge to `main` changes no running site (`scripts/ci-workflow.test.mjs`). An old workflow sent every push to a public copy there; it is removed, and its Vercel project is paused with sign-in required on every address. Vercel Functions support WebSockets (Node `ws`; Fluid compute) as of October 2026, so the API could move there later. Constraints: each socket is pinned to one instance and closes at the function's maximum duration (300 s on Hobby, 800 s on Pro), so clients reconnect every few minutes (snapshot-on-reconnect already handles this); cross-instance fan-out needs Redis pub/sub (Quad already uses `RedisBus`); open sockets bill as function time. Fastify isn't a documented entrypoint, so the API would need an `http.createServer` + `ws` adapter. Postgres and Redis would move to managed providers. Worth revisiting if the operator host becomes a reliability bottleneck.
- **API/web routing**: web behind CDN; api behind the WS-capable LB; WS connections are stateless re: routing (snapshot-on-reconnect tolerates re-routing, `WEBSOCKETS.md` §12), so strict sticky sessions are not required for correctness (affinity is a nicety).

## 10. Secrets & Environment Variables
**No real values in the repo**, only a documented `.env.example` (Phase 4). Categories (illustrative; not values):

| Category | Examples |
| --- | --- |
| Auth/session | session signing secret, `@auth/core` secret, CSRF secret |
| Database | Postgres URL/credentials (+ replica URL) |
| Redis | Redis/Valkey URL/credentials |
| Object storage | bucket + access credentials |
| Email/IdP | provider API key / SSO client secret (per tenant) |
| Observability | telemetry ingest tokens |

**`AFTERCLASS_HASH_SECRET`** (API only; 32 characters or more, e.g. `openssl rand -hex 32`) keys the hash that school requests are stored under and signs their unsubscribe links (`MULTI_TENANCY.md` §14a). It is the one exception to rotation: **set it once and keep it**. Changing it makes every earlier address hash unmatchable, so a student could be counted twice and old unsubscribe links stop working. It also keys every NFC drop tag (`DROPS.md` §8): changing it changes each tag's keys, and every tag already written stops working until it is written again. Without it a production API still starts, logs a warning, and answers `503` to new school requests; searching and the counts keep working. Back it up with the other secrets.

**`AFTERCLASS_MAIL_ONLY_TO`** (API only, **the private test site only**, §6a) lists the addresses a deployment may write to, comma-separated. Set, mail for anyone else never reaches the provider: a sign-in link for another address fails the way a missing provider does, so the page says no link was sent, and any other mail is dropped and logged with the recipient masked. Unset or empty, there is no limit. Set to something that names no address (a typo, a missing `@`), it closes mail: nobody is sent anything. Never set it on production: every player's sign-in would stop.

**`SYNTHETIC_SIGNIN_SECRET`** (API only, **staging only**; 32 characters or more) turns on load-test sign-in for the socket load harness (`TESTING.md` §8b, `PERFORMANCE.md` §21a). Never set it on production: production hosts refuse load-test sign-in whatever it says, but an unset secret is the first line. Set it for a load run and unset it afterwards; the API logs a warning while it is on.

**`SECRETS_KEYRING`** and **`SECRETS_ACTIVE_KEY_ID`** (API only) encrypt third-party secrets stored in the database (`SECURITY.md` §17a). The ring is a comma-separated list of `<keyId>:<key>`, each key 32 random bytes in base64 (`openssl rand -base64 32`), each id 1 to 32 of `A-Z a-z 0-9 _ -`. The active id must be in the ring. Unset, nothing can be encrypted, so no shop can connect its register (`SPONSORS.md` §19); set but malformed, the API refuses to start. To rotate: generate a key, put it first in the ring with the old ones after it, make it active, deploy, re-encrypt stored values (`rotate`), then drop the old key in a later deploy. Never remove a key while a stored value still names it: that value can no longer be read. Back the keys up with the other secrets; a lost key loses every value written with it.

**`SQUARE_APP_ID`**, **`SQUARE_APP_SECRET`** and **`SQUARE_ENVIRONMENT`** (API only; `production` or `sandbox`) are our app at Square, which lets a shop connect its register (`SPONSORS.md` §19). The app needs one redirect address, `https://<platform host>/api/v1/partners/register/callback`, and does not have to be listed in Square's marketplace. All three and the keyring above are needed; missing any, the button is not offered and the API says why at start. Never use a production app id with a test deployment.

**`WEATHER`** (API) is the weather over a dorm room (`ROOM.md` §2b). Leave it empty: the API then reads the campus's public weather station (`api.weather.gov`, outbound HTTPS, no key, nothing about players sent). `clear`, `cloud`, `rain` or `snow` holds one weather, for tests and screenshots. If the host cannot reach the service the sky is clear.

**`AFTERCLASS_WEEK1_AT`** (web and API) is the launch time, Week 01 of the release schedule (ISO 8601, e.g. `2027-01-26T22:00:00Z`). **Leave it empty until launch is chosen**: unset, empty or invalid all mean "launch not set" (an invalid value is logged once at start), and the site then shows no release dates, no countdown and no "Out now", and sends no release alerts (ADR-0018 §2.7). There is no default date.

**`QUAD_PLACE_BATCH`** (API; `on` or `off`, default `off`) turns on group commit for placements (ADR-0019, `PERFORMANCE.md` §21c). Its bounds: `QUAD_PLACE_BATCH_WINDOW_MS` (0–50, default 2: how long an idle canvas waits for company), `QUAD_PLACE_BATCH_MAX` (1–256, default 64 per transaction), `QUAD_PLACE_QUEUE_MAX` (at least the batch size, at most 10,000, default 512 waiting per canvas per process) and `QUAD_PLACE_QUEUE_TIMEOUT_MS` (100–10,000, default 2000). A full queue or a placement that waited too long answers 503 with `Retry-After: 1`. Any invalid value stops the API at boot, naming the variable. On staging, `QUAD_PLACE_BATCH=on deploy/host/staging.sh up` passes every `QUAD_PLACE_*` variable through.

**Rotation posture:** every other secret is rotatable without data loss (session-signing rotation supported); **per-env separation** (no prod secrets in dev). Secrets injected at runtime via a secrets manager (provider deferred).

## 11. Database Deployment
- **Managed Postgres** expected (`TECH_BASELINE.md`).
- **Migrations** run as a controlled pipeline step (`§14`), **ordered**, with a **backup before migration**.
- **Expand/contract (parallel-change):** additive/backward-compatible migrations deploy **before** the app; destructive "contract" steps run only after the app no longer needs the old shape, enabling zero-downtime and safe app rollback.
- **Rollback posture:** schema rollback is limited (forward-fix preferred, `§16`); the **event log is append-only**: no destructive migration on it.
- **Partitioning/cold-archive:** archived canvas partitions become immutable/cold (`DATABASE.md` §14).

## 12. Redis/Valkey Deployment
- Holds **cooldown state, WS pub/sub, presence, sessions** (`DATABASE.md` §16).
- **Eviction policy:** cooldown (and session) keys must **not** be evicted improperly (early eviction = unfair early placement / forced logout), configure a policy that protects them (`COOL-INV-12`).
- **Fail-closed implication:** Redis unavailable → placements reject; viewing continues (`COOL-INV-9`); no durable data lost (`DEPLOY-INV-7`).
- **Topology/sharding** (single vs cluster; Redis vs Valkey image/license) deferred to `ADR-0010`/`TECH_BASELINE.md`.

## 13. Object Storage & CDN
- Stores **archive artifacts, replay assets, final images** (`ARCHIVES.md`).
- **Access control:** scoped buckets; **signed/controlled URLs**; public archive visibility follows the tenant flag (`MULTI_TENANCY.md` §17), never world-open by default.
- **No `DC3` in artifacts** (`DEPLOY-INV-8`); CDN caches immutable artifacts (`PERFORMANCE.md` B14).

## 14. CI/CD Pipeline
```mermaid
flowchart LR
  I["install"] --> L["lint"] --> TC["typecheck"] --> UT["unit tests"]
  UT --> IT["integration tests (PG+Redis)"] --> B["build images"]
  B --> SC["security: dep + secret scan"] --> MC["migration check (dry-run)"]
  MC --> DS["deploy staging"] --> SM["smoke tests"] --> PROMO["promote production"]
  PROMO --> PSM["prod smoke tests"]
```
All gates must pass before deploy; staging smoke before prod promote (`DEPLOY-INV-11`). Turbo's task graph keeps gates fast (`ARCHITECTURE.md`).

## 15. Release Strategy
- **Small releases** (one milestone / PR-sized).
- **Migration ordering:** **migration-before-app** for additive/expand changes (safe, backward-compatible); **contract** migrations only after the app stops using the old shape.
- **Feature flags** (incl. per-tenant flags, `MULTI_TENANCY.md` §17) to decouple deploy from release.
- **Canary/gradual rollout** if the provider supports it (deferred).
- **Setting the launch** (ADR-0018 §2.7): the home host's `~/quad/quad.env` once carried a placeholder `AFTERCLASS_WEEK1_AT=2026-12-01T22:00Z`. With the code that has no default date, the operator blanks that line (`AFTERCLASS_WEEK1_AT=`), restarts web and API (`systemctl --user restart quad-web quad-api`), and checks the homepage shows "Early access" and "Week 2"…"Week 6" with no dates. On launch day: set the real time, restart both, and the dates and alerts start.
- **Smoke tests** after each deploy; **rollback triggers** = failed smoke / error-rate or latency breach (approaching `PERFORMANCE.md` blocking thresholds) / security alarm.

## 16. Rollback Strategy
- **App rollback:** revert to the previous image instantly (stateless tiers make this safe).
- **Migration rollback:** schema rollback is **limited**; with expand/contract, app rollback is safe because the schema stayed backward-compatible. **Data migrations are forward-fix** (don't auto-reverse destructive data changes).
- **Archive/replay artifacts:** immutable; a bad artifact is replaced by regeneration (`ARCHIVES.md`), not rolled back in place.
- **Session/secrets:** if a secret rotation breaks auth, roll forward to a corrected secret; sessions are revocable/re-establishable (`AUTHENTICATION.md`).

## 17. Tenant Deployment / Onboarding
1. Add **tenant config** (`@quad/config`) + Postgres tenant record (`MULTI_TENANCY.md` §14).
2. Configure **host/subdomain** (+ TLS) and routing.
3. Configure **allowed email domains / auth provider**.
4. Assign the **first tenant admin** (audited).
5. Check **launch gates** (`LAUNCH_PLAN.md` `LG-*`) before activating the canvas.
All config + data, **no code change, no redeploy of the platform** (`DEPLOY-INV-3`).

```mermaid
flowchart LR
  CFG["add tenant config + DB record"] --> HOST["configure host/subdomain + TLS"]
  HOST --> AUTH["configure domains/auth provider"]
  AUTH --> ADMIN["assign tenant admin (audited)"]
  ADMIN --> GATES["check launch gates (LG-*)"] --> GO["activate"]
```

## 18. Operational Jobs
Deployed as idempotent, scheduled/triggered work (`BACKEND.md` §15): **cooldown recompute**, **projection jobs**, **archive generation**, **replay asset generation**, **analytics/leaderboard/heatmap projections**, **cleanup/retention** (ephemeral Redis, telemetry/retention). Each tenant-aware; topology (in-api vs worker) deferred. Scheduling/runbooks → `OPERATIONS.md`.

## 19. Data Protection
- **Encryption in transit** (TLS) everywhere; **encryption at rest** for sensitive data (`DC3`) via managed datastores.
- **Backups** of Postgres (esp. the event log, highest priority) + object storage durability.
- **Audit-log protection**: append-only, access-controlled, retained (`MODERATION.md`/`SECURITY.md`).
- **`DC3` handling**: minimized, encrypted, never in logs/artifacts; **object-storage visibility** controlled.

## 20. Disaster-Recovery Relationship
Deployment provides backups + restore *capability*; **RPO/RTO targets, restore drills, and event-log integrity verification** are owned by `DISASTER_RECOVERY.md` (drill is a launch gate, `LG-8`). The event log is the crown-jewel restore target; projections are rebuildable (`EVENT_SOURCING.md` §14).

## 21. Performance Deployment Considerations
Horizontal **API scaling**; **WS scaling** via many instances + Redis pub/sub (**fan-out latency** is the scaling watch-item); **Postgres connection limits** managed via pooling (`TECH_BASELINE.md`); **CDN/cache** for immutable archive assets; deploy must meet `PERFORMANCE.md` load tiers (`LG-5`).

## 22. Security Deployment Considerations
**Secret scanning + dependency (SCA) scanning** in CI; **origin allowlists** for WS; **secure session-cookie config** (httpOnly/Secure/SameSite, host-only per tenant); **network isolation** of datastores (`B7`); **least-privilege service accounts** for each component; no component has broader access than it needs (`SECURITY.md` §15/§17).

## 23. Observability Deployment Considerations
Wire **logs, metrics, traces, request/correlation ids** from day one (`SECURITY.md` §16); ship `DC5` only (no `DC3`). Dashboards/alerts detail → `OBSERVABILITY.md`.

## 24. Failure Modes
| Failure | Handling |
| --- | --- |
| Failed deploy | gates block; auto-halt; previous image stays live |
| Failed migration | backup-first; halt release; forward-fix (no destructive auto-rollback) |
| Redis unavailable | placements fail-closed; viewing continues; recover |
| Postgres unavailable | degrade reads from cache where safe; restore (DR) |
| Object storage unavailable | archives/replay degrade; live canvas unaffected |
| Bad tenant config | validated at load; reject/alert; don't activate |
| Bad secret rotation | roll forward to corrected secret; sessions re-establish |
| WS routing broken | clients reconnect/resnapshot; fix LB/upgrade config |
| Archive job failure | retry; dry-run gate prevents term-close surprises (`LG-7`) |

## 25. Deployment Testing Expectations
(Strategy → `TESTING.md`.) Local boot test · CI-green gate · **migration dry-run** · **staging smoke** · **production smoke** · **rollback drill** · tenant-routing test (incl. unknown-host) · object-storage access/visibility test · secret-scanning test · **Redis eviction-policy check** (cooldown keys protected).

## 26. Deployment Invariants (`DEPLOY-INV-*`)
- **`DEPLOY-INV-1`** Environments are reproducible (Docker-first; staging mirrors prod shape).
- **`DEPLOY-INV-2`** No secrets in the repo; injected at runtime; rotatable; per-env separation.
- **`DEPLOY-INV-3`** Deployment is tenant-neutral; tenants are added by config, not platform redeploys.
- **`DEPLOY-INV-4`** Migrations run as a controlled step (not app boot), backup-first, expand/contract.
- **`DEPLOY-INV-5`** Releases are rollback-ready (app images instantly revertible); data migrations are forward-fix.
- **`DEPLOY-INV-6`** Only `apps/api` touches datastores; `apps/web` has no direct DB access.
- **`DEPLOY-INV-7`** Redis is ephemeral coordination; cooldown/session keys protected from eviction; Redis loss → fail-closed, no data loss.
- **`DEPLOY-INV-8`** Object-storage artifacts contain no `DC3`; access is scoped/controlled.
- **`DEPLOY-INV-9`** TLS in transit; encryption at rest for sensitive data; audit log protected.
- **`DEPLOY-INV-10`** Unknown host → no default tenant (reject/landing).
- **`DEPLOY-INV-11`** CI gates (lint/typecheck/test/build/scan/migration-check) pass before deploy; staging smoke before prod promote.

## 27. Diagrams
- **Local topology**: §5. **Staging/production topology**, §7. **CI/CD pipeline**, §14. **Tenant onboarding**, §17.
### 27.1 Migration / release / rollback flow
```mermaid
flowchart LR
  BK["backup DB"] --> EXP["apply expand (additive) migration"]
  EXP --> DEPLOY["deploy app (reads/writes new+old)"]
  DEPLOY --> SMOKE{"smoke ok?"}
  SMOKE -- yes --> CON["later: contract migration (drop old)"]
  SMOKE -- no --> RB["rollback app image (schema still compatible)"]
  RB --> FIX["forward-fix"]
```

## 28. Decisions Deferred to Deeper Docs / ADRs
| Decision | Owner |
| --- | --- |
| **Deployment provider/target** | **`ADR-0010`** |
| Concrete secrets manager | `ADR-0010`/impl |
| Redis topology/sharding (+ Redis vs Valkey) | `ADR-0010`/`TECH_BASELINE.md` |
| CDN / object-storage provider | `ADR-0010` |
| RPO/RTO + restore drills | `DISASTER_RECOVERY.md` |
| Observability platform | `OBSERVABILITY.md` |
| Migration tooling specifics | implementation (Prisma migrate) |
| Canary/gradual rollout mechanism | `ADR-0010`/impl |
| Background-job topology (in-api vs worker) | `OPERATIONS.md`/impl |

## 29. Document Control
- **Path:** `docs/DEPLOYMENT.md`
- **Purpose:** Quad's deployment topology, environment/CI-CD/secrets/migration/release/rollback strategy, and infra assumptions.
- **Dependencies:** `ARCHITECTURE`, `TECH_BASELINE`, `SYSTEM_CONTEXT`, `BACKEND`, `DATABASE`, `MULTI_TENANCY`, `SECURITY`, `PERFORMANCE`, `COOLDOWN`, `WEBSOCKETS`, `ARCHIVES`. **Consumed by:** `OPERATIONS.md`, `OBSERVABILITY.md`, `DISASTER_RECOVERY.md`, `MILESTONES.md`, `ADR-0010`, Phase-4 root config scaffolding.
- **Acceptance checklist:** ☑ all 29 parts ☑ principles ☑ env model ☑ local/staging/prod topologies ☑ deployment units (web no DB access) ☑ routing (host/subdomain, TLS/WSS, unknown-host) ☑ secrets posture (no values, categories, rotation) ☑ DB (expand/contract, backup-first) ☑ Redis (eviction protection, fail-closed) ☑ object storage/CDN (no `DC3`, controlled URLs) ☑ CI/CD pipeline ☑ release + rollback (forward-fix) ☑ tenant onboarding (config, no redeploy) ☑ jobs ☑ data protection ☑ DR/perf/security/observability deployment concerns ☑ failure modes ☑ deployment tests ☑ `DEPLOY-INV-1…11` ☑ 5 Mermaid diagrams ☑ no real config files ☑ no contracts rewritten ☑ versions referenced not declared ☑ tenant-neutral.
- **Open questions:** see §28 (`ADR-0010` provider, secrets manager, Redis topology, CDN, RPO/RTO).
- **Next recommended:** `docs/ENGINEERING_WORKFLOW.md` (how the team works in this repo, playbooks, stop conditions, drift control, the operating model for engineering implementation).
