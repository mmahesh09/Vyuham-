#!/usr/bin/env bash
# Lists the commits in a Vyuham release, oldest first, without merge commits.
# Usage: find-commits.sh [FROM] [TO]
#   FROM defaults to the newest v* tag; with no tag, the range starts at the first commit.
#   TO defaults to main.
set -euo pipefail

to="${2:-main}"
from="${1:-$(git describe --tags --abbrev=0 --match 'v*' "$to" 2>/dev/null || true)}"

if [ -n "$from" ]; then
  range="$from..$to"
else
  range="$to"
fi

echo "# Commits in $range"
git log --reverse --no-merges --date=short --format='%h %ad %s' "$range"
