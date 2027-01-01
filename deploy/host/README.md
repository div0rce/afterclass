# Container-free operator host

Runs the whole Quad stack on one Linux machine **without root or Docker**, as `systemd --user`
units. Public traffic arrives over a Cloudflare Tunnel, so no inbound ports are opened.
`docs/DEPLOYMENT.md` §9 explains when to use this instead of `docker-compose.prod.yml`.

## Layout (`~/quad`)

| Path | What |
| --- | --- |
| `env/` | Postgres 17 and Redis from conda-forge (`micromamba create -p ~/quad/env -c conda-forge postgresql=17 redis-server`) |
| `bin/` | `node` (symlink to nvm's Node 22), `caddy`, `cloudflared`, and the scripts in this folder, copied here by hand when they change (`release.sh` refreshes its own copy on every release, and `healthcheck.sh` and `restore-check.sh` after every switch) |
| `quad.env` | Secrets and settings, mode 600. Keys: see below |
| `app.new/` | The source tree `ship.sh` sends, with its own `node_modules`; releases are built here |
| `releases/<stamp>/`, `current` | `pnpm deploy` trees (`api`, `db`) plus the Next standalone `web`, `Caddyfile` and `REVISION` (the commit); `current` is a symlink |
| `run/previous-release`, `run/release.lock` | Where `release.sh rollback` goes; the lock that keeps releases one at a time |
| `data/pg`, `data/redis` | Database files |
| `wal/`, `base/`, `backups/` | WAL archive, weekly base backups, nightly logical dumps |
| `tunnel.token` | Cloudflare Tunnel token, mode 600. `quad-tunnel` starts only when it exists |

## Services (`systemd/`, install to `~/.config/systemd/user/`)

Requires lingering (`loginctl enable-linger`), so services run without a login and start at boot.

| Unit | Listens / does |
| --- | --- |
| `quad-postgres` | `127.0.0.1:5432` |
| `quad-redis` | `127.0.0.1:6379`, append-only |
| `quad-api` | `127.0.0.1:3001` |
| `quad-web` | `127.0.0.1:3002` |
| `quad-edge` | Caddy on `:8088` with `deploy/Caddyfile` (`QUAD_API_UPSTREAM`, `QUAD_WEB_UPSTREAM`) |
| `quad-ucompute` | `127.0.0.1:8192`, optional: UCompute for name pre-screening, staff blurbs (`docs/UCOMPUTE.md`, set up by hand: `docs/OPERATIONS.md` §9d) |
| `quad-tunnel` | cloudflared; the tunnel's public hostname routes to `http://127.0.0.1:8088` |
| `quad-health.timer` | every minute: `healthcheck.sh` restarts a service after 3 failed checks and emails `QUAD_ALERT_TO` through Resend; compresses finished archived WAL segments (all but the newest 8) with gzip; and emails once when under 10% of the disk is free |
| `quad-backup.timer` | 03:30 daily: `backup.sh`, `pg_dump`, 14-day retention |
| `quad-basebackup.timer` | Sunday 04:00: `basebackup.sh`, keeps 2 base backups and prunes older WAL, compressed or not |
| `quad-restore-check.timer` | Sunday 04:30: `restore-check.sh` restores the newest dump into a scratch database `quad_restore_check`, checks it has the same tables as live and no table with more rows than live, drops it, and mails `QUAD_ALERT_TO` on any failure (`healthcheck.sh alert`). Installed and enabled by `release.sh` after every switch |

All long-running units use `Restart=always`. Backups share the production disk; see
`docs/DISASTER_RECOVERY.md` §5a for what that does and does not protect against.

## `quad.env` keys

`NODE_ENV=production`, `PGPASSWORD`, `DATABASE_URL`, `REDIS_URL`, `TRUST_PROXY=true`,
`QUAD_DYNAMIC_COOLDOWN=1`, `QUAD_ARCADE` (unset or `on`; `off` runs the plain cooldown with no arcade rules), `QUAD_LOG_MAIL_TOKEN=0`, `QUAD_TENANT_HOSTS` (`rutgers=<public host>`),
`EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM` (only its address is used: mail is always sent as Afterclass), `WEB_BASE_URL` (`https://<public host>`),
`QUAD_SITE_ADDRESS=:8088`, `QUAD_EDGE_BIND=127.0.0.1` (only the tunnel reaches the edge), `QUAD_API_UPSTREAM=127.0.0.1:3001`, `QUAD_WEB_UPSTREAM=127.0.0.1:3002`,
`QUAD_EDGE_TRUSTED_PROXIES=127.0.0.1/32` (cloudflared connects over loopback), `QUAD_ALERT_TO`,
`AFTERCLASS_PLATFORM_HOST` (the root host that serves the Afterclass homepage), `AFTERCLASS_WEEK1_AT` (the launch
time; leave it empty until launch is chosen: `docs/DEPLOYMENT.md` §10),
`AFTERCLASS_HASH_SECRET` (school requests; `openssl rand -hex 32`, set once and never changed:
`docs/DEPLOYMENT.md` §10), and optionally `AFTERCLASS_GAMES_FILE` (`docs/MULTI_TENANCY.md` §12a).

Text messages, only once toll-free verification is complete (`docs/NOTIFICATIONS.md` §7; without the
key texts stay off): `TELNYX_API_KEY`, `TELNYX_FROM_NUMBER`, `TELNYX_PUBLIC_KEY`, optionally
`TELNYX_MESSAGING_PROFILE_ID`, `AFTERCLASS_SUPPORT_EMAIL`, and the limits `TEXTS_DAILY_BUDGET_CENTS`,
`TEXTS_MONTHLY_BUDGET_CENTS`, `TEXTS_COST_PER_SEGMENT_MICROS`, `TEXTS_VERIFY_DAILY_CAP`,
`TEXTS_HOLDOUT_PERCENT` (defaults apply when unset).

Push to the installed app (`docs/NOTIFICATIONS.md` §14; without the pair nothing is asked or sent):
`PUSH_VAPID_PUBLIC_KEY` and `PUSH_VAPID_PRIVATE_KEY`, printed by `node scripts/push-keys.mjs` (run it
once and keep the pair: a new one ends every subscription), and `PUSH_CONTACT` if
`AFTERCLASS_SUPPORT_EMAIL` is not set.

Afterclass+, once the Stripe steps in `docs/PAYMENTS.md` §8 are done (without all three, subscriptions stay
closed): `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PLUS_MONTHLY`. To invoice a shop, also
`STRIPE_SPONSOR_INVOICE_TAX` (`none` or `stripe`; `docs/SPONSORS.md` §12).
`STRIPE_PRICE_SHOP_MONTHLY` and `STRIPE_PRICE_SHOP_YEARLY` (the two recurring prices of a shop's plan; `docs/SPONSORS.md` §14).
`SQUARE_APP_ID`, `SQUARE_APP_SECRET` and `SQUARE_ENVIRONMENT` (a shop connects its register; needs `SECRETS_KEYRING` and `SECRETS_ACTIVE_KEY_ID`; `docs/SPONSORS.md` §19).

UCompute, optional (`docs/UCOMPUTE.md`; unset, the API never calls it): `UCOMPUTE_URL` (loopback only,
`http://127.0.0.1:8192`), `UCOMPUTE_CHAT_MODEL`, optionally `UCOMPUTE_API_KEY` and `UCOMPUTE_VISION_MODEL`
(a model that reads pictures, for chore photos; unset, no photo is looked at).

Who reads what: the api and web units and the edge load the whole file; `backup.sh`, `basebackup.sh`
(`PGPASSWORD`) and `healthcheck.sh` (`QUAD_ALERT_TO`, `RESEND_API_KEY`, `EMAIL_FROM`) and `restore-check.sh`
(`DATABASE_URL`) source it.
Nothing else belongs here. The tunnel token lives only in `tunnel.token`, so the services never
see it. Before removing a key, check that no release you might roll back to still reads it
(`grep -rl <KEY> ~/quad/releases/*/api/dist ~/quad/releases/*/web/apps/web/.next/server`) and keep a
dated copy of the file (`cp -p quad.env quad.env.bak-<date>`): restoring that copy is the way back.

## Staging beside production

`staging.sh` runs a loopback-only staging API on this host (its own database `quad_staging`, its own
Redis server, transient `qstaging-*` units, nothing under `~/quad` changed) for load runs:
`up`, `status`, `load <clients> [rate] [seconds]`, `replay`, `down`. See `docs/DEPLOYMENT.md` §6.

## The private test site

`testsite.sh` runs the whole app a second time on this host, for one person: its own Postgres and
Redis servers, its own units (`actest-*`), its own tunnel, everything under `~/afterclass-test`, and
a Cloudflare Access sign-in that the tunnel checks again itself. It runs the programs in `~/quad/bin`
and `~/quad/env/bin`, and reads `quad.env` to copy the mail sender and to refuse any other value the
two would share; it writes nothing under `~/quad`. See `docs/DEPLOYMENT.md` §6a.

```bash
# from a checkout: send a committed tree (first time and every update)
git archive --format=tar.gz <ref> | ssh <host> 'rm -rf afterclass-test/app.in &&
  mkdir -p afterclass-test/app.in && tar -xzf - -C afterclass-test/app.in &&
  bash afterclass-test/app.in/deploy/host/testsite.sh take <commit>'
# on the host
T=~/afterclass-test/bin/testsite.sh
$T check                               # can this machine carry it? changes nothing
$T setup <root host> <owner's email>   # once
$T build && $T up                      # every update; build restarts a running site
$T tunnel-login                        # once: prints a link to approve in a browser
$T tunnel-create                       # once: the tunnel and its two DNS names
$T access <team> <aud tag>             # once: from the Access application
$T open                                # stops again unless a stranger gets the sign-in page
```

`status` shows what runs and on which commit, `staff <username>` makes a test account an admin,
`close` stops only the tunnel, `down` stops everything and keeps the data, `destroy --yes` removes
it all. A timer stops the test site when production fails its readiness check twice, or memory or
disk run short; `status` then says why, and `up` brings it back.

## Point-in-time recovery

Append to `data/pg/postgresql.conf` (replace `$Q` with the absolute `~/quad` path):

```
wal_level = replica
archive_mode = on
archive_command = 'test ! -f $Q/wal/%f && cp %p $Q/wal/%f.part && sync $Q/wal/%f.part && mv $Q/wal/%f.part $Q/wal/%f'
archive_timeout = 60
```

That bounds data loss to about a minute. It also starts a new 16 MB segment every minute even when little changes, about 23 GB a day uncompressed; on 2026-12-11 the uncompressed archive filled the disk and stopped Postgres. The health check now gzips each finished segment (about 16 KB each when nearly idle) and alerts below 10% free. To restore to a time `T`:
1. Unpack the newest `base/<stamp>/base.tar.gz` into an empty data directory, and `pg_wal.tar.gz` into its `pg_wal/`.
2. Set `restore_command = 'if [ -f $Q/wal/%f.gz ]; then gunzip -c $Q/wal/%f.gz > %p; else cp $Q/wal/%f %p; fi'` (the health check compresses finished segments), `recovery_target_time = 'T'` and `recovery_target_action = 'promote'`.
3. `touch recovery.signal` and start Postgres on that directory.

Not covered: copies held off this machine. Backups stay on the production disk by the owner's
decision (`docs/DISASTER_RECOVERY.md` §5a).

## Restore check

`quad-restore-check.timer` proves every Sunday that the newest nightly dump restores. Run it now with
`systemctl --user start quad-restore-check` and read the result with
`journalctl --user -u quad-restore-check`. A failure names the tables that differ there; the mail
only says that it failed. A table that live has legitimately shrunk since the dump (rows deleted
after 03:30) also reads as a mismatch: run it again after the next nightly dump. While it runs the
database needs free disk for a second copy of itself, and the restore is written to the WAL archive
like any other write: `wal/` holds about two copies of the database's size from these checks until
`basebackup.sh` prunes them two base backups later. The counts can show rows that live lost after the
dump; they cannot show a dump that is missing rows live still has, since live may have grown. `bash deploy/host/restore-check.test.sh` runs
it against stand-ins (CI runs it).

## Deploy a release

From a checkout on the machine you develop on:

```bash
deploy/host/ship.sh <ssh host>                    # origin/main
deploy/host/ship.sh <ssh host> <git ref> --stage  # build and prove it, but do not switch
```

`ship.sh` sends the committed tree at that ref (never the working tree) over one SSH session to
`~/quad/bin/release.sh ship`, which unpacks it into `~/quad/app.new`, records the commit in
`REVISION` and builds from there. The host holds a lock (`run/release.lock`) from the first uploaded
byte to the switch, and `switch` and `rollback` take the same lock, so a second release started in
the meantime is refused and changes nothing. `release.sh`:

1. Builds a new `releases/<stamp>/`. When the ref changes only the web app's own sources
   (`apps/web`, `packages/ui`, `packages/render`), this folder or the documentation, only the web
   app is rebuilt and the `api` and `db` trees are hard-linked from the live release, so the API and
   its open WebSockets are never restarted. Any other change is a full release.
2. Refuses an edge config that does not read this host's upstreams.
3. For a full release: runs `backup.sh`, applies migrations, and starts the new API on `:3011`
   against the live settings until `/readyz` answers.
4. Starts the new web app on `:3012` until it answers.
5. Moves `current`, restarts only the services whose files changed, and checks the site through the
   edge. A release whose services do not restart, or that does not answer there, is switched back
   and the script exits non-zero.
6. Copies `healthcheck.sh` and `restore-check.sh` to `~/quad/bin/` and the `quad-restore-check`
   units to `~/.config/systemd/user/`, and enables the timer. The other units are still installed by
   hand.

A failed step stops before `current` moves; the unfinished `releases/<stamp>/` stays on disk for
inspection and can be deleted. Migrations must be additive: they are applied while the previous
release is still serving, and that is also what makes a rollback safe.

To look at a staged release before it is live, start its web app on a spare port with
`AFTERCLASS_PLATFORM_HOST` and `QUAD_TENANT_HOSTS` set to `*.localhost` names and forward the port
over SSH.

On a new host, copy `release.sh` to `~/quad/bin/` once; after that every release refreshes it.
`switch` and `rollback` do not reinstall the host jobs; the next release does.
`bash deploy/host/release.test.sh` runs the switch, the switch-back, the lock and the upload against
stand-in services (Linux only; CI runs it), so those paths are checked without an outage.

## Roll back

```bash
~/quad/bin/release.sh rollback          # the release that was live before the last switch
~/quad/bin/release.sh switch <release>  # any release still on disk
```

Both restart only what differs and run the same check through the edge. The database is not rolled
back: an older release keeps working because migrations are additive. To undo data, restore the
dump `backup.sh` took before the release, or use point-in-time recovery (above). A release older
than a settings cleanup may need the dated copy of `quad.env` from that day.
