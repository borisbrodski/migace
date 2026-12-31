#!/usr/bin/env bash
# series.sh — the series for the question whether two migrations can change one database at the same time.
#
#   series.sh <tries> <runner> <script> <baseline.sql>
#
# Four setups side by side: PgBouncer in transaction mode with pools of 1, 2 and 20, and one for the comparison (the
# server itself, and PgBouncer in session mode). In each: two runs and five runs at once, quiet and with load.
# The records go to $OUT (default ~/.cache/migace-field/t6/series); summary.jq reads them.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; TRIES="$1"; shift
OUT="${OUT:-${XDG_CACHE_HOME:-$HOME/.cache}/migace-field/t6/series}"; mkdir -p "$OUT"; export REPLICAS=0
setup() { # name, size of the pool, cases
    export NAME="$1" POOL="$2"; local cases=("${@:3}") each
    "$HERE/scaled.sh" down; "$HERE/scaled.sh" up "${PG:-18}" "${BOUNCER:-v1.26.2-p0}" > "$OUT/up-$NAME.log" 2>&1 || { echo "$NAME did not start"; return; }
    for each in "${cases[@]}"; do "$HERE/runs-at-once.sh" $each "$TRIES" "${ARGS[@]}"; done > "$OUT/$NAME.jsonl" 2> "$OUT/$NAME.err"
    "$HERE/scaled.sh" down
}
ARGS=("$@")
for pool in 1 2 20; do setup "pool$pool" "$pool" "2 transaction quiet" "2 transaction load" "5 transaction quiet" "5 transaction load" & done
setup compare 20 "2 session quiet" "2 session load" "5 session quiet" "5 session load" "5 primary quiet" &
wait
