#!/usr/bin/env bash
# Play: two tables joined into one (customer_profile joined back into customer).
# Point 4 of the reviewer's task. Observed 2026-12-30.
#
# What this play does:
#   1. Takes a database at the split state (customer without loyalty_level/notes,
#      customer_profile with them, 1000 rows in customer_profile).
#   2. mig make generates the join (drop customer_profile; add loyalty_level + notes
#      back to customer; fill loyalty_level; set not null; add index).
#   3. An admin view v_admin_profile on customer_profile is set up before.
#   4. The join is run. It FAILS at the drop-table part: "cannot drop table
#      customer_profile because other objects depend on it" — the admin view.
#   5. The view is dropped manually, the join re-run, and succeeds.
#   6. Count + checksum of customer before and after.
#
# What it shows:
#   - A join via mig make does NOT carry the data across: customer_profile is dropped
#     and its rows are lost; customer.loyalty_level is filled with a uniform default
#     ('GOLD'), notes is left null.
#   - The drop-table part does NOT handle dependent views: it fails, unlike a column
#     drop which drops the view and names it. The developer must drop the view by hand.
#   - The dry run says nothing about the view (same silence).
#   - The core customer data (id, name, email, created_at) survives with the same
#     checksum.
set -euo pipefail
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres

R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
JOIN=/workspace/releases/bookshop2/1.7.8/migace/migration-script-pg.sql
# The database bookshop_split must be at the split state with data in customer_profile.
# (Run table-split.sh first, then populate customer_profile.)

echo "=== 1. state before: split, customer_profile populated ==="
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc "select count(*) from customer_profile" 2>/dev/null || {
  echo "customer_profile empty or missing — run table-split.sh and populate it first"; exit 1;
}

echo "=== 2. admin view on the table that goes ==="
psql -h /workspace/pgrun -U postgres -d bookshop_split << 'SQL'
drop view if exists v_admin_profile cascade;
create view v_admin_profile as select customer_id, loyalty_level, notes from customer_profile;
comment on view v_admin_profile is 'Admin view: customer profiles';
SQL
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc "select count(*) from v_admin_profile"

echo "=== 3. count + checksum before ==="
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc "select count(*), sum(id) from customer"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select md5(string_agg(id||'|'||name||'|'||coalesce(email,'')||'|'||created_at::text, ',' order by id)) from customer"

echo "=== 4. dry run: silent about the view ==="
PGOPTIONS="-c migace.parameters=dry_run -c migace.dry_run=yes" MIGACE_PASSWORD="${PW:-***}" \
  $R migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/bookshop_split" --user postgres "$JOIN" 2>&1 | tail -4

echo "=== 5. run the join — FAILS at drop-table (the view depends on it) ==="
MIGACE_PASSWORD="${PW:-***}" $R migrate --yes \
  --url "jdbc:postgresql://127.0.0.1:5432/bookshop_split" --user postgres "$JOIN" 2>&1 | tail -5

echo "=== 6. drop the view by hand, re-run ==="
psql -h /workspace/pgrun -U postgres -d bookshop_split -c "drop view if exists v_admin_profile" 2>&1
MIGACE_PASSWORD="${PW:-***}" $R migrate --yes \
  --url "jdbc:postgresql://127.0.0.1:5432/bookshop_split" --user postgres "$JOIN" 2>&1 | tail -4

echo "=== 7. after state ==="
echo "customer columns:"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select column_name from information_schema.columns where table_name='customer' order by ordinal_position"
echo "customer_profile (dropped):"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select count(*) from pg_class where relname='customer_profile' and relkind='r'"
echo "loyalty_level values (filled with the default, not the old data):"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select loyalty_level, count(*) from customer group by loyalty_level"
echo "customer count + checksum after:"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc "select count(*), sum(id) from customer"
psql -h /workspace/pgrun -U postgres -d bookshop_split -Atc \
  "select md5(string_agg(id||'|'||name||'|'||coalesce(email,'')||'|'||created_at::text, ',' order by id)) from customer"