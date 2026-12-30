#!/bin/bash
# Play 6b (corrected): kill -9 during check constraint (order-item-add-ck-order-item-price)
#
# Recipe fix: a transaction that has WRITTEN to order_item blocks the fill part
# before it (fill-price-cents also writes to order_item), so the kill never reaches
# the check constraint part.
#
# Correct recipe: a transaction that only READS order_item (begin; select 1 from
# order_item limit 1;). The fill passes (it also reads), but the check's
# ACCESS EXCLUSIVE lock (to add the constraint as not valid) waits for the reader.
#
# This script tests both kill -9 and pg_ctl stop -m immediate.
#
# Small variant is enough: the check waits for the reader regardless of size.

set -e
export PATH=/home/agent/bin:$PATH PGUSER=postgres

PSQL="psql -h /workspace/pgrun -U postgres -q"
SEED="node /workspace/migace/tests/field/ground/seed.mjs"
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"
COMPARE="/workspace/migace/tests/field/ground/compare-rows.sh"
LOG=/workspace/logs/play6b-run.log

echo "=== Play 6b (corrected): kill during check constraint, small variant ==="

# --- Build fresh database at 1.3.0 ---
db="bookshop_p6b"
echo "--- Building fresh database at 1.3.0 ---"
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
$PSQL -d postgres -c "drop database if exists ${db}"
$PSQL -c "create database ${db}"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.3.0/migace/migration-script-pg.sql > /dev/null 2>&1
echo "1.3.0 installed"

$PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
$SEED "$db" small 42
echo "Seeded with small variant"
$PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true

# --- Build reference at 1.4.0 ---
ref="bookshop_p6b_ref"
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${ref}' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
$PSQL -d postgres -c "drop database if exists ${ref}"
$PSQL -c "create database ${ref}"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${ref}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql > /dev/null 2>&1
$PSQL -d "${ref}" -c "alter table order_item drop constraint if exists ck_order_item_price" > /dev/null 2>&1 || true
$PSQL -d "${ref}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
$SEED "$ref" small 42 > /dev/null
$PSQL -d "${ref}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
# Apply the fill effect that 1.4.0 would have written
$PSQL -d "${ref}" -c "update order_item set price_cents = (select b.price_cents from book b where b.id = order_item.book_id) where price_cents is null or price_cents <= 0" > /dev/null 2>&1 || true
echo "Reference built"

# --- Test 1: kill -9 during the check constraint ---
echo ""
echo "=== Test 1: kill -9 during check constraint ==="

# Open a read-only reader on order_item
echo "--- Opening read-only reader on order_item ---"
psql -h /workspace/pgrun -U postgres -d "${db}" <<'EOF' &
begin;
select 1 from order_item limit 1;
select pg_sleep(600);
commit;
EOF
READER_PID=$!
echo "Reader PID: ${READER_PID}"
sleep 2

# Start the upgrade
echo "--- Starting upgrade to 1.4.0 ---"
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql > "$LOG" 2>&1 &
RUNNER_PID=$!
echo "Runner PID: ${RUNNER_PID}"

# Wait for the check constraint to start waiting
# The fill takes ~1s on small, then the check waits for the reader
sleep 5

# Check what's happening
echo "--- pg_stat_activity before kill ---"
$PSQL -d "${db}" -c "select pid, state, left(query,80) as query, wait_event_type, wait_event from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid() order by pid"
echo "--- Runner log so far ---"
cat "$LOG" 2>/dev/null || echo "(empty)"

# Kill the runner
echo "--- Killing runner PID ${RUNNER_PID} ---"
kill -9 $RUNNER_PID
wait $RUNNER_PID 2>/dev/null || true

# Check the state right after the kill
echo "--- Ledger right after the kill ---"
$PSQL -d "${db}" -c "select id, outcome from mig_run order by id"
$PSQL -d "${db}" -c "select snippet_name, part, state from mig_part_run order by id desc limit 5"
echo "--- pg_constraint right after the kill ---"
$PSQL -d "${db}" -c "select conname, convalidated from pg_constraint where conname like '%ck_order_item_price%'"

# Restart the upgrade (reader still there) — it will wait forever by design.
# Run it in the background, wait 8 seconds to prove it is waiting, then kill it.
echo "--- Restarting upgrade (reader still present) ---"
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql > "$LOG.restart" 2>&1 &
RESTART_PID=$!
echo "Restart runner PID: ${RESTART_PID}"
sleep 8
echo "--- Restart log (should show waiting) ---"
cat "$LOG.restart" 2>/dev/null || echo "(empty)"
echo "--- pg_stat_activity during restart ---"
$PSQL -d "${db}" -c "select pid, state, left(query,80) as query from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid() and state is not null" 2>&1
echo "--- Ledger during restart ---"
$PSQL -d "${db}" -c "select id, outcome from mig_run order by id"
kill -9 $RESTART_PID 2>/dev/null || true
wait $RESTART_PID 2>/dev/null || true

