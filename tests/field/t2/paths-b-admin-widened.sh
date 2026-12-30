#!/usr/bin/env bash
# paths-b-admin-widened.sh — T2 Paths b: a column the administrator made wider, and a
# later release that changes the same column, wider and narrower than theirs.
#
# Two sub-cases:
#   b1: admin widens email varchar(255)->varchar(500), release narrows to varchar(20).
#   b2: admin widens email varchar(255)->varchar(500), release widens to varchar(600).
set -u
export PATH=/home/agent/bin:$PATH PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql

setup_db() {
  local db=$1
  PGPASSWORD=postgres psql -h /workspace/pgrun -U postgres -c "drop database if exists $db" postgres >/dev/null 2>&1
  PGPASSWORD=postgres psql -h /workspace/pgrun -U postgres -c "create database $db" postgres >/dev/null 2>&1
  $R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S15 >/dev/null 2>&1
  cd /workspace/migace && node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1
  $PSQL -d "$db" -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1
  node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1
  $PSQL -d "$db" -c "alter table customer alter column email type varchar(500)" >/dev/null 2>&1
}

echo "=== b1: admin widens to 500, release narrows to 20 ==="
db=bookshop_paths_b
setup_db $db
echo "before: email width $($PSQL -d "$db" -Atc "select character_maximum_length from information_schema.columns where table_name='customer' and column_name='email'")"
S16=/workspace/releases/bookshop2/1.6.0/migace/migration-script-pg.sql
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16 2>&1 | grep -E "FAILED|done|value too long"
echo "after failure: email width $($PSQL -d "$db" -Atc "select character_maximum_length from information_schema.columns where table_name='customer' and column_name='email'")"
$PSQL -d "$db" -c "update customer set email = left(email, 20) where length(email) > 20" >/dev/null 2>&1
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16 2>&1 | grep -E "done|Done"
echo "after success: email width $($PSQL -d "$db" -Atc "select character_maximum_length from information_schema.columns where table_name='customer' and column_name='email'")"

echo
echo "=== b2: admin widens to 500, release widens to 600 ==="
db=bookshop_paths_b2
setup_db $db
echo "before: email width $($PSQL -d "$db" -Atc "select character_maximum_length from information_schema.columns where table_name='customer' and column_name='email'")"
$PSQL -d "$db" -c "update orders set ship_by = created_at::date where ship_by is null" >/dev/null 2>&1
S16C=/workspace/releases/bookshop2/1.6.0c/migace/migration-script-pg.sql
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16C 2>&1 | grep -E "done|Done"
echo "after: email width $($PSQL -d "$db" -Atc "select character_maximum_length from information_schema.columns where table_name='customer' and column_name='email'")"
