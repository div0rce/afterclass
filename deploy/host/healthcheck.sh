#!/usr/bin/env bash
# Every minute: check each layer; restart a failing service after 3 consecutive failures and email the
# operator via Resend (when configured). State lives in ~/quad/run/health.
set -uo pipefail
set -a; . "$HOME/quad/quad.env"; set +a
export XDG_RUNTIME_DIR=/run/user/$(id -u)
S="$HOME/quad/run/health"; mkdir -p "$S"
host="${QUAD_TENANT_HOSTS#*=}"; host="${host%%,*}"
alert() { # subject text
  [ -n "${RESEND_API_KEY:-}" ] && [ -n "${QUAD_ALERT_TO:-}" ] || return 0
  # Encoded by JSON.stringify. The sender is always named Afterclass; only EMAIL_FROM's address is used.
  body=$(SUBJECT="[Afterclass] $1" TEXT="$2" "$HOME/quad/bin/node" -e 'const e = process.env;
    const at = (/<([^<>]+)>\s*$/.exec(e.EMAIL_FROM) || [, e.EMAIL_FROM])[1].trim();
    console.log(JSON.stringify({ from: `Afterclass <${at}>`, to: [e.QUAD_ALERT_TO], subject: e.SUBJECT, text: e.TEXT }))')
  # A refused alert goes to the journal (journalctl --user -u quad-health), never silently away.
  curl -fsS -m 10 -o /dev/null https://api.resend.com/emails -H "Authorization: Bearer $RESEND_API_KEY" \
    -H "Content-Type: application/json" -d "$body" || echo "healthcheck: alert mail was not accepted: $1" >&2
}
# Other host jobs mail through the same path, without running the checks:
#   healthcheck.sh alert <subject> <text>    (restore-check.sh)
if [ "${1:-}" = alert ]; then alert "${2:?subject}" "${3:?text}"; exit 0; fi
check() { # name url service
  local name="${1:?}" url="${2:?}" svc="${3:?}"
  # Any non-5xx answer means the server is up: a tenant with no current canvas returns 404.
  code=$(curl -s -m 5 -o /dev/null -w '%{http_code}' -H "Host: $host" "$url")
  if [ "$code" -ge 200 ] && [ "$code" -lt 500 ]; then
    if [ -f "${S:?}/$name.down" ]; then rm -f -- "${S:?}/$name.down"; alert "$name recovered" "$name is healthy again at $(date)."; fi
    echo 0 > "$S/$name.n"; return
  fi
  n=$(( $(cat "$S/$name.n" 2>/dev/null || echo 0) + 1 )); echo $n > "$S/$name.n"
  if [ "$n" -eq 3 ]; then
    systemctl --user restart "$svc"; touch "$S/$name.down"
    # The unit and URL go to the journal; the mail names only the check (unit names and hosts say quad).
    echo "healthcheck: $name failed 3 checks ($url); restarted $svc" >&2
    alert "$name DOWN, restarted" "$name failed 3 checks in a row and was restarted at $(date). Details are in the health check's journal."
  fi
}
check api  "http://127.0.0.1:3001/readyz" quad-api
check web  "http://127.0.0.1:3002/" quad-web
check edge "http://127.0.0.1:8088/api/v1/canvas/current" quad-edge
if [ -f "$HOME/quad/tunnel.token" ] && [ -n "$host" ]; then check public "https://$host/api/v1/canvas/current" quad-tunnel; fi

# The disk: archived WAL, dumps and releases share it with Postgres, and a full disk stops Postgres
# (2026-12-11). Compress finished WAL segments (archive_timeout starts a 16 MB file every minute,
# nearly all zeros, so each shrinks about 1,000x), keeping the newest 8 as they are; and mail once
# when less than 10% of the disk is free, and again when it recovers.
"$(dirname "$0")/walpack.sh" "$HOME/quad/wal"
free=$(df -P "$HOME/quad" | awk 'NR==2 { print int($4 * 100 / $2) }')
if [ "${free:-100}" -lt 10 ]; then
  [ -f "$S/disk.low" ] || { touch "$S/disk.low"; alert "disk low" "Only ${free}% of the disk is free at $(date). Postgres stops when it is full."; }
elif [ -f "$S/disk.low" ]; then
  rm -f -- "$S/disk.low"; alert "disk recovered" "${free}% of the disk is free again at $(date)."
fi
