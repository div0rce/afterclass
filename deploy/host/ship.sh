#!/usr/bin/env bash
# From a checkout: send one committed tree to the operator host and release it there (README.md).
#   deploy/host/ship.sh <ssh host> [git ref, default origin/main] [--stage]
# Only what is committed at the ref ships. A change that touches nothing the API runs goes out as a
# web-only release, so the API and every open WebSocket are left alone.
set -euo pipefail
host=${1:?usage: ship.sh <ssh host> [git ref] [--stage]}
ref=${2:-origin/main}
stage=${3:-}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git archive "$ref" | tar -x -C "$tmp"
git rev-parse "$ref" > "$tmp/REVISION"

part=
live=$(ssh "$host" 'cat quad/current/REVISION 2>/dev/null' || true)
if [ -n "$live" ] && git cat-file -e "$live^{commit}" 2>/dev/null &&
  git diff --quiet "$live" "$ref" -- apps/api packages/config packages/core packages/db packages/realtime pnpm-lock.yaml; then
  part=web
fi

# The excluded paths are built on the host. They are listed here because not every rsync honors a
# .gitignore filter, and --delete would then remove the host's node_modules.
rsync -rlptz --delete -c --exclude node_modules --exclude .next --exclude .turbo --exclude dist \
  --exclude '*.tsbuildinfo' --exclude next-env.d.ts --exclude packages/db/src/generated \
  "$tmp/" "$host:quad/app.new/"
# shellcheck disable=SC2086,SC2029 # both are meant to expand here: they are the script's arguments
ssh "$host" bash quad/app.new/deploy/host/release.sh $part $stage
