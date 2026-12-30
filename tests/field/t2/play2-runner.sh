#!/bin/bash
# Play 2: Every release of step A to the next one, and the oldest to the newest in one jump,
# on the small variant, with the runner (migace-runner). Three tries for the times.
set -e
export PATH=/home/agent/bin:$PATH PGUSER=postgres

PSQL="psql -h /workspace/pgrun -U postgres -q"
SEED="node /workspace/migace/tests/field/ground/seed.mjs"
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"
COMPARE="/workspace/migace/tests/field/ground/compare-rows.sh"

# Function: build a database at a given release + seed, with the trigger disabled.
# For 1.3.0: install 1.3.0 (no check), seed, disable trigger.
# For 1.4.0 or 1.5.0: we don't install fresh; we start from 1.3.0 and upgrade.
build_base() {
    local db=$1 release=$2
    $PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
    $PSQL -d postgres -c "drop database if exists ${db}"
    $PSQL -c "create database ${db}"
    # Always start from 1.3.0 (no check constraint)
    $RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.3.0/migace/migration-script-pg.sql > /dev/null 2>&1
    # Seed
    $SEED "$db" small 42 > /dev/null
    # Disable the trigger
    $PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null
}

# Function: run a migration with the runner and time it.
run_upgrade() {
    local db=$1 release=$2
    local start=$(date +%s%N)
    $RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/$release/migace/migration-script-pg.sql > /dev/null 2>&1
    local end=$(date +%s%N)
    echo $(( (end - start) / 1000000 ))
}

# Function: run a second migration (should say "up to date").
run_second() {
    local db=$1 release=$2
    $RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/$release/migace/migration-script-pg.sql 2>&1 | tail -1
}

echo "=== Play 2: upgrades with the runner, small variant, three tries ==="

# Build the reference database (fresh 1.5.0 install, seeded, fill applied by hand)
echo "=== Building reference database ==="
ref_db="bookshop_p2_runner_ref"
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${ref_db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
$PSQL -d postgres -c "drop database if exists ${ref_db}"
$PSQL -c "create database ${ref_db}"
# Install 1.5.0 with the runner
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${ref_db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql > /dev/null 2>&1
# Drop the check, seed, disable trigger, apply fill, add check back
$PSQL -d "${ref_db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1
$PSQL -d "${ref_db}" -c "alter table order_item drop constraint ck_order_item_price" > /dev/null 2>&1
$SEED "$ref_db" small 42 > /dev/null
$PSQL -d "${ref_db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1
$PSQL -d "${ref_db}" -c "update order_item set price_cents = (select b.price_cents from book b where b.id = order_item.book_id)" > /dev/null 2>&1
$PSQL -d "${ref_db}" -c "alter table order_item add constraint ck_order_item_price check (price_cents > 0)" > /dev/null 2>&1
echo "Reference database built: ${ref_db}"

# Step by step 1.3.0 -> 1.4.0
echo ""
echo "=== Step by step 1.3.0 -> 1.4.0, three tries ==="
for i in 1 2 3; do
    db="bookshop_p2_runner_s1_${i}"
    build_base "$db" "1.3.0"
    time_ms=$(run_upgrade "$db" "1.4.0")
    second_msg=$(run_second "$db" "1.4.0")
    echo "Try ${i}: ${time_ms} ms, second run: ${second_msg}"
    # Compare with reference (only the tables that should match at this point)
    # At 1.4.0, order_item differs because 1.4.0 only fills rows with wrong price, not all rows
    bash "$COMPARE" "$db" "$ref_db" 2>&1 | grep -E "TABLE|differ" | tail -2
done

# Step by step 1.4.0 -> 1.5.0
echo ""
echo "=== Step by step 1.4.0 -> 1.5.0, three tries ==="
for i in 1 2 3; do
    db="bookshop_p2_runner_s2_${i}"
    build_base "$db" "1.3.0"
    # First upgrade to 1.4.0
    $RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql > /dev/null 2>&1
    # Then upgrade to 1.5.0
    time_ms=$(run_upgrade "$db" "1.5.0")
    second_msg=$(run_second "$db" "1.5.0")
    echo "Try ${i}: ${time_ms} ms, second run: ${second_msg}"
    # Compare with reference
    bash "$COMPARE" "$db" "$ref_db" 2>&1 | grep -E "TABLE|differ" | tail -2
done

# Jump 1.3.0 -> 1.5.0
echo ""
echo "=== Jump 1.3.0 -> 1.5.0, three tries ==="
for i in 1 2 3; do
    db="bookshop_p2_runner_j_${i}"
    build_base "$db" "1.3.0"
    time_ms=$(run_upgrade "$db" "1.5.0")
    second_msg=$(run_second "$db" "1.5.0")
    echo "Try ${i}: ${time_ms} ms, second run: ${second_msg}"
    # Compare with reference
    bash "$COMPARE" "$db" "$ref_db" 2>&1 | grep -E "TABLE|differ" | tail -2
done

echo ""
echo "=== Play 2 done ==="