#!/usr/bin/env bash
# Keeps an encrypted copy of production's newest nightly dump on the operator's Mac, so losing the
# operator host's one disk does not lose everything (docs/DISASTER_RECOVERY.md §5a). Runs on the Mac,
# bash 3.2 and its own openssl; launchd calls it a few times a day and it copies every second day.
#   pull-backup.sh run                copy if the newest copy is older than two days
#   pull-backup.sh run --now          copy now
#   pull-backup.sh status             what is here
#   pull-backup.sh restore <copy> <new file>   decrypt one, checked, to hand to pg_restore
#   pull-backup.sh install | uninstall          the launchd job (uninstall leaves the copies)
# Settings, in <folder>/settings: SSH_HOST, a host that reaches the operator host without a question,
# named in <folder>/ssh_config or, without that file, in ~/.ssh/config; READY, optionally, a command
# that fails when a sign-in is needed first (`cloudflared access token` exits 0 either way: read what
# it prints).
set -euo pipefail
umask 077
PATH="$PATH:/opt/homebrew/bin:/usr/local/bin" # launchd gives a short one, and the way to the host may need cloudflared
D="${AFTERCLASS_BACKUP_DIR:-$HOME/Library/Application Support/Afterclass Backups}"
KEEP=2                 # copies that stay
MAX_DAYS=20            # and none older than this once a new one is here: the privacy page says about three weeks
EVERY_HOURS=44         # under two days, so a check that comes a little early still counts
MAX_MB=50              # the folder never grows past this
STALE_DAYS=6           # say something when the newest copy is older
OPENSSL="${OPENSSL:-/usr/bin/openssl}"
JOB=lol.afterclass.backup
SERVICE="Afterclass backup"
NAME='^quad-[0-9]{8}-[0-9]{6}\.dump$'

say() { echo "$(date '+%Y-%m-%d %H:%M') $*"; }
copies() { find "$D" -maxdepth 1 -name 'quad-*.dump.enc' 2> /dev/null | sort; }
newest() { copies | tail -1; }
age_hours() { # file
  local at; at=$(stat -c %Y "$1" 2> /dev/null || stat -f %m "$1")
  echo $((($(date +%s) - at) / 3600))
}
notify() { # once a day at most
  local mark="$D/.told"
  [ ! -f "$mark" ] || [ "$(age_hours "$mark")" -ge 24 ] || return 0
  touch "$mark"
  osascript -e "display notification \"$1\" with title \"Afterclass backup\"" > /dev/null 2>&1 || true
}
fail() {
  say "FAILED $*" >&2
  local last; last=$(newest)
  [ -n "$last" ] || last="$D/pull-backup.sh" # no copy ever: count from the day it was installed
  if [ -f "$last" ] && [ "$(age_hours "$last")" -ge $((STALE_DAYS * 24)) ]; then
    notify "No fresh copy of Afterclass for $STALE_DAYS days or more. Ask Claude to look at it."
  fi
  exit 1
}
# The key is made by install and lives in the login keychain only: not in the folder, not on the host.
key() { security find-generic-password -s "$SERVICE" -w 2> /dev/null; }
# It goes in through a pipe: never on a command line that ps shows, nor in a file (bash 3.2 makes one
# for a here-string).
crypt() {
  local k; k=$(key) || return 1
  [ -n "$k" ] || return 1
  "$OPENSSL" enc "$@" -aes-256-cbc -pbkdf2 -iter 300000 -salt -pass fd:3 3< <(printf '%s\n' "$k")
}
sha() { shasum -a 256 | cut -d' ' -f1; }

settings() {
  [ -f "$D/settings" ] || fail "no settings in $D"
  # shellcheck source=/dev/null
  . "$D/settings"
  [ -n "${SSH_HOST:-}" ] || fail "SSH_HOST is not set"
}
# A command that stops answering is ended, so the job can try again and a failure is told. macOS has no `timeout`.
MAX_SECONDS="${AFTERCLASS_BACKUP_SECONDS:-600}"
bounded() { perl -e 'alarm shift; exec @ARGV or exit 127' "$MAX_SECONDS" "$@"; }
host() {
  local config=()
  [ ! -f "$D/ssh_config" ] || config=(-F "$D/ssh_config")
  bounded ssh ${config[@]+"${config[@]}"} -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15 -o ServerAliveInterval=15 -o ServerAliveCountMax=4 "$SSH_HOST" "$1" < /dev/null
}

