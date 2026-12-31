#!/bin/bash
# tests/field/poolers/rep-play-2b.sh — T6 setup 3, play 2b: the replica address (5433),
# a database already at 1.5.0, the 1.5.0 script: status, check, migrate --yes.
# Does "nothing to do" work on a replica?
# Builds its own database rep_b on the primary first (rep-build.sh), then plays.
set -uo pipefail
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"
S150=$REL/1.5.0/migace/migration-script-pg.sql
REPL="jdbc:postgresql://127.0.0.1:5433/rep_b"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# build rep_b at 1.5.0 if it is not there
if ! psql -h 127.0.0.1 -p 5432 -U postgres -d rep_b -Atc "select 1" >/dev/null 2>&1; then
  echo "--- building rep_b at 1.5.0 on the primary ---"
  bash "$HERE/rep-build.sh" 2>&1 | grep rep_b
fi

echo "=== 2b: same replica address, database rep_b already at 1.5.0, 1.5.0 script ==="
echo "\$ migace-runner status --url $REPL --user postgres .../1.5.0/migace/migration-script-pg.sql"
$RUNNER status --url "$REPL" --user postgres $S150 2>&1; echo "exit: $?"
echo ""
echo "\$ migace-runner check --url $REPL ... 1.5.0 script"
$RUNNER check --url "$REPL" --user postgres $S150 2>&1; echo "exit: $?"
echo ""
echo "\$ migace-runner migrate --yes --url $REPL ... 1.5.0 script"
$RUNNER migrate --yes --url "$REPL" --user postgres $S150 2>&1; echo "exit: $?"
