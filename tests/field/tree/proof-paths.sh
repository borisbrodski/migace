#!/usr/bin/env bash
# proof-paths.sh — "mig test --path" along the ways of a tree, judged by what the installations met on a real server.
#
#   proof-paths.sh <tree> <branch> <path>…      a path is releases with commas; "!" before it: the server refuses it
#
# The proof of a path and the server have to agree: a way that installations took has to be proven, and one that the server
# refuses (a release that lacks what an earlier one of the path has run) must not be. Each path is played in a clone of the
# project, at the end of the branch, twice: with the names of releases, and with the tags of git (tags/1.2.0).
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; MIG="$HERE/../../../cli/bin/mig.mjs"; TREE="$1"; BRANCH="$2"; shift 2
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT; git clone -q -b "$BRANCH" "$TREE/project" "$W/p" 2>/dev/null; cd "$W/p" || exit 2; bad=0
for path in "$@"; do
    refused=0; [ "${path:0:1}" = '!' ] && { refused=1; path="${path:1}"; }
    for form in "$path" "tags/${path//,/,tags/}"; do
        out="$(node "$MIG" test --path "$form" 2>&1)"; code=$?
        if { [ $refused = 0 ] && [ $code = 0 ]; } || { [ $refused = 1 ] && [ $code != 0 ]; }; then word='ok    '; else word=BROKEN; bad=$((bad + 1)); fi
        echo "$word $BRANCH $form: exit $code, $(tail -1 <<< "$out" | cut -c1-200)"
        if [ $code != 0 ]; then grep -E -A3 'FAILED|error|✗' <<< "$out" | head -8 | cut -c1-300 | sed 's/^/         /'; fi
    done
done
echo "$bad broken"; [ $bad = 0 ]
