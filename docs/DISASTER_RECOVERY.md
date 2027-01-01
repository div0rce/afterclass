# Quad: Disaster Recovery

> **Engineering-process doc.** Owns backups, restore drills, RPO/RTO posture, and event-log integrity during recovery. Conforms to `DATABASE.md`, `EVENT_SOURCING.md`, `DEPLOYMENT.md`, `SECURITY.md`, `ARCHIVES.md`, `OPERATIONS.md`. Does not rewrite contracts; contradictions → unresolved risks. No code/configs; no versions; tenant-neutral (Rutgers Quad = tenant #1).

## 1. Purpose & Scope
DR ensures Quad's **permanence promise survives disasters** (`PRIN-PERMANENCE`). **In scope:** data priority, backup/restore strategy, RPO/RTO ownership, drills, disaster scenarios. **Out of scope:** deploy mechanics (`DEPLOYMENT.md`), runbook execution (`OPERATIONS.md`), storage schema (`DATABASE.md`).

## 2. Responsibilities vs. Non-Responsibilities
| DR owns | Doesn't own |
| --- | --- |
| Backup/restore strategy + drills + RPO/RTO posture | Deploy pipeline (`DEPLOYMENT.md`) / runbook ops (`OPERATIONS.md`) |
| Data priority + event-log integrity in recovery | Storage design (`DATABASE.md`) / event semantics (`EVENT_SOURCING.md`) |

## 3. Principles
- **`DR-DP-1` The event log is the crown jewel**: highest backup priority; its integrity is paramount.
- **`DR-DP-2` Projections are rebuildable**: derivable from the log, so they need less stringent RPO (but are still backed up for speed).
- **`DR-DP-3` Restore drills required**: a backup is unproven until a restore succeeds (`LG-8`).
- **`DR-DP-4` Backups are useless unless tested**: drills are scheduled, not theoretical.
- **`DR-DP-5` Preserve audit history**: `DC4` audit is restored intact.

## 4. Data Priority Order
1. **Event log** (truth) → 2. **Audit log** (`DC4`) → 3. **Tenants/users/memberships** → 4. **Current projections** → 5. **Archive artifacts** (object storage) → 6. **Derived analytics** (rebuildable, lowest priority).

## 5. Backup Strategy
- **Postgres:** regular backups + point-in-time recovery; the event-log + audit are the priority targets; tenant-scoped integrity preserved.
- **Object storage:** durable storage + versioning for archive artifacts.
- **Configs:** tenant config (`@quad/config`) versioned in repo/IaC.
- **Secrets:** **metadata/rotation posture only**: secrets live in the secrets manager (`DEPLOYMENT.md`), never in backups in plaintext; DR documents how to re-provision, not the secrets themselves.

## 5a. Where the backups live today (operator host)
Production runs on one home machine (`deploy/host/README.md`). Its 2 TB hard drive holds Ubuntu on one partition; the rest of that drive and the machine's NVMe drive are BitLocker-encrypted Windows that Ubuntu does not use. **Every backup is on the same disk as the production database:** the nightly `pg_dump` files (`~/quad/backups`, 14 days), the weekly base backups (`~/quad/base`, newest 2) and the WAL archive (`~/quad/wal`, each finished segment gzipped by the health check). One thing leaves the machine: the encrypted copy on the operator's Mac described below. That one disk filling is itself an outage: on 2026-12-11 the uncompressed WAL archive (118 GB in 11 days) filled it and Postgres stopped for about 17 hours. The health check now compresses the archive and emails below 10% free (`deploy/host/README.md`).

**Owner decision, 2026-12-31:** a small encrypted copy of the newest nightly dump is also kept on the operator's Mac, every couple of days. It replaces the decision of 2026-12-06 to keep backups on that disk only. The table is about the backups on the host itself.

| Protects against | Does not protect against |
| --- | --- |
| A bad deploy or a bad migration (`release.sh` takes a dump right before every migration) | The disk failing: production and every backup go together |
| A data mistake (a wrong delete or update): restore a dump, or recover to a point in time from the base backup + WAL | Theft of the machine, fire, flood or a power surge that destroys it |
| Corruption that a restore exposes: the weekly restore check (§8a) restores the newest dump and compares it with live | Anything that wipes or encrypts the whole Ubuntu partition (ransomware, a mistaken reformat) |

**The copy on the Mac** is `deploy/mac/pull-backup.sh`, started by launchd every four hours while the Mac is awake; it copies when its newest copy is about two days old. The dump is encrypted on its way to the disk (AES-256, a key made on the Mac and kept only in its login keychain), read back and compared with the host's checksum before it counts, and only the newest two stay, in `~/Library/Application Support/Afterclass Backups`, never more than 50 MB together. A good new copy also removes any older than 20 days, as the privacy page promises; while the host is gone the old ones stay, since they may be all there is. It reads one dump on the host and writes nothing there. A failed run is in the `log` beside the copies; with no fresh copy for six days the Mac shows a notification. What it cannot do: recover the last day or two before a loss, or help if the Mac and the host are lost together.

- Set up: write `SSH_HOST=<name>` to `settings` in that folder, and how to reach that name to `ssh_config` beside it (without that file, `~/.ssh/config` is read), then `bash deploy/mac/pull-backup.sh install`.
- Look: `pull-backup.sh status`. Stop: `pull-backup.sh uninstall` (the copies stay).
- Restore when the host is gone: `pull-backup.sh restore <copy> <new file>`, then hand that file to `pg_restore` as in §8a step 4. It is readable player data: delete it afterwards.
- `bash deploy/mac/pull-backup.test.sh` walks it against a stand-in host and keychain (CI runs it).

Before real money or a second school depends on the data, revisit this: a daily off-machine copy of the nightly dump and the WAL that needs no one's laptop awake is the upgrade.

## 6. Restore Strategy
1. **Restore Postgres** (event log + audit + relational data) to target RPO.
2. **Verify event-log integrity** (append-only continuity; recommended hash-chain check, `ES-INV-12`).
3. **Rebuild projections** from the log (`EVENT_SOURCING.md` §14) + verify via shadow compare.
4. **Rehydrate archives/replay assets** from object storage if needed.
5. **Validate tenant isolation** post-restore (cross-tenant→404; scoped data intact).

## 7. RPO/RTO Posture
Concrete **RPO/RTO targets are owned here but set with the deployment provider** (`DEPLOYMENT.md`/`ADR-0010`): the event log targets a **low RPO** (minimal acceptable data loss) and a **defined RTO**; projections may tolerate a higher RPO since they're rebuildable. Targets are placeholders until provider + load are fixed; they must be **tested** (§9).

## 8. Restore-Drill Expectations
Periodic, scheduled drills that: restore to a clean environment, verify event-log integrity, rebuild projections deterministically, confirm tenant isolation, and measure actual RPO/RTO against targets. **A passing drill is a launch gate (`LG-8`).**

## 8a. Weekly restore check and restore procedure (operator host)
A manual drill on 2026-12-06 restored the newest dump with row counts matching live. Since then `quad-restore-check.timer` (Sunday 04:30) repeats it: `deploy/host/restore-check.sh` restores the newest nightly dump into a scratch database `quad_restore_check`, checks that it has the same tables as live and that no table holds more rows than live does now (live may have grown since the dump), then drops the scratch database. A missing dump, a dump older than two days, a failed restore or a mismatch exits non-zero and mails the operator through the health check's alert; the journal (`journalctl --user -u quad-restore-check`) names the tables. It checks row counts only, not row contents, the event-log hash chain or tenant isolation (§6 steps 2-5), and because live may have grown it cannot tell a dump that is missing rows live still has. Rows live deleted after the dump (expired verifications, pruned director decisions) read as a mismatch; run it again after the next nightly dump. A table that live has and the dump lacks is expected, and not a failure, when the dump's `_prisma_migrations` is missing a migration live has applied (the deploy's pre-migration dump, 2026-12-06): the journal names those migrations.

**Restore procedure** (on the host, as the service user; `Q=~/quad`, `B=$Q/env/bin`, settings sourced from `$Q/quad.env`):
1. Pick the dump: the newest `$Q/backups/quad-*.dump`, or the one `release.sh` took right before the release you are undoing. For a point in time between dumps, use point-in-time recovery from the base backup + WAL instead (`deploy/host/README.md`, Point-in-time recovery).
2. Pause the health check first, or it restarts what you stop after three failed checks: `systemctl --user stop quad-health.timer quad-health.service`. Then stop the writers: `systemctl --user stop quad-api quad-web`.
3. Keep the current state first: `$B/pg_dump -Fc -f $Q/backups/before-restore-$(date +%Y%m%d-%H%M%S).dump "$DATABASE_URL"`.
4. Restore into a fresh database next to live: `$B/psql "$DATABASE_URL" -c "CREATE DATABASE quad_restored"`, then `$B/pg_restore --no-owner --no-acl --exit-on-error -d <DATABASE_URL with quad_restored as the database> <dump>`, and check it as the restore check does.
5. Swap it in: from the `postgres` database, `ALTER DATABASE quad RENAME TO quad_old` and `ALTER DATABASE quad_restored RENAME TO quad` (no session may be connected to either).
6. Apply any migrations newer than the dump (the next `release.sh` does it, or `prisma migrate deploy` from `$Q/current/db`), start `quad-api quad-web`, check the site through the edge, then resume monitoring: `systemctl --user start quad-health.timer`.
7. Drop `quad_old` only once the restored data is confirmed.

## 9. Disaster Scenarios
| Scenario | Response |
| --- | --- |
| **Postgres loss** | restore from backup/PITR → verify log integrity → rebuild projections |
| **Redis loss** | ephemeral; cooldown/presence reset; placements fail-closed until restored; no data loss |
| **Object-storage loss** | restore from versioned storage; regenerate replay/image assets from the log if needed |
| **Bad migration** | forward-fix (expand/contract); restore from pre-migration backup if necessary (`DEPLOYMENT.md`) |
| **Region/provider outage** | fail over per provider capability (deferred); restore in alternate region |
| **Accidental tenant-config break** | revert config (versioned); validate at load; no platform redeploy needed |
| **Audit/integrity concern** | freeze; verify hash chain/backups; preserve evidence (`SECURITY.md` §19) |

## 10. DR Testing Expectations
Backup success monitoring; **restore drills** (§8); integrity-verification tests; projection-rebuild determinism; tenant-isolation-after-restore tests. Drills are tracked and their results recorded.

## 11. DR Invariants (`DR-INV-*`)
- **`DR-INV-1`** The event log is the top restore priority; its integrity is verified on restore.
- **`DR-INV-2`** Projections are rebuilt from the log and verified (never trusted blindly post-restore).
- **`DR-INV-3`** Backups are proven by scheduled restore drills (`LG-8`).
- **`DR-INV-4`** The audit log (`DC4`) is restored intact; history is never lost.
- **`DR-INV-5`** Secrets are not stored in plaintext backups; DR re-provisions via the secrets manager.
- **`DR-INV-6`** Tenant isolation is validated after every restore.

## 12. Diagrams
```mermaid
flowchart LR
  BK[("backups: PG (log+audit) · object storage · config")] --> RES["restore Postgres (RPO)"]
  RES --> INT["verify event-log integrity"] --> REB["rebuild projections + verify"] --> HYD["rehydrate archives"] --> ISO["validate tenant isolation"] --> UP["service restored"]
```
```mermaid
flowchart LR
  BACKUP["take backup"] --> DRILL["scheduled restore drill"] --> VERIFY["verify integrity + RPO/RTO + isolation"] --> RECORD["record result"] --> BACKUP
```

## 13. Document Control
- **Path:** `docs/DISASTER_RECOVERY.md` · **Purpose:** backups, restore, RPO/RTO, event-log integrity in recovery.
- **Dependencies:** `DATABASE`, `EVENT_SOURCING`, `DEPLOYMENT`, `SECURITY`, `ARCHIVES`, `OPERATIONS`. **Consumed by:** `OPERATIONS`, launch gate `LG-8`.
- **Acceptance:** ☑ principles (log=crown jewel, projections rebuildable, drills required) ☑ data priority ☑ backup strategy ☑ restore strategy (verify integrity + rebuild + isolation) ☑ RPO/RTO posture+ownership ☑ drill expectations (`LG-8`) ☑ disaster scenarios ☑ DR tests ☑ `DR-INV-*` ☑ 2 diagrams ☑ no code/versions ☑ tenant-neutral.
- **Next:** `docs/CODE_QUALITY.md`.
