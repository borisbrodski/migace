#!/usr/bin/env bash
# play10-hand-changes.sh — Play 10: a database that somebody changed by hand before the upgrade.
#
# Three cases on the small variant, each on its own database at 1.4.0:
# 1. One extra index on a table of the bookshop (should be left alone per desired-schema.md:130)
# 2. One dropped index that the schema needs (ix_orders_customer from 1.4.0)
# 3. One extra column on a table of the bookshop
#
# For each: what do status, dry run and the run say? Does the run go through?
# What is in the schema afterwards?
#
# Run: bash /workspace/logs/play10-hand-changes.sh > /workspace/logs/play10.log 2>&1
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
B=/workspace/releases/bookshop2
SEED="node /workspace/migace/tests/field/ground/seed.mjs"
cd /workspace/migace || exit 1

say() { echo "[$(date +%H:%M:%S)] $*"; }

build() {  # build <db>: fresh small database at 1.4.0
  local db=$1
  $PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
  $PSQL -d postgres -c "drop database if exists ${db}"
  $PSQL -c "create database ${db}"
  $R migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
     ${B}/1.4.0/migace/migration-script-pg.sql > /dev/null 2>&1
  $SEED "${db}" small 42 > /dev/null 2>&1
  $PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1 || true
}

check_indexes() {  # check_indexes <db>: list bookshop indexes
  local db=$1
  $PSQL -d "${db}" -tc "select indexrelid::regclass from pg_index where indrelid::regclass::text in ('orders','order_item','customer','book','review','order_status') order by 1"
}

# ===== Case 1: extra index =====
db="bookshop_p10a"
say "=== Case 1: extra index ix_handmade on orders ==="
build "${db}"
say "${db}: built at 1.4.0"

$PSQL -d "${db}" -c "create index ix_handmade on orders (status_id)"
say "Created ix_handmade on orders (status_id)"

say "--- indexes before upgrade ---"
check_indexes "${db}"

say "--- status ---"
$R status --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
   ${B}/1.5.0/migace/migration-script-pg.sql 2>&1

say "--- dry run ---"
$R migrate --dry-run --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
   ${B}/1.5.0/migace/migration-script-pg.sql 2>&1

say "--- run ---"
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
   ${B}/1.5.0/migace/migration-script-pg.sql 2>&1

say "--- indexes after upgrade ---"
check_indexes "${db}"

say "--- extra index state ---"
$PSQL -d "${db}" -tc "select indexrelid::regclass, indisvalid from pg_index where indexrelid::regclass::text = 'ix_handmade'"

# ===== Case 2: dropped index =====
db="bookshop_p10b"
say ""
say "=== Case 2: drop ix_orders_customer (needed by schema) ==="
build "${db}"
say "${db}: built at 1.4.0"

$PSQL -d "${db}" -c "drop index ix_orders_customer"
say "Dropped ix_orders_customer"

say "--- indexes before upgrade ---"
check_indexes "${db}"

say "--- status ---"
$R status --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
   ${B}/1.5.0/migace/migration-script-pg.sql 2>&1

say "--- dry run ---"
$R migrate --dry-run --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
   ${B}/1.5.0/migace/migration-script-pg.sql 2>&1

say "--- run ---"
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
   ${B}/1.5.0/migace/migration-script-pg.sql 2>&1

say "--- indexes after upgrade ---"
check_indexes "${db}"

say "--- dropped index state (should be gone or recreated?) ---"
$PSQL -d "${db}" -tc "select indexrelid::regclass, indisvalid from pg_index where indexrelid::regclass::text = 'ix_orders_customer'"

# ===== Case 3: extra column =====
db="bookshop_p10c"
say ""
say "=== Case 3: extra column hand_made_flag on orders ==="
build "${db}"
say "${db}: built at 1.4.0"

$PSQL -d "${db}" -c "alter table orders add column hand_made_flag boolean default false"
say "Added hand_made_flag column to orders"

say "--- columns before upgrade ---"
$PSQL -d "${db}" -tc "select column_name from information_schema.columns where table_name = 'orders' order by ordinal_position"

say "--- status ---"
$R status --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
   ${B}/1.5.0/migace/migration-script-pg.sql 2>&1

say "--- dry run ---"
$R migrate --dry-run --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
   ${B}/1.5.0/migace/migration-script-pg.sql 2>&1

say "--- run ---"
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
   ${B}/1.5.0/migace/migration-script-pg.sql 2>&1

say "--- columns after upgrade ---"
$PSQL -d "${db}" -tc "select column_name from information_schema.columns where table_name = 'orders' order by ordinal_position"

say "--- extra column state ---"
$PSQL -d "${db}" -tc "select column_name, data_type from information_schema.columns where table_name = 'orders' and column_name = 'hand_made_flag'"

say "=== play10 done ==="