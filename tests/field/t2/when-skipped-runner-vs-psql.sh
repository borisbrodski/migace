#!/bin/bash
# T2 Qh (corrected): a when-skipped part that has since become runnable.
# The runner's status/dry-run say "would run", but migrate says "up to date" and does
# nothing; the same script with psql runs the part. M4.1-AC-30 is broken by the runner.
set -e
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
S174=/workspace/releases/bookshop2/1.7.4/migace/migration-script-pg.sql
DB=${1:-bookshop_a1}
cd "$(dirname "$0")/../.."

psql -h "${PGSOCKET:-/workspace/pgrun}" -U postgres -c "drop database if exists $DB" postgres >/dev/null 2>&1 || true
psql -h "${PGSOCKET:-/workspace/pgrun}" -U postgres -c "create database $DB" postgres >/dev/null 2>&1
$R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres "$S15" >/dev/null 2>&1
psql -h "${PGSOCKET:-/workspace/pgrun}" -U postgres -d "$DB" -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1 || true
node tests/field/ground/seed.mjs "$DB" small 42 >/dev/null 2>&1 || true

echo "### run 1.7.4 (part skipped)"
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres "$S174" 2>&1 | grep -E "when-false|Done"
echo "### developer creates the table the condition needs"
psql -h "${PGSOCKET:-/workspace/pgrun}" -U postgres -d "$DB" -c "create table nonexistent_table (id int)" 2>&1 | tail -1
echo "### runner status"; $R status --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres "$S174" 2>&1 | tail -4
echo "### runner dry-run"; $R migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres "$S174" 2>&1 | grep -E "when-false|part would run"
echo "### runner migrate"; $R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres "$S174" 2>&1 | tail -2
echo "### ledger after runner migrate"
psql -h "${PGSOCKET:-/workspace/pgrun}" -U postgres -d "$DB" -Atc "select part,state from mig_part_run where snippet_name like '2026%when-false'"
echo "### same script with psql"
psql -h "${PGSOCKET:-/workspace/pgrun}" -U postgres -d "$DB" -f "$S174" 2>&1 | grep -E "when-false|Done"
echo "### ledger after psql"
psql -h "${PGSOCKET:-/workspace/pgrun}" -U postgres -d "$DB" -Atc "select part,state from mig_part_run where snippet_name like '2026%when-false' order by id"
echo "### column when_false_flag exists now (psql created it)"
psql -h "${PGSOCKET:-/workspace/pgrun}" -U postgres -d "$DB" -Atc "select count(*) from information_schema.columns where table_name='customer' and column_name='when_false_flag'"
