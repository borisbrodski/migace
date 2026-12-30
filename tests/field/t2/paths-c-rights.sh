#!/usr/bin/env bash
# paths-c-rights.sh — T2 Paths c: rights given to a role of reporting, and a release
# that replaces a view and changes a column. Are the rights there afterwards?
#
# The manual promises that permissions on views are kept (views-functions-triggers.md:158).
# This test also checks table and column grants, which the manual does not explicitly promise.
set -u
export PATH=/home/agent/bin:$PATH PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
S16D=/workspace/releases/bookshop2/1.6.0d/migace/migration-script-pg.sql

db=bookshop_paths_c
echo "=== set up ==="
PGPASSWORD=postgres psql -h /workspace/pgrun -U postgres -c "drop database if exists $db" postgres >/dev/null 2>&1
PGPASSWORD=postgres psql -h /workspace/pgrun -U postgres -c "create database $db" postgres >/dev/null 2>&1
$R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S15 >/dev/null 2>&1
cd /workspace/migace && node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1
$PSQL -d "$db" -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1
node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1

echo "=== grants before ==="
$PSQL -d "$db" -c "drop role if exists reporting" >/dev/null 2>&1
$PSQL -d "$db" -c "create role reporting login password 'test123'" >/dev/null 2>&1
$PSQL -d "$db" -c "grant usage on schema public to reporting" >/dev/null 2>&1
$PSQL -d "$db" -c "grant select on book, customer, orders to reporting" >/dev/null 2>&1
$PSQL -d "$db" -c "grant select on v_order_totals, v_top_customers to reporting" >/dev/null 2>&1
$PSQL -d "$db" -c "grant select (email) on customer to reporting" >/dev/null 2>&1
echo "table grants: $($PSQL -d "$db" -Atc "select count(*) from information_schema.role_table_grants where grantee='reporting'")"
echo "column grants: $($PSQL -d "$db" -Atc "select count(*) from information_schema.column_privileges where grantee='reporting'")"

echo "=== fill ship_by nulls and run 1.6.0d ==="
$PSQL -d "$db" -c "update orders set ship_by = created_at::date where ship_by is null" >/dev/null 2>&1
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16D 2>&1 | grep -E "view|done|Done"

echo "=== grants after ==="
echo "table grants: $($PSQL -d "$db" -Atc "select count(*) from information_schema.role_table_grants where grantee='reporting'")"
echo "column grants: $($PSQL -d "$db" -Atc "select count(*) from information_schema.column_privileges where grantee='reporting'")"
$PSQL -d "$db" -c "select grantee, table_name, privilege_type from information_schema.role_table_grants where grantee='reporting' order by table_name"

echo "=== reporting role works ==="
$PSQL -d "$db" -c "set role reporting; select count(*) from book"
$PSQL -d "$db" -c "set role reporting; select count(*) from v_top_customers"
$PSQL -d "$db" -c "set role reporting; insert into book (title) values ('test')" 2>&1 | tail -1
