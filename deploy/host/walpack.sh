#!/usr/bin/env bash
# Compress finished archived WAL segments in place (gzip), keeping the newest 8 as they are, so a
# segment Postgres is still archiving (name.part) or just archived is never touched. Run by
# healthcheck.sh every minute; basebackup.sh prunes the .gz files, and restore_command reads them
# (README.md, Point-in-time recovery).
set -euo pipefail
W="${1:?usage: walpack.sh <wal archive dir>}"
[ -d "$W" ] || exit 0
cd "$W"
ls -1 | grep -E '^[0-9A-F]{24}$' | awk '{ a[NR] = $0 } END { for (i = 1; i <= NR - 8; i++) print a[i] }' |
  xargs nice -n 10 gzip -6 2>/dev/null || true
