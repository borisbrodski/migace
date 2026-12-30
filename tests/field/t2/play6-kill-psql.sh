#!/bin/bash
# Play 6 with psql in place of the runner: kill -9 while a part runs.
# The note's Step C, play 6, played with psql -f instead of the Java runner.
# Folders come from variables, with the sandbox defaults.
set -e
export PATH=/home/agent/bin:$PATH PGUSER=postgres

PGHOST="${PGHOST:-/workspace/pgrun}"
PGUSER="${PGUSER:-postgres}"
ROOT="${ROOT:-/workspace}"
PSQL="psql -h $PGHOST -U $PGUSER -q"
SEED="node $ROOT/migace/tests/field/ground/seed.mjs"
REL="$ROOT/releases/bookshop2"
COMPARE="$ROOT/migace/tests/field/ground/compare-rows.sh"
S13="$REL/1.3.0/migace/migration-script-pg.sql"
S15="$REL/1.5.0/migace/migration-script-pg.sql"
INSTALL_OPTS="-c migace.parameters=install -c migace.install=yes"

echo "=== Play 6 (psql): kill -9 while a part runs, grown variant ==="

# Reference database: fresh 1.5.0 install, seeded, fill applied by hand.
ref_db="bookshop_p6psql_ref"
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${ref_db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
$PSQL -d postgres -c "drop database if exists ${ref_db}"
$PSQL -c "create database ${ref_db}"
PGOPTIONS="$INSTALL_OPTS" psql -h "$PGHOST" -U "$PGUSER" -d "$ref_db" -f "$S15" > /dev/null 2>&1
$PSQL -d "$ref_db" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1
$PSQL -d "$ref_db" -c "alter table order_item drop constraint ck_order_item_price" > /dev/null 2>&1
$SEED "$ref_db" grown 42 > /dev/null
$PSQL -d "$ref_db" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1
$PSQL -d "$ref_db" -c "update order_item set price_cents = (select b.price_cents from book b where b.id = order_item.book_id)" > /dev/null 2>&1
$PSQL -d "$ref_db" -c "alter table order_item add constraint ck_order_item_price check (price_cents > 0)" > /dev/null 2>&1
echo "Reference database built: ${ref_db}"

db="bookshop_p6psql_grown"

kill_test() {
  local test_num=$1
  local sleep_time=$2

  echo ""
  echo "=== Kill test $test_num: killing psql during fill-cents (after ${sleep_time}s) ==="

  $PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
  $PSQL -d postgres -c "drop database if exists ${db}"
  $PSQL -c "create database ${db}"
  PGOPTIONS="$INSTALL_OPTS" psql -h "$PGHOST" -U "$PGUSER" -d "$db" -f "$S13" > /dev/null 2>&1
  $SEED "$db" grown 42 > /dev/null
  $PSQL -d "$db" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null
  echo "Database ready"

  # Start the upgrade with psql in the background.
  PGOPTIONS="$INSTALL_OPTS" psql -h "$PGHOST" -U "$PGUSER" -d "$db" -f "$S15" > "$ROOT/logs/p6psql_kill${test_num}.log" 2>&1 &
  PSQL_PID=$!

  sleep $sleep_time

  echo "=== pg_stat_activity during the run ==="
  $PSQL -d "$db" -c "select pid, state, left(query,60) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" 2>&1 | head -6

  echo "=== Killing psql PID ${PSQL_PID} ==="
  kill -9 $PSQL_PID
  wait $PSQL_PID 2>/dev/null || true

  echo "=== Ledger right after the kill ==="
  $PSQL -d "$db" -c "select id, outcome, fingerprint from mig_run order by id" 2>&1
  $PSQL -d "$db" -c "select snippet_name, part, state from mig_part_run order by snippet_name, part" 2>&1 | head -20

  echo "=== pg_stat_activity after the kill ==="
  $PSQL -d postgres -c "select pid, datname, state, left(query,60) from pg_stat_activity where datname = '${db}'" 2>&1 | head -6

  echo "=== Starting the script again with psql ==="
  PGOPTIONS="$INSTALL_OPTS" psql -h "$PGHOST" -U "$PGUSER" -d "$db" -f "$S15" 2>&1 | tail -5

  echo "=== Ledger after the second run ==="
  $PSQL -d "$db" -c "select id, outcome, fingerprint from mig_run order by id" 2>&1

  echo "=== Comparing with reference ==="
  bash "$COMPARE" "$db" "$ref_db" 2>&1 | tail -3
}

kill_test 1 1.0
kill_test 2 2.0
kill_test 3 3.0

echo ""
echo "=== Play 6 (psql) done ==="
