#!/bin/bash
# T2 Pa cases: column rename, column drop, table rename — each with an admin view.
# The releases 1.6.0e (rename), 1.6.0f (drop), 1.6.0g (table rename) were made
# with mig make in /workspace/scratch/bookshop-pa-cases.
set -euo pipefail
export PATH=/home/agent/bin:$PATH PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql

setup_db() {
  local db=$1
  $PSQL -c "drop database if exists $db" postgres 2>/dev/null || true
  $PSQL -c "create database $db" postgres
  $R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S15 2>&1 | tail -1
  cd /workspace/migace
  node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1
  $PSQL -d $db -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1
  node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1
}

# --- Case 1: column rename (customer.name -> full_name) ---
echo "=== Pa1: column rename with admin view ==="
db=bookshop_pa_rename
setup_db $db
$PSQL -d $db -c "create view v_admin_names as select id, name from customer"
S16e=/workspace/releases/bookshop2/1.6.0e/migace/migration-script-pg.sql
$R migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16e
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16e
echo "view count: $($PSQL -d $db -Atc 'select count(*) from pg_class where relname='"'"'v_admin_names'"'"' and relkind='"'"'v'"'"'')"
echo "view def: $($PSQL -d $db -Atc 'select pg_get_viewdef('"'"'v_admin_names'"'"', true)')"
echo "column: $($PSQL -d $db -Atc 'select column_name from information_schema.columns where table_name='"'"'customer'"'"' and column_name in ('"'"'name'"'"','"'"'full_name'"'"')')"

# --- Case 2: column drop (customer.notes) ---
echo "=== Pa2: column drop with admin view ==="
db=bookshop_pa_drop
setup_db $db
$PSQL -d $db -c "create view v_admin_notes as select id, notes from customer where notes is not null"
S16f=/workspace/releases/bookshop2/1.6.0f/migace/migration-script-pg.sql
$R migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16f
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16f
echo "view count: $($PSQL -d $db -Atc 'select count(*) from pg_class where relname='"'"'v_admin_notes'"'"' and relkind='"'"'v'"'"'')"
echo "mig_log: $($PSQL -d $db -Atc 'select event from mig_log where event like '"'"'%view%'"'"'')"

# --- Case 3: table rename (review -> book_review) ---
echo "=== Pa3: table rename with admin view ==="
db=bookshop_pa_tablerename
setup_db $db
$PSQL -d $db -c "create view v_admin_reviews as select id, book_id, customer_id, stars from review"
S16g=/workspace/releases/bookshop2/1.6.0g/migace/migration-script-pg.sql
$R migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16g
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16g
echo "view count: $($PSQL -d $db -Atc 'select count(*) from pg_class where relname='"'"'v_admin_reviews'"'"' and relkind='"'"'v'"'"'')"
echo "view works: $($PSQL -d $db -Atc 'select count(*) from v_admin_reviews')"
echo "view def: $($PSQL -d $db -Atc 'select pg_get_viewdef('"'"'v_admin_reviews'"'"', true)')"
