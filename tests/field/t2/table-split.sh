#!/usr/bin/env bash
# Play: a table split in two (customer into customer + customer_profile).
# Point 4 of the reviewer's task. Observed 2026-12-30.
#
# What this play does:
#   1. Builds a scratch project (bookshop-split-join) with a 1.5.0 baseline and a
#      schema/ that splits customer into customer + customer_profile.
#   2. mig make generates the split migration (drop index, drop loyalty_level,
#      drop notes from customer; create customer_profile with those columns).
#   3. mig test is run (it FAILS: the generated testdata for customer_profile
#      collides — see the finding t2-migmake-testdata-fk-pkey.md).
#   4. The split is released (1.7.7) and run on a seeded database (bookshop_split).
#   5. An admin view v_admin_loyalty on customer.loyalty_level is set up before.
#   6. Count + checksum of customer before and after.
#
# What it shows:
#   - The split runs: customer loses loyalty_level and notes; customer_profile is
#     created. The admin view v_admin_loyalty is dropped (the run names it).
#   - The data in the moved columns is LOST: customer_profile is created empty
#     (0 rows), the loyalty_level and notes values do not move across.
#   - The dry run says nothing about the view (same silence as the admin-view finding).
#   - mig test fails on the generated testdata (duplicate key, then foreign key).
set -euo pipefail
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres

R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
MIG=/workspace/migace/node_modules/.bin/mig
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
SPLIT=/workspace/releases/bookshop2/1.7.7/migace/migration-script-pg.sql
PROJ=/workspace/scratch/bookshop-split-join

echo "=== 1. database at 1.5.0, seeded ==="
psql -h /workspace/pgrun -U postgres -c "drop database if exists bookshop_split" postgres >/dev/null 2>&1
psql -h /workspace/pgrun -U postgres -c "create database bookshop_split" postgres >/dev/null 2>&1
MIGACE_PASSWORD="${PW:-***}" $R migrate --yes --install \
  --url "jdbc:postgresql://127.0.0.1:5432/bookshop_split" --user postgres "$S15" 2>&1 | tail -1
psql -h /workspace/pgrun -U postgres -d bookshop_split \
  -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1 || true
cd /workspace/migace && node tests/field/ground/seed.mjs bookshop_split small 42 >/dev/null 2>&1 || true

echo "=== 2. admin view on the column that goes ==="
psql -h /workspace/pgrun -U postgres -d bookshop_split << 'SQL'
drop view if exists v_admin_loyalty cascade;
create view v_admin_loyalty as select id, name, loyalty_level from customer;
comment on view v_admin_loyalty is 'Admin view: loyalty levels';
SQL

echo "=== 3. count + checksum before ==="
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select count(*), min(id), max(id), sum(id) from customer"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select md5(string_agg(id||'|'||name||'|'||coalesce(email,'')||'|'||created_at::text, ',' order by id)) from customer"

echo "=== 4. mig make generated the split (in the scratch project) ==="
echo "    snippets: migrations/20261230-0024-customer (drop index, drop loyalty_level, drop notes)"
echo "              migrations/20261230-0025-customer-profile (create table, fk, index)"

echo "=== 5. mig test (fails on generated testdata — see finding) ==="
$MIG test --project "$PROJ" 2>&1 | tail -4 || true

echo "=== 6. dry run: silent about the view ==="
PGOPTIONS="-c migace.parameters=dry_run -c migace.dry_run=yes" MIGACE_PASSWORD="${PW:-***}" \
  $R migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/bookshop_split" --user postgres "$SPLIT" 2>&1 | tail -4

echo "=== 7. run the split ==="
MIGACE_PASSWORD="${PW:-***}" $R migrate --yes \
  --url "jdbc:postgresql://127.0.0.1:5432/bookshop_split" --user postgres "$SPLIT" 2>&1 | tail -6

echo "=== 8. after state ==="
echo "customer columns:"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select column_name from information_schema.columns where table_name='customer' order by ordinal_position"
echo "customer_profile columns:"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select column_name from information_schema.columns where table_name='customer_profile' order by ordinal_position"
echo "customer_profile rows (the data did NOT move):"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc "select count(*) from customer_profile"
echo "admin view (dropped):"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select count(*) from pg_class where relname='v_admin_loyalty' and relkind='v'"
echo "customer count + checksum after:"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select count(*), min(id), max(id), sum(id) from customer"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select md5(string_agg(id||'|'||name||'|'||coalesce(email,'')||'|'||created_at::text, ',' order by id)) from customer"