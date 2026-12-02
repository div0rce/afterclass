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
  # Encoded by JSON.stringify: a sender such as "Quad" <alerts@example.com> carries quotes.
  body=$(SUBJECT="[Quad] $1" TEXT="$2" "$HOME/quad/bin/node" -e 'const e = process.env;
    console.log(JSON.stringify({ from: e.EMAIL_FROM, to: [e.QUAD_ALERT_TO], subject: e.SUBJECT, text: e.TEXT }))')
  # A refused alert goes to the journal (journalctl --user -u quad-health), never silently away.
  curl -fsS -m 10 -o /dev/null https://api.resend.com/emails -H "Authorization: Bearer $RESEND_API_KEY" \
    -H "Content-Type: application/json" -d "$body" || echo "healthcheck: alert mail was not accepted: $1" >&2
}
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
    alert "$name DOWN, restarted $svc" "$name failed 3 checks in a row ($url). Restarted $svc at $(date)."
  fi
}
check api  "http://127.0.0.1:3001/readyz" quad-api
check web  "http://127.0.0.1:3002/" quad-web
check edge "http://127.0.0.1:8088/api/v1/canvas/current" quad-edge
if [ -f "$HOME/quad/tunnel.token" ] && [ -n "$host" ]; then check public "https://$host/api/v1/canvas/current" quad-tunnel; fi
