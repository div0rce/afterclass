#!/usr/bin/env bash
# pull-backup.sh against a stand-in host, keychain and launchd: nothing here leaves this machine.
#   bash deploy/mac/pull-backup.test.sh
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export HOME="$T/mac" LOG="$T/calls" USER=someone OPENSSL="${OPENSSL:-openssl}"
export AFTERCLASS_BACKUP_DIR="$HOME/Afterclass Backups"
D="$AFTERCLASS_BACKUP_DIR" H="$T/host/quad/backups"
mkdir -p "$D" "$H" "$T/stub"; : > "$LOG"
stub() { printf '#!/usr/bin/env bash\n%s\n' "$2" > "$T/stub/$1"; chmod +x "$T/stub/$1"; }
# ssh runs the command as the host would, from the host's home. An "answer" file replaces what it says.
stub ssh 'echo "ssh $*" >> "$LOG"
[ ! -f "'"$T"'/away" ] || exit 255
[ ! -f "'"$T"'/hang" ] || exec sleep 30
if [ -f "'"$T"'/answer" ]; then cat "'"$T"'/answer"; exit 0; fi
export HOME="'"$T"'/host"
case "${*: -1}" in cat*) if [ -f "'"$T"'/cut" ]; then bash -c "${*: -1}" | head -c 1000; exit 0; fi ;; esac
bash -c "${*: -1}"'
stub security 'case "$1" in
  find-generic-password) cat "'"$T"'/key" 2> /dev/null ;;
  -i) read -r line; echo "${line##* }" > "'"$T"'/key" ;;
  *) echo "security $*" >> "$LOG"; exit 1 ;;
esac'
stub launchctl 'echo "launchctl $*" >> "$LOG"'
stub osascript 'echo "notified" >> "$LOG"'
export PATH="$T/stub:$PATH"

run() { rc=0; bash "$here/pull-backup.sh" "$@" > "$T/out" 2>&1 || rc=$?; }
is() { [ "$2" = "$3" ] || { echo "FAIL $1: got '$2', wanted '$3'" >&2; cat "$T/out" >&2; exit 1; }; echo "ok $1"; }
says() { grep -c -- "$1" "$T/out" || true; }
count() { find "$D" -name "$1" | wc -l | tr -d ' '; }
dump() { { echo "PGDMP player@example.com"; head -c 50000 /dev/urandom; } > "$H/quad-$1.dump"; }
kept() { find "$D" -name '*.enc' -exec basename {} .dump.enc \; | sort | tr '\n' ' '; }
age() { touch -d "$2 hours ago" "$1"; }

run run
is "without settings it stops" "$rc $(says 'no settings')" "1 1"
echo 'SSH_HOST=home' > "$D/settings"; run run
is "and without a key" "$rc $(says 'key is not in the keychain')" "1 1"

dump 20270101-033000; run install
is "install makes a key and the job" "$rc $(wc -c < "$T/key" | tr -d ' ') $(grep -c bootstrap "$LOG")" "0 65 1"
key=$(cat "$T/key"); run install
is "installing again keeps the key" "$(cat "$T/key")" "$key"
is "the key is not in the folder or the job" "$(grep -rlF "$key" "$HOME" | wc -l | tr -d ' ')" 0
is "the job is told which folder" "$(grep -A1 AFTERCLASS_BACKUP_DIR "$HOME/Library/LaunchAgents/"*.plist | grep -cF "<string>$D</string>")" 1
touch "$T/away"; run run
is "a first copy that fails on the day it is installed is no news yet" "$rc $(grep -c notified "$LOG" || true)" "1 0"
age "$D/pull-backup.sh" 150; run run
is "but a first copy that never came is" "$rc $(grep -c notified "$LOG" || true)" "1 1"
mv "$T/away" "$T/away.off"; rm -f "$D/.told"; grep -v notified "$LOG" > "$T/calls.kept"; cp "$T/calls.kept" "$LOG"

run run
is "the first run copies" "$rc $(kept)" "0 quad-20270101-033000 "
is "asking nothing and trusting only a host it knows" "$(grep '^ssh' "$LOG" | grep -vc 'BatchMode=yes -o StrictHostKeyChecking=yes' || true)" 0
c="$D/quad-20270101-033000.dump.enc"
is "the copy cannot be read as it is" "$(grep -c 'PGDMP\|player@' "$c" || true)" 0
is "nor opened by another user" "$(stat -c %a "$c" 2> /dev/null || stat -f %Lp "$c")" 600
run restore "$c" "$T/back"
is "it comes back whole" "$rc $(cmp -s "$T/back" "$H/quad-20270101-033000.dump" && echo same)" "0 same"
run restore "$c" "$T/back"
is "restore writes over nothing" "$rc $(says 'already there')" "1 1"

