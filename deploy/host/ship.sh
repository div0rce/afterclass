#!/usr/bin/env bash
# From a checkout: send one committed tree to the operator host and release it there (README.md).
#   deploy/host/ship.sh <ssh host> [git ref, default origin/main] [--stage]
# Only what is committed at the ref ships. A change confined to the web app's own sources, this
# folder or the documentation goes out as a web-only release, so the API and every open WebSocket
# are left alone. Anything else, and any doubt, is a full release.
set -euo pipefail
host=${1:?usage: ship.sh <ssh host> [git ref] [--stage]}
rev=$(git rev-parse --verify "${2:-origin/main}^{commit}")
stage=${3:-}

part=
live=$(ssh "$host" 'cat quad/current/REVISION 2>/dev/null' || true)
if [ -n "$live" ] && git cat-file -e "$live^{commit}" 2>/dev/null &&
  [ -z "$(git diff --name-only "$live" "$rev" -- . ':!apps/web' ':!packages/ui' ':!packages/render' \
    ':!deploy' ':!docs' ':!specs' ':!process' ':!templates' ':!.github' ':!*.md')" ]; then
  part=web
fi

# One ssh session carries the tree and runs the release, so the host's release lock covers both and
# two shipments can never build from each other's files.
# shellcheck disable=SC2086,SC2029 # both are meant to expand here: they are the script's arguments
git archive --format=tar.gz "$rev" | ssh "$host" bash quad/bin/release.sh ship "$rev" $part $stage
