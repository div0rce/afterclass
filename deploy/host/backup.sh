#!/usr/bin/env bash
# Nightly logical backup of the Quad database; keeps 14 days.
set -euo pipefail
set -a; . "$HOME/quad/quad.env"; set +a
out="$HOME/quad/backups/quad-$(date +%Y%m%d-%H%M%S).dump"
"$HOME/quad/env/bin/pg_dump" -Fc -f "$out.part" "$DATABASE_URL"
mv "$out.part" "$out"
find "$HOME/quad/backups" -name "quad-*.dump" -mtime +14 -delete
echo "backup ok: $out ($(du -h "$out" | cut -f1))"
