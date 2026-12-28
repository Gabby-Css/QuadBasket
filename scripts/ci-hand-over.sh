#!/usr/bin/env bash
# Puts finished files on a side branch of this repository, in pieces under GitHub's 100 MB limit.
# Usage: ci-hand-over.sh <branch> <file>...   Needs GITHUB_TOKEN and GITHUB_REPOSITORY.
set -euo pipefail
branch="files-$1"; shift
dir="$(mktemp -d)"
for f in "$@"; do
  name="$(basename "$f")"
  (cd "$(dirname "$f")" && sha256sum "$name" 2>/dev/null || shasum -a 256 "$name") >> "$dir/SHA256SUMS"
  split -b 95m "$f" "$dir/$name.part-"
done
cd "$dir"; ls -la
git init -q -b "$branch"
git config core.autocrlf false; git config core.compression 0; git config http.postBuffer 157286400
git add -A
git -c user.name=ci -c user.email=ci@users.noreply.github.com commit -qm "Files from ${GITHUB_SHA:-a build}"
for try in 1 2 3; do git push -qf "https://x-access-token:$GITHUB_TOKEN@github.com/$GITHUB_REPOSITORY" "$branch" && exit 0; sleep 10; done
exit 1
