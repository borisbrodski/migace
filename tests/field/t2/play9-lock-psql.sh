#!/bin/bash
# Play 9 with psql in place of the runner: a second session holds a lock on order_item
# for two minutes while the migration script runs with psql. What does psql print, and when?
set -e
export PATH=/home/agent/bin:$PATH PGUSER=postgres

PGHOST="${PGHOST:-/workspace/pgrun}"
PGUSER="${PGUSER:-postgres}"
ROOT="${ROOT:-/workspace}"
PSQL="psql -h $PGHOST -U $PGUSER -q"
SEED="node $ROOT/migace/tests/field/ground/seed.mjs"
REL="$ROOT/releases/bookshop2"
S13="$REL/1.3.0/migace/migration-script-pg.sql"
S15="$REL/1.5.0/migace/migration-script-pg.sql"
INSTALL_OPTS="-c migace.parameters=install -c migace.install=yes"

echo "=== Play 9 (psql): lock held for two minutes, migration runs with psql ==="

db="bookshop_p9psql_lock"
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
$PSQL -d postgres -c "drop database if exists ${db}"
$PSQL -c "create database ${db}"
PGOPTIONS="$INSTALL_OPTS" psql -h "$PGHOST" -U "$PGUSER" -d "$db" -f "$S13" > /dev/null 2>&1
echo "1.3.0 installed"
$SEED "$db" grown 42 > /dev/null
echo "Seeded with grown variant"
$PSQL -d "$db" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true

# Start a second session that holds a lock on order_item for two minutes.
echo "=== Starting second session that holds a lock on order_item ==="
psql -h "$PGHOST" -U "$PGUSER" -d "$db" <<'LOCKEOF' &
begin;
update order_item set price_cents = price_cents where id = 1;
lock table order_item in access exclusive mode;
select pg_sleep(120);
commit;
LOCKEOF
HOLDER_PID=$!
echo "Second session PID: ${HOLDER_PID}"
sleep 2

# Run the migration script with psql, with line-by-line timestamps.
echo "=== Running migration script with psql, with timestamps ==="
PGOPTIONS="$INSTALL_OPTS" psql -h "$PGHOST" -U "$PGUSER" -d "$db" -f "$S15" 2>&1 | \
  while IFS= read -r l; do printf '%(%T)T %s\n' -1 "$l"; done > "$ROOT/logs/p9psql.log" &
PSQL_PID=$!
echo "psql PID: ${PSQL_PID}"

# Wait up to 150 seconds.
echo "=== Waiting for psql (max 150 seconds) ==="
timeout 150 bash -c "while kill -0 $PSQL_PID 2>/dev/null; do sleep 1; done" || true

if kill -0 $PSQL_PID 2>/dev/null; then
  echo "psql still running after 150 seconds, killing it"
  kill -9 $PSQL_PID 2>/dev/null || true
fi

echo "=== psql output with timestamps ==="
cat "$ROOT/logs/p9psql.log"

# Kill the lock holder.
echo "=== Killing lock holder ==="
kill -9 $HOLDER_PID 2>/dev/null || true
wait $HOLDER_PID 2>/dev/null || true

echo ""
echo "=== Play 9 (psql) done ==="