run() {
  settings
  local last meta name size sum out part="$D/unfinished"
  last=$(newest)
  if [ "${1:-}" != --now ] && [ -n "$last" ] && [ "$(age_hours "$last")" -lt "$EVERY_HOURS" ]; then return 0; fi
  # Two at once would write one file. The lock of a run that is still going stands however old it is; one left by
  # a run that died goes, at once when it names that run, or after an hour when it names none.
  local lock="$D/.lock" pid
  if [ -d "$lock" ]; then
    pid=$(cat "$lock/pid" 2> /dev/null || true)
    if [ -n "$pid" ]; then
      case "$(ps -p "$pid" -o command= 2> /dev/null || true)" in *pull-backup.sh*) ;; *) rm -rf "$lock" ;; esac
    elif [ "$(age_hours "$lock")" -ge 1 ]; then rm -rf "$lock"; fi
  fi
  mkdir "$lock" 2> /dev/null || { say "another run is going"; return 0; }
  trap 'rm -rf "$D/.lock"' EXIT
  echo $$ > "$lock/pid"
  [ -z "${READY:-}" ] || bounded bash -c "$READY" > /dev/null 2>&1 || fail "the way to the host needs a sign-in"
  [ -n "$(key || true)" ] || fail "the key is not in the keychain"

  meta=$(host 'cd ~/quad/backups && f=$(ls -1 quad-*.dump | sort | tail -1) && echo "$f $(stat -c %s "$f") $(sha256sum "$f" | cut -d" " -f1)"') || fail "the host did not answer"
  read -r name size sum <<< "$meta"
  # What the host says becomes a file name and a command: nothing but a dump's own name passes.
  [[ "$name" =~ $NAME && "$size" =~ ^[0-9]+$ && "$sum" =~ ^[0-9a-f]{64}$ ]] || fail "the host's answer is not a dump"
  [ $((size * (KEEP + 1))) -le $((MAX_MB * 1024 * 1024)) ] || fail "the dump is $((size / 1048576)) MB: $KEEP copies no longer fit in $MAX_MB MB"
  out="$D/$name.enc"
  [ ! -f "$out" ] || fail "the host has no dump newer than $name"

  # Encrypted on its way to the disk: the readable dump is never a file on this Mac. An unfinished
  # copy stays under one name, which the next run writes over.
  host "cat ~/quad/backups/$name" | crypt -e > "$part" || fail "the copy broke off"
  [ "$(crypt -d -in "$part" 2> /dev/null | sha)" = "$sum" ] || fail "the copy does not read back"
  echo "$sum" > "$out.sha256"
  mv "$part" "$out"
  # Older copies go only after a good new one: while the host is gone they may be all there is.
  local old left; left=$(copies | wc -l)
  copies | while IFS= read -r old; do
    if [ "$old" != "$out" ] && { [ "$left" -gt "$KEEP" ] || [ "$(age_hours "$old")" -ge $((MAX_DAYS * 24)) ]; }; then rm -f "$old" "$old.sha256"; fi
    left=$((left - 1))
  done
  say "copied $name ($((size / 1024)) KB); $(copies | wc -l | tr -d ' ') kept"
}

restore() { # copy, new file
  local from="$1" to="$2"
  [ -f "$from" ] && [ -n "$to" ] || fail "restore <copy> <new file>"
  [ ! -e "$to" ] || fail "$to is already there"
  [ "$(crypt -d -in "$from" 2> /dev/null | sha)" = "$(cat "$from.sha256")" ] || fail "it does not open, or it is not the dump that was copied"
  crypt -d -in "$from" > "$to"
  say "restored to $to: readable player data, delete it when done"
}

status() {
  copies | while IFS= read -r f; do echo "$(basename "$f") $(($(wc -c < "$f") / 1024)) KB, $(age_hours "$f") hours old"; done
  du -sh "$D" | cut -f1
}

install() {
  local plist="$HOME/Library/LaunchAgents/$JOB.plist"
  settings
  [ -n "$(key || true)" ] || printf 'add-generic-password -a "%s" -s "%s" -w %s\n' "$USER" "$SERVICE" "$("$OPENSSL" rand -hex 32)" | security -i
  [ -n "$(key || true)" ] || fail "the key did not go into the keychain"
  [ "$0" -ef "$D/pull-backup.sh" ] || cp "$0" "$D/pull-backup.sh"
  chmod 700 "$D/pull-backup.sh"
  mkdir -p "$HOME/Library/LaunchAgents"
  cat > "$plist" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$JOB</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$D/pull-backup.sh</string><string>run</string></array>
  <key>EnvironmentVariables</key><dict><key>AFTERCLASS_BACKUP_DIR</key><string>$D</string></dict>
  <key>StartInterval</key><integer>14400</integer>
  <key>RunAtLoad</key><true/>
  <key>ProcessType</key><string>Background</string>
  <key>LowPriorityIO</key><true/>
  <key>StandardOutPath</key><string>$D/log</string>
  <key>StandardErrorPath</key><string>$D/log</string>
</dict></plist>
P
  launchctl bootout "gui/$(id -u)/$JOB" 2> /dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$plist"
  say "installed: checks every four hours, copies every second day"
}
uninstall() {
  launchctl bootout "gui/$(id -u)/$JOB" 2> /dev/null || true
  rm -f "$HOME/Library/LaunchAgents/$JOB.plist"
  say "stopped; the copies are still in $D"
}

mkdir -p "$D"
# launchd appends to the log for good; it stays small.
if [ -f "$D/log" ] && [ "$(wc -c < "$D/log")" -gt 65536 ]; then : > "$D/log"; fi
case "${1:-}" in
  run) run "${2:-}" ;;
  restore) restore "${2:-}" "${3:-}" ;;
  status | install | uninstall) "$1" ;;
  *) echo "usage: pull-backup.sh run [--now] | status | restore <copy> <new file> | install | uninstall" >&2; exit 2 ;;
esac
