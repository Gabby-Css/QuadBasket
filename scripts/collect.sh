#!/usr/bin/env bash
# Collects the files a "Build all apps" run left on a side branch, joins the pieces and checks them.
# Usage: collect.sh <branch without files-> <folder>
set -euo pipefail
d="$(mktemp -d)"; git fetch -q --depth 1 origin "files-$1"
GIT_INDEX_FILE="$d/index" git --work-tree="$d" checkout -q FETCH_HEAD -- .; rm -f "$d/index"
mkdir -p "$2"; for f in $(cd "$d" && ls | sed -n 's/\.part-aa$//p'); do cat "$d/$f".part-* > "$2/$f"; done
(cd "$2" && sha256sum -c "$d/SHA256SUMS"); rm -rf "$d"
