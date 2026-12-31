#!/bin/bash
# tests/field/poolers/rep-play-2a.sh — T6 setup 3, play 2a: the address of the replica
# (port 5433), database rep_a at 1.4.0, the 1.5.0 script.
# For each command: status, check, migrate --dry-run, migrate --yes, and psql -f.
# After each: the ledger and pg_locks on the primary must show nothing changed.
set -uo pipefail
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"
SCRIPT150=$REL/1.5.0/migace/migration-script-pg.sql
REPL="jdbc:postgresql://127.0.0.1:5433/rep_a"
PRIM="psql -h 127.0.0.1 -p 5432 -U postgres -q"

echo "=== before: ledger state of rep_a on the primary ==="
$PRIM -d rep_a -Atc "select count(*) || ' rows in mig_run' from mig_run" 2>/dev/null || true
$PRIM -d rep_a -Atc "select key || '=' || value from mig_meta order by key" | head -8
echo "--- pg_locks on rep_a relations from the primary: ---"
$PRIM -d postgres -Atc "select count(*) from pg_locks l join pg_database d on d.oid = l.database where d.datname='rep_a' and l.locktype='relation'"

run_case() {
  local name=$1; shift
  echo ""
  echo "=== $name ==="
  echo "\$ $*"
  "$@" 2>&1
  echo "--- exit code: $? ---"
  echo "--- ledger after (primary): ---"
  $PRIM -d rep_a -Atc "select count(*) || ' rows in mig_run' from mig_run"
  echo "--- mig_meta after: ---"
  $PRIM -d rep_a -Atc "select key || '=' || value from mig_meta order by key" | head -8
  echo "--- pg_locks on rep_a relations from the primary: ---"
  $PRIM -d postgres -Atc "select count(*) from pg_locks l join pg_database d on d.oid = l.database where d.datname='rep_a' and l.locktype='relation'"
}

run_case "status on the replica" $RUNNER status --url "$REPL" --user postgres $SCRIPT150
run_case "check on the replica" $RUNNER check --url "$REPL" --user postgres $SCRIPT150
run_case "migrate --dry-run on the replica" $RUNNER migrate --dry-run --url "$REPL" --user postgres $SCRIPT150
run_case "migrate --yes on the replica" $RUNNER migrate --yes --url "$REPL" --user postgres $SCRIPT150

echo ""
echo "=== psql -v ON_ERROR_STOP=1 -f on the replica ==="
echo "\$ psql -h 127.0.0.1 -p 5433 -U postgres -d rep_a -v ON_ERROR_STOP=1 -f migration-script-pg.sql"
psql -h 127.0.0.1 -p 5433 -U postgres -d rep_a -v ON_ERROR_STOP=1 -f "$SCRIPT150" 2>&1
echo "--- exit code: $? ---"
echo "--- ledger after (primary): ---"
$PRIM -d rep_a -Atc "select count(*) || ' rows in mig_run' from mig_run"
echo "--- mig_meta after: ---"
$PRIM -d rep_a -Atc "select key || '=' || value from mig_meta order by key" | head -8
echo "--- pg_locks on rep_a relations from the primary: ---"
$PRIM -d postgres -Atc "select count(*) from pg_locks l join pg_database d on d.oid = l.database where d.datname='rep_a' and l.locktype='relation'"
