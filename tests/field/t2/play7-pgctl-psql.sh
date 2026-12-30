#!/bin/bash
# Play 7 with psql in place of the runner: stop PostgreSQL mid-part, start, run again.
# The note's Step C, play 7, played with psql -f instead of the Java runner.
set -e
export PATH=/home/agent/bin:$PATH PGUSER=postgres

PGHOST="${PGHOST:-/workspace/pgrun}"
PGUSER="${PGUSER:-postgres}"
ROOT="${ROOT:-/workspace}"
PGDATA="${PGDATA:-/workspace/pgdata}"
PGPORT="${PGPORT:-5432}"
PSQL="psql -h $PGHOST -U $PGUSER -q"
SEED="node $ROOT/migace/tests/field/ground/seed.mjs"
REL="$ROOT/releases/bookshop2"
COMPARE="$ROOT/migace/tests/field/ground/compare-rows.sh"
S13="$REL/1.3.0/migace/migration-script-pg.sql"
S15="$REL/1.5.0/migace/migration-script-pg.sql"
INSTALL_OPTS="-c migace.parameters=install -c migace.install=yes"

echo "=== Play 7 (psql): stop PostgreSQL mid-part, start, run again ==="

# Reference database.
ref_db="bookshop_p7psql_ref"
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

db="bookshop_p7psql_grown"
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
$PSQL -d postgres -c "drop database if exists ${db}"
$PSQL -c "create database ${db}"
PGOPTIONS="$INSTALL_OPTS" psql -h "$PGHOST" -U "$PGUSER" -d "$db" -f "$S13" > /dev/null 2>&1
$SEED "$db" grown 42 > /dev/null
$PSQL -d "$db" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null
echo "Database ready"

# Start the upgrade with psql in the background.
PGOPTIONS="$INSTALL_OPTS" psql -h "$PGHOST" -U "$PGUSER" -d "$db" -f "$S15" > "$ROOT/logs/p7psql_run.log" 2>&1 &
PSQL_PID=$!

# Wait a moment, then stop PostgreSQL immediately.
sleep 2
echo "=== Stopping PostgreSQL with -m immediate ==="
pg_ctl -D "$PGDATA" stop -m immediate > /dev/null 2>&1 || true
sleep 1
wait $PSQL_PID 2>/dev/null || true

echo "=== PostgreSQL is down. Ledger in the data directory: ==="
# The ledger is in the database; we can't query it while PostgreSQL is down.
echo "=== Starting PostgreSQL again ==="
pg_ctl -D "$PGDATA" -l "$ROOT/logs/postgres.log" -o "-p $PGPORT -k $PGHOST -c listen_addresses=127.0.0.1" start > /dev/null 2>&1
sleep 2

echo "=== Running the script again with psql ==="
PGOPTIONS="$INSTALL_OPTS" psql -h "$PGHOST" -U "$PGUSER" -d "$db" -f "$S15" 2>&1 | tail -8

echo "=== Ledger after the second run ==="
$PSQL -d "$db" -c "select id, outcome, fingerprint from mig_run order by id" 2>&1

echo "=== Comparing with reference ==="
bash "$COMPARE" "$db" "$ref_db" 2>&1 | tail -3

echo ""
echo "=== Play 7 (psql) done ==="
