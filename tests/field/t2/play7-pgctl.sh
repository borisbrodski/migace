#!/bin/bash
# Play 7: stop PostgreSQL in the middle of a part (pg_ctl stop -m immediate), start it,
# start the script again. The same questions as play 6.
set -e
export PATH=/home/agent/bin:$PATH PGUSER=postgres

PSQL="psql -h /workspace/pgrun -U postgres -q"
SEED="node /workspace/migace/tests/field/ground/seed.mjs"
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"
COMPARE="/workspace/migace/tests/field/ground/compare-rows.sh"

echo "=== Play 7: stop PostgreSQL in the middle of a part, grown variant ==="

# Build a grown database at 1.3.0
echo "=== Building grown database at 1.3.0 ==="
db="bookshop_p7_grown"
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
$PSQL -d postgres -c "drop database if exists ${db}"
$PSQL -c "create database ${db}"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.3.0/migace/migration-script-pg.sql > /dev/null 2>&1
echo "1.3.0 installed"

# Seed with grown variant
$SEED "$db" grown 42
echo "Seeded with grown variant"

# Disable the trigger
$PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null
echo "Trigger disabled"

# Build a reference database (fresh 1.5.0 install, seeded, fill applied by hand)
echo "=== Building reference database ==="
ref_db="bookshop_p7_ref"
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

# Start the upgrade in the background
echo "=== Starting the upgrade ==="
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /workspace/logs/p7_upgrade.log 2>&1 &
RUNNER_PID=$!

# Wait for the fill-cents part to start and run for a few seconds
# (The fill-cents part takes about 5 seconds on the grown variant, so sleep 3 to catch
# it mid-run before it completes)
sleep 3

# Check what's running in PostgreSQL
echo "=== pg_stat_activity during the run ==="
$PSQL -d "${db}" -c "select pid, state, query from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" 2>&1 | head -10 || true

# Stop PostgreSQL immediately
echo "=== Stopping PostgreSQL immediately ==="
pg_ctl -D /workspace/pgdata stop -m immediate > /dev/null 2>&1 || true
sleep 1

# Kill the runner if it's still alive
kill -9 $RUNNER_PID 2>/dev/null || true
wait $RUNNER_PID 2>/dev/null || true

# Start PostgreSQL again (with the right socket directory)
echo "=== Starting PostgreSQL ==="
pg_ctl -D /workspace/pgdata -l /workspace/logs/postgres.log -o "-p 5432 -k /workspace/pgrun -c listen_addresses=127.0.0.1" start > /dev/null 2>&1
sleep 3

# Check the ledger right after the restart
echo "=== Ledger right after the restart ==="
$PSQL -d "${db}" -c "select id, outcome, fingerprint from mig_run order by id" 2>&1 || true
$PSQL -d "${db}" -c "select snippet_name, part, state from mig_part_run order by snippet_name, part" 2>&1 | head -20 || true

# Start the script again
echo "=== Starting the script again ==="
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -5 || true

# Check the ledger after the second run
echo "=== Ledger after the second run ==="
$PSQL -d "${db}" -c "select id, outcome, fingerprint from mig_run order by id" 2>&1 || true

# Compare with reference
echo "=== Comparing with reference ==="
bash "$COMPARE" "$db" "$ref_db" 2>&1 | tail -3 || true

echo ""
echo "=== Play 7 done ==="