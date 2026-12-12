#!/usr/bin/env bash
# Weekly physical base backup for point-in-time recovery; keeps the newest 2 and prunes older WAL.
set -euo pipefail
set -a; . "$HOME/quad/quad.env"; set +a
Q="$HOME/quad"; d="$Q/base/$(date +%Y%m%d-%H%M%S)"
rm -rf "$Q"/base/*.part # leftovers from a failed run never count as backups
"$Q/env/bin/pg_basebackup" -h 127.0.0.1 -U quad -D "$d.part" -Ft -z -Xs -c fast
mv "$d.part" "$d"
ls -1d "$Q"/base/2*[0-9] | head -n -2 | xargs -r rm -rf
oldest=$(ls -1d "$Q"/base/2*[0-9] | head -1)
lbl=$(tar -xzOf "$oldest/base.tar.gz" backup_label | sed -n "s/^START WAL LOCATION: .*(file \(.*\))/\1/p")
# Segments the health check compressed are pruned the same way (-x .gz matches name.gz).
[ -n "$lbl" ] && "$Q/env/bin/pg_archivecleanup" "$Q/wal" "$lbl" && "$Q/env/bin/pg_archivecleanup" -x .gz "$Q/wal" "$lbl"
echo "base backup ok: $d ($(du -sh "$d" | cut -f1)); WAL kept from $lbl"