dump 20270102-033000; age "$c" 20; run run
is "a day later there is nothing to do" "$rc $(kept)" "0 quad-20270101-033000 "
age "$c" 47; run run
is "on the second day it copies" "$rc $(kept)" "0 quad-20270101-033000 quad-20270102-033000 "
dump 20270104-033000; touch "$D/ssh_config"; run run --now
is "its own ssh file is used when there is one" "$(grep -c "^ssh -F $D/ssh_config " "$LOG")" 2
is "only the newest two stay" "$rc $(kept)" "0 quad-20270102-033000 quad-20270104-033000 "
is "with their checksums and nothing half done" "$(count '*.sha256') $(count unfinished) $(count .lock)" "2 0 0"
before=$(kept)

run run --now
is "the same dump is not copied twice" "$rc $(says 'no dump newer')" "1 1"
dump 20270106-033000; touch "$T/cut"; run run --now; mv "$T/cut" "$T/cut.off"
is "a copy that broke off is not kept" "$rc $(says 'does not read back') $(kept)" "1 1 $before"
touch "$T/away"; run run --now
is "a host that is away loses nothing" "$rc $(says 'did not answer') $(kept)" "1 1 $before"
is "and is no news while the copy is fresh" "$(grep -c notified "$LOG" || true)" 0
for n in $before; do age "$D/$n.dump.enc" 200; done; run run; run run; mv "$T/away" "$T/away.off"
is "after days without one it says so, once a day" "$(grep -c notified "$LOG")" 1
zero=$(printf '%064d' 0)
for bad in "quad-20270106-033000.dump;x 5 $zero" "../../etc/passwd 5 $zero" ''; do
  echo "$bad" > "$T/answer"; run run --now
  is "an answer that is not a dump is refused" "$rc $(says 'not a dump')" "1 1"
done
echo "quad-20270106-033000.dump 40000000 $zero" > "$T/answer"; run run --now; mv "$T/answer" "$T/answer.off"
is "a dump too big for the space is refused" "$rc $(says 'no longer fit') $(kept)" "1 1 $before"
printf 'SSH_HOST=home\nREADY=false\n' > "$D/settings"; run run --now
is "a sign-in that is needed is not asked for" "$rc $(says 'needs a sign-in')" "1 1"

echo 'SSH_HOST=home' > "$D/settings"; for n in $before; do age "$D/$n.dump.enc" 720; done; touch "$T/away"; run run; mv "$T/away" "$T/away.off"
is "a month without the host keeps the old copies" "$rc $(kept)" "1 $before"
run run
is "and the first good one after it removes what is past three weeks" "$rc $(kept)" "0 quad-20270106-033000 "
before=$(kept)

dump 20270108-033000; touch "$T/hang"; SECONDS=0
AFTERCLASS_BACKUP_SECONDS=2 run run --now; rm "$T/hang"
is "a host that stops answering is given up on, and the lock goes" "$rc $(says 'did not answer') $((SECONDS < 20)) $(count .lock)" "1 1 1 0"
bash -c 'sleep 30; :' pull-backup.sh & going=$!
mkdir "$D/.lock"; echo "$going" > "$D/.lock/pid"; age "$D/.lock" 5; run run --now
is "a run still going keeps its lock, however old" "$rc $(says 'another run is going') $(kept)" "0 1 $before"
kill "$going"; wait "$going" 2> /dev/null || true; run run --now
is "the lock of one that died does not" "$rc $(kept)" "0 quad-20270106-033000 quad-20270108-033000 "
mkdir "$D/.lock"; dump 20270110-033000; run run --now
is "a lock that names no run stands for an hour" "$rc $(says 'another run is going')" "0 1"
age "$D/.lock" 2; run run --now
is "and then goes" "$rc $(kept) $(count .lock)" "0 quad-20270108-033000 quad-20270110-033000  0"
before=$(kept)

run uninstall
is "uninstall stops the job and keeps the copies" "$(find "$HOME/Library/LaunchAgents" -name '*.plist' | wc -l | tr -d ' ') $(kept)" "0 $before"
echo "pull-backup.test.sh: all passed"
