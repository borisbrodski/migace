#!/bin/bash
# Play 9 (corrected): a second session holds a lock on a table that the next part needs, for two minutes.
# What does the runner print, and when?
#
# Fix: use while-read loop with printf '%(%T)T' for line-by-line timestamps.
# mawk reads input in blocks, so all lines got the same timestamp.
#
# This script tests both the runner and psql, and measures:
# - After how many seconds comes the first word
# - How often does it come again
set -e
export PATH=/home/agent/bin:$PATH PGUSER=postgres

PSQL="psql -h /workspace/pgrun -U postgres -q"
SEED="node /workspace/migace/tests/field/ground/seed.mjs"
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"

echo "=== Play 9 (corrected): lock held for two minutes, with line-by-line timestamps ==="

# Build a fresh database at 1.3.0
db="bookshop_p9_lock"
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

# Start a second session that will hold a lock on order_item for two minutes
echo "=== Starting second session that holds a lock on order_item ==="
psql -h /workspace/pgrun -U postgres -d "${db}" <<'EOF' &
begin;
-- Write to order_item to create a transaction
update order_item set price_cents = price_cents where id = 1;
-- Hold the lock for two minutes
lock table order_item in access exclusive mode;
-- Wait for two minutes
select pg_sleep(120);
commit;
EOF
HOLDER_PID=$!
echo "Second session PID: ${HOLDER_PID}"

# Give the second session time to start and hold the lock
sleep 2

# Record the start time
START_TIME=$(date +%s)
echo "Start time: ${START_TIME}"

# Start the upgrade with line-by-line timestamps
echo "=== Starting upgrade with timestamps ==="
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | \
  while IFS= read -r l; do printf '%(%T)T %s\n' -1 "$l"; done > /workspace/logs/p9_runner.log &
RUNNER_PID=$!
echo "Runner PID: ${RUNNER_PID}"

# Wait for the runner to finish (or timeout after 3 minutes)
echo "=== Waiting for runner (max 3 minutes) ==="
timeout 180 bash -c "while kill -0 $RUNNER_PID 2>/dev/null; do sleep 1; done" || true

# Check if the runner is still running
if kill -0 $RUNNER_PID 2>/dev/null; then
  echo "Runner still running after 3 minutes, killing it"
  kill -9 $RUNNER_PID 2>/dev/null || true
fi

# Read the runner output
echo "=== Runner output with timestamps ==="
cat /workspace/logs/p9_runner.log

# Kill the lock holder
echo "=== Killing lock holder ==="
kill -9 $HOLDER_PID 2>/dev/null || true
wait $HOLDER_PID 2>/dev/null || true

# Now try the same with psql
echo ""
echo "=== Now trying with psql ==="
# Reset the database
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
$PSQL -d postgres -c "drop database if exists ${db}"
$PSQL -c "create database ${db}"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.3.0/migace/migration-script-pg.sql > /dev/null 2>&1
$SEED "$db" grown 42 > /dev/null
$PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true

# Start a second session that will hold a lock
echo "=== Starting second session (psql version) ==="
psql -h /workspace/pgrun -U postgres -d "${db}" <<'EOF' &
begin;
update order_item set price_cents = price_cents where id = 1;
lock table order_item in access exclusive mode;
select pg_sleep(120);
commit;
EOF
HOLDER_PID2=$!
echo "Second session PID: ${HOLDER_PID2}"

sleep 2

# Run the migration script with psql, with line-by-line timestamps
echo "=== Running migration script with psql, with timestamps ==="
START_TIME2=$(date +%s)
echo "psql start time: ${START_TIME2}"
psql -h /workspace/pgrun -U postgres -d "${db}" \
  -f $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | \
  while IFS= read -r l; do printf '%(%T)T %s\n' -1 "$l"; done > /workspace/logs/p9_psql.log &
PSQL_PID=$!
echo "psql PID: ${PSQL_PID}"

# Wait for a bit to see what it prints
sleep 30

# Check what's in the log so far
echo "=== psql output after 30 seconds ==="
cat /workspace/logs/p9_psql.log

# Kill the psql process
kill -9 $PSQL_PID 2>/dev/null || true
wait $PSQL_PID 2>/dev/null || true

# Kill the lock holder
echo "=== Killing lock holder ==="
kill -9 $HOLDER_PID2 2>/dev/null || true
wait $HOLDER_PID2 2>/dev/null || true

echo ""
echo "=== Play 9 done ==="