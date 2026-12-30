#!/usr/bin/env bash
# Play: a data-preserving split and join, written by hand in the right order
# (create, copy, then drop), as a developer who wants to keep the rows.
# Point 3 of the reviewer's task. Observed 2026-12-30.
#
# The manual does not show how to split a table into two or join two into one while
# keeping the data. It shows the PATTERN in complete-example.md (create table, copy
# with update/insert-select, drop) for a column-to-table move, but not for a split
# or a join. The developer/index.md says "moving data from one column to another" is
# something "no tool can guess" — you write it yourself.
set -uo pipefail
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql

DB=bookshop_a3split
psql -h /workspace/pgrun -U postgres -c "drop database if exists $DB" postgres >/dev/null 2>&1
psql -h /workspace/pgrun -U postgres -c "create database $DB" postgres >/dev/null 2>&1
MIGACE_PASSWORD="***" $R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres "$S15" >/dev/null 2>&1
cd /workspace/migace && node tests/field/ground/seed.mjs $DB small 42 >/dev/null 2>&1
psql -h /workspace/pgrun -U postgres -d $DB -c "update customer set notes = 'note-' || id where notes is null" >/dev/null 2>&1

echo "=== BEFORE: count + checksum of loyalty_level, notes ==="
psql -h /workspace/pgrun -U postgres -d $DB -Atc "select count(*), count(loyalty_level), count(notes) from customer"
BEFORE=$(psql -h /workspace/pgrun -U postgres -d $DB -Atc "select md5(string_agg(id || '|' || coalesce(loyalty_level,'~') || '|' || coalesce(notes,'~'), ',' order by id)) from customer")
echo "checksum before: $BEFORE"

echo ""
echo "=== HAND-WRITTEN SPLIT (create, copy, drop) ==="
psql -h /workspace/pgrun -U postgres -d $DB << 'SQL'
create table customer_profile (
  customer_id bigint not null primary key,
  loyalty_level varchar(20) not null,
  notes text,
  constraint fk_customer_profile_customer foreign key (customer_id) references customer(id)
);
insert into customer_profile (customer_id, loyalty_level, notes)
select id, loyalty_level, notes from customer;
alter table customer drop column loyalty_level;
alter table customer drop column notes;
SQL

echo "=== after split: customer_profile count ==="
psql -h /workspace/pgrun -U postgres -d $DB -Atc "select count(*) from customer_profile"
AFTER_SPLIT=$(psql -h /workspace/pgrun -U postgres -d $DB -Atc "select md5(string_agg(customer_id || '|' || coalesce(loyalty_level,'~') || '|' || coalesce(notes,'~'), ',' order by customer_id)) from customer_profile")
echo "checksum after split (customer_profile): $AFTER_SPLIT"
[ "$AFTER_SPLIT" = "$BEFORE" ] && echo "SPLIT: data preserved (checksum matches)" || echo "SPLIT: MISMATCH"

echo ""
echo "=== HAND-WRITTEN JOIN (create columns, copy back, drop table) ==="
psql -h /workspace/pgrun -U postgres -d $DB << 'SQL'
alter table customer add column loyalty_level varchar(20);
alter table customer add column notes text;
update customer c
set loyalty_level = p.loyalty_level, notes = p.notes
from customer_profile p
where p.customer_id = c.id;
drop table customer_profile;
SQL

echo "=== after join: customer count + columns ==="
psql -h /workspace/pgrun -U postgres -d $DB -Atc "select count(*) from customer"
psql -h /workspace/pgrun -U postgres -d $DB -Atc "select column_name from information_schema.columns where table_name='customer' order by ordinal_position"
AFTER_JOIN=$(psql -h /workspace/pgrun -U postgres -d $DB -Atc "select md5(string_agg(id || '|' || coalesce(loyalty_level,'~') || '|' || coalesce(notes,'~'), ',' order by id)) from customer")
echo "checksum after join: $AFTER_JOIN"
[ "$AFTER_JOIN" = "$BEFORE" ] && echo "JOIN: full round-trip preserves data (checksum matches)" || echo "JOIN: MISMATCH"
echo "=== loyalty_level distribution after join ==="
psql -h /workspace/pgrun -U postgres -d $DB -Atc "select loyalty_level, count(*) from customer group by loyalty_level order by 1"
