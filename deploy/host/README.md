# Container-free operator host

Runs the whole Quad stack on one Linux machine **without root or Docker**, as `systemd --user`
units. Public traffic arrives over a Cloudflare Tunnel, so no inbound ports are opened.
`docs/DEPLOYMENT.md` §9 explains when to use this instead of `docker-compose.prod.yml`.

## Layout (`~/quad`)

| Path | What |
| --- | --- |
| `env/` | Postgres 17 and Redis from conda-forge (`micromamba create -p ~/quad/env -c conda-forge postgresql=17 redis-server`) |
| `bin/` | `node` (symlink to nvm's Node 22), `caddy`, `cloudflared`, and the scripts in this folder |
| `quad.env` | Secrets and settings, mode 600. Keys: see below |
| `releases/<stamp>/`, `current` | `pnpm deploy` trees (`api`, `db`) plus the Next standalone `web` and `Caddyfile`; `current` is a symlink |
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
| `quad-tunnel` | cloudflared; the tunnel's public hostname routes to `http://127.0.0.1:8088` |
| `quad-health.timer` | every minute: `healthcheck.sh` restarts a service after 3 failed checks and emails `QUAD_ALERT_TO` through Resend |
| `quad-backup.timer` | 03:30 daily: `backup.sh`, `pg_dump`, 14-day retention |
| `quad-basebackup.timer` | Sunday 04:00: `basebackup.sh`, keeps 2 base backups and prunes older WAL |

All long-running units use `Restart=always`.

## `quad.env` keys

`NODE_ENV=production`, `PGPASSWORD`, `DATABASE_URL`, `REDIS_URL`, `TRUST_PROXY=true`,
`QUAD_DYNAMIC_COOLDOWN=1`, `QUAD_LOG_MAIL_TOKEN=0`, `QUAD_TENANT_HOSTS` (`rutgers=<public host>`),
`EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, `EMAIL_FROM`, `WEB_BASE_URL` (`https://<public host>`),
`QUAD_SITE_ADDRESS=:8088`, `QUAD_EDGE_BIND=127.0.0.1` (only the tunnel reaches the edge), `QUAD_API_UPSTREAM=127.0.0.1:3001`, `QUAD_WEB_UPSTREAM=127.0.0.1:3002`,
`QUAD_EDGE_TRUSTED_PROXIES=127.0.0.1/32` (cloudflared connects over loopback), `QUAD_ALERT_TO`.

## Point-in-time recovery

Append to `data/pg/postgresql.conf` (replace `$Q` with the absolute `~/quad` path):

```
wal_level = replica
archive_mode = on
archive_command = 'test ! -f $Q/wal/%f && cp %p $Q/wal/%f.part && sync $Q/wal/%f.part && mv $Q/wal/%f.part $Q/wal/%f'
archive_timeout = 60
```

That bounds data loss to about a minute. To restore to a time `T`:
1. Unpack the newest `base/<stamp>/base.tar.gz` into an empty data directory, and `pg_wal.tar.gz` into its `pg_wal/`.
2. Set `restore_command = 'cp $Q/wal/%f %p'`, `recovery_target_time = 'T'` and `recovery_target_action = 'promote'`.
3. `touch recovery.signal` and start Postgres on that directory.

Not yet covered: copies held off this machine (`docs/DISASTER_RECOVERY.md`).

## Deploy a release

```bash
set -e  # a failed step, migration included, stops before `current` moves or anything restarts
pnpm install --frozen-lockfile && pnpm exec turbo run build --filter=api --filter=web
pnpm --filter api deploy --prod $R/api && cp apps/api/package.json $R/api/
pnpm --filter @quad/db deploy $R/db
cp -r apps/web/.next/standalone $R/web && cp -r apps/web/.next/static $R/web/apps/web/.next/
cp deploy/Caddyfile $R/
(set -a; . ~/quad/quad.env; set +a; cd $R/db && node node_modules/prisma/build/index.js migrate deploy)
ln -sfn $R ~/quad/current
systemctl --user restart quad-api quad-web quad-edge
```
