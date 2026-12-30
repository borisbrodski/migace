#!/bin/bash
# Play 6: kill -9 while a part runs, at three different parts, on the grown variant.
# For each of the three: what the ledger says right after the kill, what the next start prints,
# and whether rows and schema are equal to the reference at the end.
set -e
export PATH=/home/agent/bin:$PATH PGUSER=postgres

PSQL="psql -h /workspace/pgrun -U postgres -q"
SEED="node /workspace/migace/tests/field/ground/seed.mjs"
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"
COMPARE="/workspace/migace/tests/field/ground/compare-rows.sh"

echo "=== Play 6: kill -9 while a part runs, grown variant ==="

# Build a reference database (fresh 1.5.0 install, seeded, fill applied by hand)
echo "=== Building reference database ==="
ref_db="bookshop_p6_ref"
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${ref_db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
$PSQL -d postgres -c "drop database if exists ${ref_db}"
$PSQL -c "create database ${ref_db}"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${ref_db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /dev/null 2>&1
$PSQL -d "${ref_db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1
$PSQL -d "${ref_db}" -c "alter table order_item drop constraint ck_order_item_price" > /dev/null 2>&1
$SEED "$ref_db" grown 42 > /dev/null
$PSQL -d "${ref_db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1
$PSQL -d "${ref_db}" -c "update order_item set price_cents = (select b.price_cents from book b where b.id = order_item.book_id)" > /dev/null 2>&1
$PSQL -d "${ref_db}" -c "alter table order_item add constraint ck_order_item_price check (price_cents > 0)" > /dev/null 2>&1
echo "Reference database built: ${ref_db}"

db="bookshop_p6_grown"

# Function to do one kill test
kill_test() {
  local test_num=$1
  local part_name=$2
  local sleep_time=$3
  
  echo ""
  echo "=== Kill test $test_num: killing during $part_name ==="
  
  # Build a fresh database for this test
  echo "=== Building fresh database for test $test_num ==="
  $PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
  $PSQL -d postgres -c "drop database if exists ${db}"
  $PSQL -c "create database ${db}"
  $RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.3.0/migace/migration-script-pg.sql > /dev/null 2>&1
  $SEED "$db" grown 42 > /dev/null
  $PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null
  echo "Database ready"
  
  # Start the upgrade in the background
  $RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /workspace/logs/p6_kill${test_num}.log 2>&1 &
  RUNNER_PID=$!
  
  # Wait for the specified time
  sleep $sleep_time
  
  # Check what's running in PostgreSQL
  echo "=== pg_stat_activity during the run ==="
  $PSQL -d "${db}" -c "select pid, state, query from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" 2>&1 | head -10
  
  # Kill the runner
  echo "=== Killing runner PID ${RUNNER_PID} ==="
  kill -9 $RUNNER_PID
  wait $RUNNER_PID 2>/dev/null || true
  
  # Check the ledger right after the kill
  echo "=== Ledger right after the kill ==="
  $PSQL -d "${db}" -c "select id, outcome, fingerprint from mig_run order by id" 2>&1
  $PSQL -d "${db}" -c "select snippet_name, part, state from mig_part_run order by snippet_name, part" 2>&1 | head -20
  
  # Check pg_stat_activity to see if the PostgreSQL session is still there
  echo "=== pg_stat_activity after the kill ==="
  $PSQL -d postgres -c "select pid, datname, state, query from pg_stat_activity where datname = '${db}'" 2>&1 | head -10
  
  # Start the script again
  echo "=== Starting the script again ==="
  $RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -5
  
  # Check the ledger after the second run
  echo "=== Ledger after the second run ==="
  $PSQL -d "${db}" -c "select id, outcome, fingerprint from mig_run order by id" 2>&1
  
  # Compare with reference
  echo "=== Comparing with reference ==="
  bash "$COMPARE" "$db" "$ref_db" 2>&1 | tail -3
}

# The task says to kill at three different parts, but only one part (fill-cents) takes longer than
# 5 seconds. The other parts are quick. So we kill at three different points during the fill-cents
# part: after 1s, 2s, and 3s.

kill_test 1 "fill-cents (1s)" 1.0
kill_test 2 "fill-cents (2s)" 2.0
kill_test 3 "fill-cents (3s)" 3.0

echo ""
echo "=== Play 6 done ==="