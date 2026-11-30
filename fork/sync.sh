#!/usr/bin/env bash
# Pulls upstream into this fork. The result is always upstream's tree plus the fork layer
# (fork/, .claude/CLAUDE.md, docs/fork.md, .github/workflows/fork-*) with the brand applied,
# so upstream changes never need hand-resolving. Leaves the merge staged for review.
#   fork/sync.sh [upstream ref, default upstream/main]
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
ref="${1:-upstream/main}"
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Commit or stash local changes first." >&2
  exit 1
fi
node fork/brand.mjs --check
git fetch --quiet --no-tags upstream
commit=$(git rev-parse "$ref^{commit}")
if git merge-base --is-ancestor "$commit" HEAD; then
  echo "Already contains $ref."
  exit 0
fi
layer=$(mktemp -d)
trap 'rm -rf "$layer"' EXIT
# Fork layer paths never contain spaces.
paths=$(git ls-files -- fork .claude/CLAUDE.md docs/fork.md '.github/workflows/fork-*')
# shellcheck disable=SC2086
git archive HEAD -- $paths | tar -x -C "$layer"
git merge --quiet --no-commit -s ours "$commit"
git read-tree -u --reset "$commit"
cp -R "$layer"/. .
echo "$commit" > fork/UPSTREAM
# shellcheck disable=SC2086
git add -f -- $paths
node fork/brand.mjs
git add -u -- .
node fork/brand.mjs --check
echo "Merged $ref with the fork layer. Run the tests, then: git commit"
