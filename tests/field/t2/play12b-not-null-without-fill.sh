#!/usr/bin/env bash
# play12b-not-null-without-fill.sh — T2 play 12b.
#
# A release that makes a column mandatory WITHOUT a fill part first. The developer
# takes the fill out (or the fill leaves rows over). Does the message name the part
# and the rows?
#
# Requirements: a small database at 1.5.0 with nulls in orders.ship_by, the runner,
# and the 1.6.0b release (only the not-null, no fill) in /workspace/releases/bookshop2/1.6.0b/.
set -u
export PATH=/home/agent/bin:$PATH PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
db=${1:-bookshop_p12b}
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S16B=/workspace/releases/bookshop2/1.6.0b/migace/migration-script-pg.sql

echo "=== 1. the database before ==="
echo "ship_by nulls: $($PSQL -d "$db" -Atc "select count(*) filter (where ship_by is null) from orders")"
echo "ship_by nullable: $($PSQL -d "$db" -Atc "select is_nullable from information_schema.columns where table_name='orders' and column_name='ship_by'")"
echo "fingerprint: $($PSQL -d "$db" -Atc "select value from mig_meta where key='fingerprint'")"

echo
echo "=== 2. the run: it fails on the not-null part ==="
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres "$S16B" 2>&1 | tail -8
echo "runner exit: ${PIPESTATUS[0]}"

echo
echo "=== 3. the state after the failure ==="
echo "ship_by nulls: $($PSQL -d "$db" -Atc "select count(*) filter (where ship_by is null) from orders")"
echo "ship_by nullable: $($PSQL -d "$db" -Atc "select is_nullable from information_schema.columns where table_name='orders' and column_name='ship_by'")"
$PSQL -d "$db" -c "select conname, convalidated from pg_constraint where conname = 'orders_ship_by_not_null'"
$PSQL -d "$db" -c "select part, state, error_message from mig_part_run where part like '%not-null%'"

echo
echo "=== 4. correct the rows by hand (the message names the part, not the rows) ==="
$PSQL -d "$db" -c "update orders set ship_by = created_at::date where ship_by is null"
echo "nulls now: $($PSQL -d "$db" -Atc "select count(*) filter (where ship_by is null) from orders")"

echo
echo "=== 5. the run goes on ==="
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres "$S16B" 2>&1 | tail -5
echo "runner exit: ${PIPESTATUS[0]}"

echo
echo "=== 6. the final state ==="
echo "ship_by nullable: $($PSQL -d "$db" -Atc "select is_nullable from information_schema.columns where table_name='orders' and column_name='ship_by'")"
echo "attnotnull: $($PSQL -d "$db" -Atc "select attnotnull from pg_attribute where attrelid = 'orders'::regclass and attname = 'ship_by'")"
echo "fingerprint: $($PSQL -d "$db" -Atc "select value from mig_meta where key='fingerprint'")"
$PSQL -d "$db" -Atc "select outcome from mig_run order by id desc limit 1"
