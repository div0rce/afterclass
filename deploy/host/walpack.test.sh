#!/usr/bin/env bash
# walpack.sh: compresses all but the newest 8 finished segments, never a .part, .backup or history file,
# and the compressed segment decompresses to the same bytes.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
W=$(mktemp -d); trap 'rm -rf "$W"' EXIT
for i in $(seq 1 12); do printf 'seg%s' "$i" | head -c 64 > "$W/$(printf '0000000100000000000000%02X' "$i")"; done
echo part > "$W/000000010000000000000020.part"
echo label > "$W/000000010000000000000002.00000028.backup"
echo hist > "$W/00000002.history"
"$here/walpack.sh" "$W"
fail() { echo "not ok: $1"; exit 1; }
[ "$(ls "$W" | grep -c '\.gz$')" = 4 ] || fail "4 of 12 segments compressed"
for i in 01 02 03 04; do [ -f "$W/0000000100000000000000$i.gz" ] || fail "oldest 4 compressed ($i)"; done
for i in 05 06 07 08 09 0A 0B 0C; do [ -f "$W/0000000100000000000000$i" ] || fail "newest 8 left as they are ($i)"; done
[ -f "$W/000000010000000000000020.part" ] && [ -f "$W/000000010000000000000002.00000028.backup" ] && [ -f "$W/00000002.history" ] || fail "other files untouched"
[ "$(gunzip -c "$W/000000010000000000000001.gz")" = seg1 ] || fail "decompresses to the same bytes"
"$here/walpack.sh" "$W"; [ "$(ls "$W" | grep -c '\.gz$')" = 4 ] || fail "a second run changes nothing"
"$here/walpack.sh" "$W/none" || fail "a missing directory is not an error"
echo "ok walpack"
