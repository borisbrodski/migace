#!/usr/bin/env bash
# paths-a-admin-view.sh — T2 Paths a: an administrator's view on a column that a later
# release changes.
#
# Two cases: a type change (1.6.0, customer.email varchar(255)->varchar(20)) and a
# not-null change (1.6.0b, orders.ship_by). PostgreSQL refuses the type change while
# a view uses the column; MIG-Ace drops the view, does the change, and does NOT recreate
# the view (it is not in schema/). The not-null change does not need the view dropped.
set -u
export PATH=/home/agent/bin:$PATH PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
S16=/workspace/releases/bookshop2/1.6.0/migace/migration-script-pg.sql
S16B=/workspace/releases/bookshop2/1.6.0b/migace/migration-script-pg.sql

echo "=== case 1: type change, view on the column ==="
db=bookshop_paths_a
PGPASSWORD=postgres psql -h /workspace/pgrun -U postgres -c "drop database if exists $db" postgres >/dev/null 2>&1
PGPASSWORD=postgres psql -h /workspace/pgrun -U postgres -c "create database $db" postgres >/dev/null 2>&1
$R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S15 >/dev/null 2>&1
cd /workspace/migace && node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1
$PSQL -d "$db" -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1
node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1
$PSQL -d "$db" -c "create view v_admin_emails as select id, email from customer"
echo "before: email length $($PSQL -d "$db" -Atc "select character_maximum_length from information_schema.columns where table_name='customer' and column_name='email'"), view count $($PSQL -d "$db" -Atc "select count(*) from pg_class where relname='v_admin_emails' and relkind='v'")"
# First run fails on long emails (the part rolls back, view stays)
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16 2>&1 | grep -E "view|FAILED|done"
echo "after failure: view count $($PSQL -d "$db" -Atc "select count(*) from pg_class where relname='v_admin_emails' and relkind='v'")"
# Correct the rows
$PSQL -d "$db" -c "update customer set email = left(email, 20) where length(email) > 20" >/dev/null 2>&1
# Re-run
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16 2>&1 | grep -E "view|done|Left"
echo "after success: email length $($PSQL -d "$db" -Atc "select character_maximum_length from information_schema.columns where table_name='customer' and column_name='email'"), view count $($PSQL -d "$db" -Atc "select count(*) from pg_class where relname='v_admin_emails' and relkind='v'")"
$PSQL -d "$db" -c "select event, left(message, 100) from mig_log where event like '%view%'"

echo
echo "=== case 2: not-null change, view on the column ==="
db=bookshop_paths_a2
PGPASSWORD=postgres psql -h /workspace/pgrun -U postgres -c "drop database if exists $db" postgres >/dev/null 2>&1
PGPASSWORD=postgres psql -h /workspace/pgrun -U postgres -c "create database $db" postgres >/dev/null 2>&1
$R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S15 >/dev/null 2>&1
cd /workspace/migace && node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1
$PSQL -d "$db" -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1
node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1
$PSQL -d "$db" -c "create view v_admin_ship as select id, ship_by from orders"
echo "before: view count $($PSQL -d "$db" -Atc "select count(*) from pg_class where relname='v_admin_ship' and relkind='v'")"
$PSQL -d "$db" -c "update orders set ship_by = created_at::date where ship_by is null" >/dev/null 2>&1
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16B 2>&1 | grep -E "view|done|Left|not-null"
echo "after: view count $($PSQL -d "$db" -Atc "select count(*) from pg_class where relname='v_admin_ship' and relkind='v'"), ship_by nullable $($PSQL -d "$db" -Atc "select is_nullable from information_schema.columns where table_name='orders' and column_name='ship_by'")"
