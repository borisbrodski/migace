#!/bin/bash
# Play 8: two runners in the same second, then five
# What happens when multiple runners try to run at the same time?
set -e
export PATH=/home/agent/bin:$PATH PGUSER=postgres

PSQL="psql -h /workspace/pgrun -U postgres -q"
SEED="node /workspace/migace/tests/field/ground/seed.mjs"
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"
COMPARE="/workspace/migace/tests/field/ground/compare-rows.sh"

echo "=== Play 8: concurrent runners ==="

# Build a fresh database at 1.3.0
db="bookshop_p8_concurrent"
echo "=== Building fresh database at 1.3.0 ==="
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
$PSQL -d postgres -c "drop database if exists ${db}"
$PSQL -c "create database ${db}"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.3.0/migace/migration-script-pg.sql > /dev/null 2>&1
echo "1.3.0 installed"

# Seed with grown variant
$SEED "$db" grown 42
echo "Seeded with grown variant"

# Disable the trigger
$PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
echo "Trigger disabled"

# Build a reference database
echo "=== Building reference database ==="
ref_db="bookshop_p8_ref"
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${ref_db}' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
$PSQL -d postgres -c "drop database if exists ${ref_db}"
$PSQL -c "create database ${ref_db}"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${ref_db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /dev/null 2>&1
$PSQL -d "${ref_db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
$PSQL -d "${ref_db}" -c "alter table order_item drop constraint ck_order_item_price" > /dev/null 2>&1 || true
$SEED "$ref_db" grown 42 > /dev/null
$PSQL -d "${ref_db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
$PSQL -d "${ref_db}" -c "update order_item set price_cents = (select b.price_cents from book b where b.id = order_item.book_id)" > /dev/null 2>&1
$PSQL -d "${ref_db}" -c "alter table order_item add constraint ck_order_item_price check (price_cents > 0)" > /dev/null 2>&1
echo "Reference database built: ${ref_db}"

# Start two runners in the same second
echo "=== Starting two runners at the same time ==="
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /workspace/logs/p8_runner1.log 2>&1 &
PID1=$!
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /workspace/logs/p8_runner2.log 2>&1 &
PID2=$!

echo "Runner 1 PID: ${PID1}"
echo "Runner 2 PID: ${PID2}"

# Wait for both to finish
wait $PID1
EXIT1=$?
wait $PID2
EXIT2=$?

echo "Runner 1 exit code: ${EXIT1}"
echo "Runner 2 exit code: ${EXIT2}"

# Check the ledger
echo "=== Ledger after two runners ==="
$PSQL -d "${db}" -c "select id, outcome, fingerprint from mig_run order by id" 2>&1
$PSQL -d "${db}" -c "select snippet_name, part, state from mig_part_run order by snippet_name, part" 2>&1 | head -40

# Compare with reference
echo "=== Comparing with reference ==="
bash "$COMPARE" "$db" "$ref_db" 2>&1 | tail -3

# Now try five runners
echo ""
echo "=== Starting five runners at the same time ==="
# Reset the database
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
$PSQL -d postgres -c "drop database if exists ${db}"
$PSQL -c "create database ${db}"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.3.0/migace/migration-script-pg.sql > /dev/null 2>&1
$SEED "$db" grown 42 > /dev/null
$PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true

# Start five runners
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /workspace/logs/p8_runner3.log 2>&1 &
PID3=$!
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /workspace/logs/p8_runner4.log 2>&1 &
PID4=$!
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /workspace/logs/p8_runner5.log 2>&1 &
PID5=$!
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /workspace/logs/p8_runner6.log 2>&1 &
PID6=$!
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /workspace/logs/p8_runner7.log 2>&1 &
PID7=$!

echo "Runners started: ${PID3}, ${PID4}, ${PID5}, ${PID6}, ${PID7}"

# Wait for all to finish
wait $PID3; EXIT3=$?
wait $PID4; EXIT4=$?
wait $PID5; EXIT5=$?
wait $PID6; EXIT6=$?
wait $PID7; EXIT7=$?

echo "Exit codes: ${EXIT3}, ${EXIT4}, ${EXIT5}, ${EXIT6}, ${EXIT7}"

# Check the ledger
echo "=== Ledger after five runners ==="
$PSQL -d "${db}" -c "select id, outcome, fingerprint from mig_run order by id" 2>&1
$PSQL -d "${db}" -c "select snippet_name, part, state from mig_part_run order by snippet_name, part" 2>&1 | head -40

# Compare with reference
echo "=== Comparing with reference ==="
bash "$COMPARE" "$db" "$ref_db" 2>&1 | tail -3

echo ""
echo "=== Play 8 done ==="