# Quad: Operations & Runbooks

> **Engineering-process doc.** Owns operator procedures, recurring operations, and semester/tenant lifecycle ops. Conforms to `DEPLOYMENT.md`, `SECURITY.md`, `DISASTER_RECOVERY.md`, `MODERATION.md`, `COOLDOWN.md`, `ARCHIVES.md`. Does not rewrite contracts; contradictions → unresolved risks. No code/scripts/configs; no versions; tenant-neutral (Rutgers Quad = tenant #1).

## 1. Purpose & Scope
Operations is how humans (platform operators, tenant admins) run Quad safely and repeatably. **In scope:** runbook categories, operator roles/permissions, emergency controls, scheduled-job ops, maintenance, comms. **Out of scope:** deploy mechanics (`DEPLOYMENT.md`), DR drills (`DISASTER_RECOVERY.md`), moderation rules (`MODERATION.md`).

## 2. Responsibilities vs. Non-Responsibilities
| Operations owns | Doesn't own |
| --- | --- |
| Runbooks + recurring ops + lifecycle ops | Deploy pipeline (`DEPLOYMENT.md`) / RPO-RTO (`DISASTER_RECOVERY.md`) |
| Operator roles/permissions + emergency procedure | Threat model (`SECURITY.md`) / moderation rules (`MODERATION.md`) |

## 3. Principles
- **`OP-DP-1` Scripted/repeatable** where possible, prefer runbooks over ad-hoc.
- **`OP-DP-2` Audited operator actions**: consequential ops are logged (`DC4`).
- **`OP-DP-3` Least privilege**: operators get only what a task needs.
- **`OP-DP-4` No silent production changes**: changes go through config/deploy/migration, not manual DB edits.
- **`OP-DP-5` Tenant-scoped operations**: act within a tenant; cross-tenant only as operator, audited.

## 4. Runbook Categories
Deploy · rollback · incident response · tenant freeze · session revocation · secret rotation · moderation escalation · archive generation · replay asset regeneration · projection rebuild · tenant onboarding · semester rollover. Each runbook states: trigger · preconditions · steps · verification · audit · comms.

## 5. Operator Roles & Permissions
| Role | Scope | Powers |
| --- | --- | --- |
| **Tenant admin** | one tenant | tenant config, canvas lifecycle, roster/roles, emergency freeze (tenant) |
| **Platform operator** | cross-tenant (`B5`) | onboarding, rollover, incident response, infra ops — **least privilege + full audit** |
All elevated actions are audited (`OPS-INV-2`); cross-tenant is operator-only (`OPS-INV-4`).

## 6. Emergency Controls
- **Freeze canvas / tenant-wide placement restrict** (audited), primary incident lever (`MODERATION.md` §19, `COOLDOWN.md` §16); never an individual advantage.
- **Revoke sessions** (targeted/tenant-wide), on compromise/abuse (`AUTHENTICATION.md`).
- **Secret rotation**: on suspected compromise (`DEPLOYMENT.md` §10). The keyring for third-party secrets at rest (`SECRETS_KEYRING`, `SECRETS_ACTIVE_KEY_ID`) rotates by adding a key and making it active, re-encrypting, then dropping the old key (`SECURITY.md` §17a).
- **A leaked event access code**: a moderator revokes it on the event's desk page (`EVENTS.md` §3a). Players already in stay in; nobody new gets in with it.
- **Escalate incident**: route to operator + preserve evidence (`SECURITY.md` §19).

## 7. Scheduled-Job Operations
Operate (monitor/retry/backfill) the background jobs (`BACKEND.md` §15): cooldown recompute, projection jobs, archive/replay generation, analytics/leaderboard/heatmap projections, cleanup/retention. Jobs are idempotent; a failed job is retried/backfilled, not skipped. Job health is on dashboards (`OBSERVABILITY.md`).

### 7a. Operator host jobs
On the operator host (`deploy/host/README.md`) these run as `systemd --user` timers: the health check every minute (restarts a failing service, mails `QUAD_ALERT_TO`), the nightly `pg_dump` at 03:30, the weekly base backup on Sunday at 04:00, and the weekly restore check on Sunday at 04:30. The restore check restores the newest dump into a scratch database and checks that it has the same tables as live (less any a migration newer than the dump added: the deploy takes a dump just before migrating) and no table with more rows than live; a failure mails the operator through the health check's alert. Backups share the production disk (owner decision, 2026-12-06; `DISASTER_RECOVERY.md` §5a). Run the check by hand with `systemctl --user start quad-restore-check`; the restore procedure is `DISASTER_RECOVERY.md` §8a.

## 8. Maintenance Windows
Prefer zero-downtime (expand/contract migrations, rolling deploys, `DEPLOYMENT.md`). When a window is unavoidable, schedule off-peak, announce, and keep the canvas read-only rather than fully down where possible.

## 9. Communication Expectations
Announce launches, incidents (status + ETA), maintenance, and term-close/archive availability to the tenant's students. Incident comms are honest and timely; post-incident reviews are shared internally (`SECURITY.md` §19).

## 9a. Public status page

`status.afterclass.lol` is a Cloudflare Worker (`deploy/status/worker.js`). It runs on Cloudflare, not on the home host, so it still answers when the host, the tunnel or the database is down. Each visit checks, live:
- Afterclass: `https://afterclass.lol/`
- Quad: `https://quad.afterclass.lol/canvas`
- the game server: `https://quad.afterclass.lol/readyz`, the API's readiness check. It answers 503 when the database or Redis is out, since signed-in placements need both. The edge (`deploy/Caddyfile`) sends `/readyz` to the API for this.

Each check comes out up, slow (over 2 s) or down (an error, a 4xx/5xx after redirects are not followed, or no answer in 5 s). Results are cached for 30 seconds, so many visitors produce only one probe. `/json` returns the same results as JSON. The Worker reads no secrets and stores nothing.

To deploy, run `npx wrangler deploy deploy/status/worker.js --name afterclass-status --compatibility-date 2026-12-01 --domain status.afterclass.lol` while logged in to Cloudflare (`npx wrangler login`). That uploads the Worker and attaches the custom domain. `node --test deploy/status/worker.test.mjs` runs in CI's quality job.

## 9b. Ops MCP (read-only growth numbers for a Claude session)

`apps/ops-mcp` is a small MCP server, run over stdio by the operator's Claude Code (or any MCP client). It answers questions about growth and health with the same numbers the staff Growth page shows, and it cannot name a person or change anything.

**Tools.** All read-only.

| Tool | What it returns |
| --- | --- |
| `campuses` | Campus ids and titles, for the `campus` argument. |
| `growth_funnel` | Visits, sign-ups, played once, back on day 1, 7 and 30, and the weekly sign-up cohorts. Arguments: `weeks` (1 to 52, default 12), `campus` (optional). |
| `growth_sources` | The same per acquisition source: `invite`, `utm_source / campaign`, or `direct`. |
| `invite_performance` | Invite link opens, sign-ups through a link, the share who played, day 7 and 30 return for invited and not-invited accounts. |
| `daily_counters` | The day counters, newest first: `visit` by campaign tags, `invite_open` per campus with no code (`links` is how many links the count came from), `share` by the surface a link was shared from. Arguments: `days` (1 to 366, default 14), `campus`, `metric`. |
| `experiments` | The register in `docs/EXPERIMENTS.md`, read from the file each call. Argument: `id` (e.g. `G-02`). |
| `live_health` | `GET /readyz` on the API and the status page's `/json` (§9a), each with its HTTP status, time and JSON body. |

The growth tools call the Growth report's own arithmetic (`growthReport` in `@quad/core`) over the same rows as `GET /api/v1/staff/growth`, so the two never disagree. Every share is `k` of `n` with its 95% range, as `ANALYTICS.md` §13.2 describes.

**Why it cannot name anyone or write.** It connects as `afterclass_ops`, a login role that can `SELECT` from three views and nothing else: `ops_signups`, `ops_daily_counters` and `ops_campuses` (`ANALYTICS.md` §13.4). None of them has an account id, email, handle or invite code, so there is nothing to leak whatever a session asks. The role's sessions are read-only (`default_transaction_read_only`), and a statement stops after 10 seconds. The server itself runs only the fixed queries in `@quad/db` (no SQL tool), checks every argument against a short pattern, and sends a database error to its stderr, never to the client.

**Create the role (once per database, by hand).** `deploy/sql/ops-readonly-role.sql`, run as the database owner after the migration that makes the views. Never in CI or a deploy, and not until the owner decides to give a Claude session these numbers:

```sh
psql "$OWNER_DATABASE_URL" -v ON_ERROR_STOP=1 -f deploy/sql/ops-readonly-role.sql
psql "$OWNER_DATABASE_URL" -c '\password afterclass_ops'   # asks for the password; only its hash is sent
```

Running the script again is safe: it resets the role's settings and grants and leaves the password alone. To take the access away: `REVOKE ALL ON ops_signups, ops_daily_counters, ops_campuses FROM afterclass_ops; ALTER ROLE afterclass_ops NOLOGIN;`.

**Build and run.** `pnpm install --frozen-lockfile`, then `pnpm exec turbo run build --filter=ops-mcp`, which builds `@quad/core` and `@quad/db` first. The server reads:

| Variable | |
| --- | --- |
| `OPS_DATABASE_URL` | Required. The database as `afterclass_ops`. From off the host, through the same tunnel as any other database session. |
| `OPS_READYZ_URL` | Default `https://quad.afterclass.lol/readyz`. |
| `OPS_STATUS_URL` | Default `https://status.afterclass.lol/json`. |
| `OPS_EXPERIMENTS_PATH` | Default `docs/EXPERIMENTS.md` in this checkout. |

**Add it to Claude Code.** Put the entry below in a `.mcp.json` that is not committed (or use `claude mcp add`). The connection string holds a password, so it lives in your shell environment, not in the file: Claude Code expands `${OPS_DATABASE_URL}` when it starts the server.

```json
{
  "mcpServers": {
    "afterclass-ops": {
      "command": "node",
      "args": ["/absolute/path/to/afterclass/apps/ops-mcp/dist/index.js"],
      "env": { "OPS_DATABASE_URL": "${OPS_DATABASE_URL}" }
    }
  }
}
```

Tests: `apps/ops-mcp/src/server.test.ts` (the protocol, argument checks, hidden errors, the register parser, the health probe) and `apps/ops-mcp/src/ops.integration.test.ts` (each tool's numbers against a real database, connected as a role made by the script above; load-test accounts left out; no id, email, handle or code in any output; the role reads the views and no table and cannot write).

## 9c. Afterclass+ and Stripe

Afterclass+ (`PAYMENTS.md`) is on only when the API has all three of `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PRICE_PLUS_MONTHLY`; the API logs which (`Afterclass+ is on (Stripe live mode).` or why it is off). Unset any one and restart to close subscriptions at once: the page says they are not open and every money route answers 503. Existing subscribers keep renewing at Stripe; cancel them in the Stripe Dashboard if that is the intent.

- **Webhook failures.** Stripe retries a failed delivery for up to three days. A 503 from the webhook means Stripe's API did not answer when we read the subscription; nothing to do unless the Dashboard shows the endpoint failing for hours. A 400 means the signing secret is wrong: copy it again from the endpoint's page.
- **A subscriber says Afterclass+ is missing.** Check the subscription in the Stripe Dashboard, then `plus_subscriptions` for their account. If Stripe is right and the row is not, use the Dashboard's *Resend* on the latest `customer.subscription.updated` event: the webhook reads the subscription fresh and fixes the row, and the month's tickets are paid once.
- **Refunds** (`TERMS.md` §6a) are made in the Stripe Dashboard. A refund does not cancel the subscription; cancel it there too when that is the intent. Tickets already paid stay paid (the ledger is append-only); take them back with a staff adjustment only if the refund was for abuse.
- **Account deletion.** Players delete their own account in Settings (`PRIVACY.md` §6); it cancels their subscription with Stripe first, and the timed Afterclass+ pass retries any cancel Stripe did not confirm. For a player who cannot sign in and writes in, confirm the request comes from the account's address, cancel the subscription in the Stripe Dashboard, then run the same deletion (`repo.erasure.erase`) for that account.
- **The store** (`PAYMENTS.md` §11) sells only the products named in `STRIPE_CATALOGUE_PRICES`; the startup log lists them. Remove a key and restart to stop selling one. A player says a purchase is missing: find their row in `catalogue_purchases` (`status`, `session_id`) and use *Resend* on the session's `checkout.session.completed` in the Dashboard; it grants once. Refund a store purchase in full from the Dashboard and the webhook takes back what it granted by itself. A refund or dispute that arrives before the purchase settles is kept in `catalogue_reversals`; the purchase then settles as `revoked` and grants nothing. A log line `paid after its hold ended` names a purchase to refund by hand. To stop all store or Afterclass+ sales without a restart, revoke its money gate in the staff desk (Money gates, `ECONOMY.md` §10); reopening needs evidence and a second admin.

## 9d. UCompute sidecar

UCompute (`UCOMPUTE.md`) runs on the operator host as `quad-ucompute` (`deploy/host/systemd/quad-ucompute.service`), on `127.0.0.1:8192`, started without `--network` or `--serve-peers` so it takes nothing from off the host and forwards nothing to a paired device.

1. Install the pinned Linux daemon tarball from a UCompute release, put the binary at `~/quad/bin/ucompute`, then `UCOMPUTE_HOME=~/quad/ucompute ~/quad/bin/ucompute setup` and `ucompute doctor`.
2. Pull the chat model (`ucompute models pull <id>`), and measure them on this machine with `ucompute bench <id>`: the API gives each call 300 ms, so a model whose p95 is above that will mostly fall back (counted as `timeouts`).
3. Copy the unit to `~/.config/systemd/user/`, then `systemctl --user daemon-reload && systemctl --user enable --now quad-ucompute`.
4. Load the chat model once after each start so the first player does not pay for it: `curl -X POST http://127.0.0.1:8192/api/models/<id>/load`.
5. In `quad.env` set `UCOMPUTE_URL=http://127.0.0.1:8192`, `UCOMPUTE_CHAT_MODEL` (and `UCOMPUTE_API_KEY` if you started it with `--api-key`), then restart `quad-api`. The API logs `UCompute is on (...)` or why it is off.

- **Watch** `ucompute_events_total` on `/metrics`. A rising `timeouts` or `fallbacks` share means names are being decided by the rules alone; that is safe, but the model is too slow or down.
- **Turning it on starts U-01** (`EXPERIMENTS.md`, `UCOMPUTE.md` §2a): from then on half of new usernames and guild names get no automatic check, by design. Record the date in the next Cherry Null review (U-01's read dates count from it) and read it with `node scripts/ucompute/u01-read.mjs --since <that date>` (after `pnpm exec turbo run build --filter=@quad/db`, with `DATABASE_URL` set).
- **Turn it off** by unsetting `UCOMPUTE_URL` and restarting `quad-api`. Stopping `quad-ucompute` alone also works: every call falls back.

## 10. Relationship to Deployment / Security / DR
- **`DEPLOYMENT.md`:** deploy/rollback/migration mechanics the runbooks invoke.
- **`SECURITY.md`:** incident-response levers + audit.
- **`DISASTER_RECOVERY.md`:** restore runbooks + drills.

## 11. Operations Invariants (`OPS-INV-*`)
- **`OPS-INV-1`** Recurring ops are runbook-driven and repeatable.
- **`OPS-INV-2`** Consequential operator actions are audited (`DC4`).
- **`OPS-INV-3`** Operators act under least privilege; no silent production changes (no manual DB edits).
- **`OPS-INV-4`** Operations are tenant-scoped; cross-tenant is operator-only and audited.
- **`OPS-INV-5`** Emergency controls preserve fairness (no individual advantage) and audit.

## 12. Diagrams
```mermaid
flowchart LR
  DET["incident detected (alert)"] --> ASSESS["assess scope/tenant"] --> FRZ["freeze if needed"] --> ACT["revoke/rotate/escalate (audited)"] --> EVID["preserve evidence"] --> PIR["post-incident review"]
```
```mermaid
flowchart LR
  END["term end (schedule)"] --> FREEZE["freeze canvas (no placements)"] --> WIN["moderation-correction window"] --> VER["final verification (dry-run)"] --> ARCH["archive (image/stats/replay sealed)"] --> NEW["create next term canvas"]
```

## 13. Document Control
- **Path:** `docs/OPERATIONS.md` · **Purpose:** runbooks + operator procedures + lifecycle ops.
- **Dependencies:** `DEPLOYMENT`, `SECURITY`, `DISASTER_RECOVERY`, `MODERATION`, `COOLDOWN`, `ARCHIVES`, `AUTHENTICATION`, `OBSERVABILITY`. **Consumed by:** operators, incident response.
- **Acceptance:** ☑ runbook categories ☑ operator roles/permissions ☑ emergency controls ☑ scheduled-job ops ☑ maintenance ☑ comms ☑ rel to DEPLOY/SEC/DR ☑ `OPS-INV-*` ☑ 2 diagrams (incident, rollover) ☑ no code/versions ☑ tenant-neutral.
- **Next:** `docs/DISASTER_RECOVERY.md`.
