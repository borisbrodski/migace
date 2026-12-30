#!/bin/bash
# Play 6a (corrected): kill -9 during create index concurrently (orders-add-ix-orders-currency)
#
# Recipe fix: a transaction that has WRITTEN to orders blocks the earlier
# orders-add-column-currency part too (it also takes ACCESS EXCLUSIVE on orders),
# so the kill never reaches the index part.
#
# Correct recipe: a repeatable-read transaction that only READS book. It does not
# block add-column (which locks orders only). But create index concurrently waits
# for all older snapshots before it can see consistent data — the old snapshot
# makes it wait for lock_timeout (default 5 s), then it fails with
# "canceling statement due to lock timeout" and leaves an invalid index behind.
#
# Small variant is enough: the index build waits for the snapshot regardless of
# table size, and small seeds in seconds instead of minutes.
#
# This script:
# 1. Builds 1.4.0 fresh, seeds small, drops check constraint (seed has price 0 rows)
# 2. Opens a repeatable-read reader on book (keeps old snapshot open)
# 3. Starts the 1.5.0 upgrade — add-column runs, then index waits
# 4. Kills the runner with kill -9 while the index build waits
# 5. Checks pg_index.indisvalid, pg_indexes
# 6. Restarts the upgrade (reader still there)
# 7. Checks pg_index again
# 8. Closes reader, restarts upgrade
# 9. Checks final state: index valid and present exactly once
# 10. Compares to reference

set -e
export PATH=/home/agent/bin:$PATH PGUSER=postgres

PSQL="psql -h /workspace/pgrun -U postgres -q"
SEED="node /workspace/migace/tests/field/ground/seed.mjs"
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"
COMPARE="/workspace/migace/tests/field/ground/compare-rows.sh"
LOG=/workspace/logs/play6a-run.log

echo "=== Play 6a (corrected): kill during create index concurrently, small variant ==="

# --- Build fresh database at 1.4.0 ---
db="bookshop_p6a"
echo "--- Building fresh database at 1.4.0 ---"
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
$PSQL -d postgres -c "drop database if exists ${db}"
$PSQL -c "create database ${db}"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql > /dev/null 2>&1
echo "1.4.0 installed"

# Drop check constraint before seeding (seed has rows with price 0)
$PSQL -d "${db}" -c "alter table order_item drop constraint if exists ck_order_item_price" > /dev/null 2>&1 || true
$PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
echo "Check constraint dropped, trigger disabled"

# Seed with small variant
$SEED "$db" small 42
echo "Seeded with small variant"

# Disable trigger again (seed may have re-enabled it)
$PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true

# --- Build reference at 1.5.0 ---
ref="bookshop_p6a_ref"
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${ref}' and pid <> pg_backend_pid()" > /dev/null 2>&1 || true
$PSQL -d postgres -c "drop database if exists ${ref}"
$PSQL -c "create database ${ref}"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${ref}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /dev/null 2>&1
$PSQL -d "${ref}" -c "alter table order_item drop constraint if exists ck_order_item_price" > /dev/null 2>&1 || true
$PSQL -d "${ref}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
$SEED "$ref" small 42 > /dev/null
$PSQL -d "${ref}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
# Apply the fill effect that 1.5.0 would have written
$PSQL -d "${ref}" -c "update order_item set price_cents = (select b.price_cents from book b where b.id = order_item.book_id)" > /dev/null 2>&1 || true
$PSQL -d "${ref}" -c "alter table order_item add constraint ck_order_item_price check (price_cents > 0)" > /dev/null 2>&1 || true
$PSQL -d "${ref}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
echo "Reference built"

# --- Open a repeatable-read reader on book (old snapshot, no write) ---
echo "--- Opening repeatable-read reader on book ---"
# The reader holds an old snapshot: begin isolation level repeatable read; select count(*) from book; pg_sleep(...)
# This does NOT lock orders, so add-column runs. But create index concurrently
# waits for all older snapshots, so it hits lock_timeout.
psql -h /workspace/pgrun -U postgres -d "${db}" <<'EOF' &
begin isolation level repeatable read;
select count(*) from book;
select pg_sleep(600);
commit;
EOF
READER_PID=$!
echo "Reader PID: ${READER_PID}"
sleep 3  # give reader time to start and hold snapshot

