#!/usr/bin/env bash
# Puts the screenshots of a test run on a side branch. Usage: ci-shots.sh <branch> <folder>
# Needs GITHUB_TOKEN and GITHUB_REPOSITORY. Does nothing if there are no pictures.
set -euo pipefail
dir="$(mktemp -d)"
cp "$2"/*.png "$dir/" 2>/dev/null || exit 0
cd "$dir"
git init -q -b "$1"
git add -A
git -c user.name=ci -c user.email=ci@users.noreply.github.com commit -qm "Screenshots from ${GITHUB_SHA:-a build}"
git push -qf "https://x-access-token:$GITHUB_TOKEN@github.com/$GITHUB_REPOSITORY" "$1"