# Close the reader: kill the shell AND terminate all server-side sessions
echo "--- Closing reader ---"
kill -9 $READER_PID 2>/dev/null || true
wait $READER_PID 2>/dev/null || true
# Terminate all server-side sessions on this database (the reader's backend may still be alive)
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null
sleep 2

# Restart the upgrade again (reader gone)
echo "--- Restarting upgrade (reader gone) ---"
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql 2>&1 | tee -a "$LOG"
FINAL_EXIT=$?
echo "Final exit code: ${FINAL_EXIT}"

echo "--- Ledger after final run ---"
$PSQL -d "${db}" -c "select id, outcome from mig_run order by id"
echo "--- pg_constraint after final run ---"
$PSQL -d "${db}" -c "select conname, convalidated from pg_constraint where conname like '%ck_order_item_price%'"

# Compare to reference
echo "--- Compare to reference ---"
$COMPARE "$db" "$ref" 2>&1 || true

# --- Test 2: pg_ctl stop -m immediate during the check constraint ---
echo ""
echo "=== Test 2: pg_ctl stop -m immediate during check constraint ==="

# Reset the database
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
$PSQL -d postgres -c "drop database if exists ${db}"
$PSQL -c "create database ${db}"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.3.0/migace/migration-script-pg.sql > /dev/null 2>&1
$PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
$SEED "$db" small 42 > /dev/null
$PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true

# Open a read-only reader on order_item
echo "--- Opening read-only reader on order_item ---"
psql -h /workspace/pgrun -U postgres -d "${db}" <<'EOF' &
begin;
select 1 from order_item limit 1;
select pg_sleep(600);
commit;
EOF
READER_PID=$!
echo "Reader PID: ${READER_PID}"
sleep 2

# Start the upgrade
echo "--- Starting upgrade to 1.4.0 ---"
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql > "$LOG.t2" 2>&1 &
RUNNER_PID=$!
echo "Runner PID: ${RUNNER_PID}"

# Wait for the check constraint to start waiting
sleep 5

# Check what's happening before the stop
echo "--- Runner log before stop (should show waiting) ---"
cat "$LOG.t2" 2>/dev/null || echo "(empty)"
echo "--- pg_stat_activity before stop ---"
$PSQL -d "${db}" -c "select pid, state, left(query,80) as query from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid() order by pid" 2>&1

# Stop PostgreSQL immediately
echo "--- Stopping PostgreSQL immediately ---"
pg_ctl -D /workspace/pgdata stop -m immediate
sleep 2

# Start PostgreSQL again
echo "--- Starting PostgreSQL ---"
pg_ctl -D /workspace/pgdata start -o "-p 5432 -k /workspace/pgrun -c listen_addresses=127.0.0.1" -w
sleep 2

# Kill the reader shell if it is still alive (its server side was killed by the stop)
kill -9 $READER_PID 2>/dev/null || true
wait $READER_PID 2>/dev/null || true
# Make sure no reader session survives
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and query like '%pg_sleep%' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
sleep 1

# Check the state after restart
echo "--- Ledger after server restart ---"
$PSQL -d "${db}" -c "select id, outcome from mig_run order by id"
echo "--- mig_part_run after server restart ---"
$PSQL -d "${db}" -c "select snippet_name, part, state from mig_part_run order by id desc limit 5"
echo "--- pg_constraint after server restart ---"
$PSQL -d "${db}" -c "select conname, convalidated from pg_constraint where conname like '%ck_order_item_price%'"

# Restart the upgrade (reader is gone now)
echo "--- Restarting upgrade (reader gone) ---"
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql 2>&1 | tee -a "$LOG.t2"
FINAL_EXIT=$?
echo "Final exit code: ${FINAL_EXIT}"

echo "--- Ledger after final run ---"
$PSQL -d "${db}" -c "select id, outcome from mig_run order by id"
echo "--- mig_part_run after final run ---"
$PSQL -d "${db}" -c "select snippet_name, part, state from mig_part_run order by id desc limit 5"
echo "--- pg_constraint after final run ---"
$PSQL -d "${db}" -c "select conname, convalidated from pg_constraint where conname like '%ck_order_item_price%'"

# Compare to reference
echo "--- Compare to reference ---"
$COMPARE "$db" "$ref" 2>&1 || true

echo ""
echo "=== Play 6b done ==="