# --- Start the upgrade ---
echo "--- Starting upgrade to 1.5.0 ---"
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > "$LOG" 2>&1 &
RUNNER_PID=$!
echo "Runner PID: ${RUNNER_PID}"

# Wait for the index build to start waiting.
# add-column on small orders is near-instant; index build then waits for
# lock_timeout (default 5s). Kill at 4s to hit the waiting window.
sleep 4

# --- Check what's happening before we kill ---
echo "--- pg_stat_activity before kill ---"
$PSQL -d "${db}" -c "select pid, state, query, wait_event_type, wait_event, now() - xact_start as xact_age from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid() order by pid"
echo "--- pg_locks before kill ---"
$PSQL -d "${db}" -c "select l.pid, l.locktype, l.relation::regclass, l.mode, l.granted from pg_locks l where l.pid <> pg_backend_pid() and l.relation is not null order by l.pid"
echo "--- Runner log so far ---"
cat "$LOG" 2>/dev/null || echo "(empty)"

# --- Kill the runner ---
echo "--- Killing runner PID ${RUNNER_PID} ---"
kill -9 $RUNNER_PID
wait $RUNNER_PID 2>/dev/null || true

# --- Check ledger and pg_index right after the kill ---
echo "--- Ledger right after the kill ---"
$PSQL -d "${db}" -c "select id, outcome, fingerprint from mig_run order by id"
$PSQL -d "${db}" -c "select snippet_name, part, state from mig_part_run order by snippet_name, part"

echo "--- pg_index right after the kill (looking for ix_orders_currency) ---"
$PSQL -d "${db}" -c "select indexrelid::regclass, indisvalid, indrelid::regclass from pg_index where indexrelid::regclass::text like '%ix_orders_currency%'"
echo "--- pg_indexes right after the kill ---"
$PSQL -d "${db}" -c "select indexname from pg_indexes where tablename = 'orders' and indexname like '%currency%'"

# --- Restart the upgrade (reader still there) ---
# It will wait forever by design. Run in background, wait 8s to prove it waits, then kill.
echo "--- Restarting upgrade (reader still present) ---"
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > "$LOG.restart1" 2>&1 &
RESTART_PID=$!
echo "Restart runner PID: ${RESTART_PID}"
sleep 8
echo "--- Restart log (should show waiting) ---"
cat "$LOG.restart1" 2>/dev/null || echo "(empty)"
echo "--- Ledger during restart ---"
$PSQL -d "${db}" -c "select id, outcome, fingerprint from mig_run order by id"
$PSQL -d "${db}" -c "select snippet_name, part, state from mig_part_run order by snippet_name, part"
kill -9 $RESTART_PID 2>/dev/null || true
wait $RESTART_PID 2>/dev/null || true
echo "Restart exit code: (killed)"

# --- Close the reader: kill the shell AND terminate all server-side sessions on this database ---
echo "--- Closing reader ---"
kill -9 $READER_PID 2>/dev/null || true
wait $READER_PID 2>/dev/null || true
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null
sleep 2

# --- Restart the upgrade again (reader gone) ---
echo "--- Restarting upgrade (reader gone) ---"
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tee -a "$LOG"
FINAL_EXIT=$?
echo "Final exit code: ${FINAL_EXIT}"

echo "--- Ledger after final run ---"
$PSQL -d "${db}" -c "select id, outcome, fingerprint from mig_run order by id"
$PSQL -d "${db}" -c "select snippet_name, part, state from mig_part_run order by snippet_name, part"
echo "--- pg_index after final run ---"
$PSQL -d "${db}" -c "select indexrelid::regclass, indisvalid, indrelid::regclass from pg_index where indexrelid::regclass::text like '%ix_orders_currency%'"
echo "--- pg_indexes after final run ---"
$PSQL -d "${db}" -c "select indexname from pg_indexes where tablename = 'orders' and indexname like '%currency%'"

# --- Compare to reference ---
echo "--- Compare to reference ---"
$COMPARE "$db" "$ref" 2>&1 || true

echo ""
echo "=== Play 6a done ==="