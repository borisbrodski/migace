#!/bin/bash
# T2 Changes: expect-rows and when parts.
# Tests the expect-rows bounds (right, too few, too many) and when conditions (true, false, error).

set -e
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres

R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
S172=/workspace/releases/bookshop2/1.7.2/migace/migration-script-pg.sql
S174=/workspace/releases/bookshop2/1.7.4/migace/migration-script-pg.sql
S175=/workspace/releases/bookshop2/1.7.5/migace/migration-script-pg.sql

echo "=== expect-rows: right number (329) ==="
psql -h /workspace/pgrun -U postgres -c "drop database if exists bookshop_expect_right" postgres 2>/dev/null || true
psql -h /workspace/pgrun -U postgres -c "create database bookshop_expect_right" postgres 2>&1 | tail -1
$R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/bookshop_expect_right" --user postgres $S15 2>&1 | tail -1
cd /workspace/migace
psql -h /workspace/pgrun -U postgres -d bookshop_expect_right -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1 || true
node tests/field/ground/seed.mjs bookshop_expect_right small 42 >/dev/null 2>&1 || true
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/bookshop_expect_right" --user postgres /workspace/releases/bookshop2/1.7.0/migace/migration-script-pg.sql 2>&1 | tail -4

echo "=== expect-rows: one too few (328) ==="
psql -h /workspace/pgrun -U postgres -c "drop database if exists bookshop_expect_few" postgres 2>/dev/null || true
psql -h /workspace/pgrun -U postgres -c "create database bookshop_expect_few" postgres 2>&1 | tail -1
$R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/bookshop_expect_few" --user postgres $S15 2>&1 | tail -1
psql -h /workspace/pgrun -U postgres -d bookshop_expect_few -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1 || true
node tests/field/ground/seed.mjs bookshop_expect_few small 42 >/dev/null 2>&1 || true
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/bookshop_expect_few" --user postgres $S172 2>&1 | grep -E "FAILED|changed|expect-rows" || true

echo "=== when: true, false, error ==="
psql -h /workspace/pgrun -U postgres -c "drop database if exists bookshop_when_all" postgres 2>/dev/null || true
psql -h /workspace/pgrun -U postgres -c "create database bookshop_when_all" postgres 2>&1 | tail -1
$R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/bookshop_when_all" --user postgres $S15 2>&1 | tail -1
psql -h /workspace/pgrun -U postgres -d bookshop_when_all -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1 || true
node tests/field/ground/seed.mjs bookshop_when_all small 42 >/dev/null 2>&1 || true
echo "--- status ---"
$R status --url "jdbc:postgresql://127.0.0.1:5432/bookshop_when_all" --user postgres $S174
echo "--- dry-run ---"
$R migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/bookshop_when_all" --user postgres $S174
echo "--- run ---"
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/bookshop_when_all" --user postgres $S174
echo "--- ledger ---"
psql -h /workspace/pgrun -U postgres -d bookshop_when_all -c "select snippet_name, part, state, error_code from mig_part_run where snippet_name like '2026%' order by id"

echo "=== when: error condition ==="
psql -h /workspace/pgrun -U postgres -c "drop database if exists bookshop_when_err" postgres 2>/dev/null || true
psql -h /workspace/pgrun -U postgres -c "create database bookshop_when_err" postgres 2>&1 | tail -1
$R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/bookshop_when_err" --user postgres $S15 2>&1 | tail -1
psql -h /workspace/pgrun -U postgres -d bookshop_when_err -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1 || true
node tests/field/ground/seed.mjs bookshop_when_err small 42 >/dev/null 2>&1 || true
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/bookshop_when_err" --user postgres $S175 2>&1 | grep -E "FAILED|division|error" || true
psql -h /workspace/pgrun -U postgres -d bookshop_when_err -c "select snippet_name, part, state, error_code, error_message from mig_part_run where snippet_name like '2026%' order by id"

echo "=== done ==="

echo "=== expect-rows: one too many (330), release 1.8.0 of its own ==="
psql -h /workspace/pgrun -U postgres -c "drop database if exists bookshop_expect_many" postgres 2>/dev/null || true
psql -h /workspace/pgrun -U postgres -c "create database bookshop_expect_many" postgres 2>&1 | tail -1
$R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/bookshop_expect_many" --user postgres $S15 2>&1 | tail -1
psql -h /workspace/pgrun -U postgres -d bookshop_expect_many -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1 || true
node tests/field/ground/seed.mjs bookshop_expect_many small 42 >/dev/null 2>&1 || true
S180=/workspace/releases/bookshop2/1.8.0/migace/migration-script-pg.sql
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/bookshop_expect_many" --user postgres $S180 2>&1 | grep -E "FAILED|changed|expect-rows|Stopped" || true
echo "--- rows after the failure (should be 0: the statement changed nothing) ---"
psql -h /workspace/pgrun -U postgres -d bookshop_expect_many -Atc "select count(*) from customer where test_flag"
echo "--- ledger ---"
psql -h /workspace/pgrun -U postgres -d bookshop_expect_many -c "select part, state, rows_changed from mig_part_run where snippet_name like '2026%' order by id"

echo "=== after the developer corrected the number: release 1.8.1 ==="
S181=/workspace/releases/bookshop2/1.8.1/migace/migration-script-pg.sql
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/bookshop_expect_many" --user postgres $S181 2>&1 | tail -5
echo "--- rows after the corrected run (should be 329) ---"
psql -h /workspace/pgrun -U postgres -d bookshop_expect_many -Atc "select count(*) from customer where test_flag"
echo "--- ledger after correction ---"
psql -h /workspace/pgrun -U postgres -d bookshop_expect_many -c "select part, state from mig_part_run where snippet_name like '2026%' order by id"
