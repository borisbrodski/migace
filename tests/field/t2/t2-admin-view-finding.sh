#!/bin/bash
# T2: the admin-view finding — status, dry-run, run, mig_log, psql dry run.
# Reproduces the case where a type-change part drops an administrator's view
# but status and dry-run do not mention it.
set -euo pipefail
export PATH=/home/agent/bin:$PATH PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
S16=/workspace/releases/bookshop2/1.6.0/migace/migration-script-pg.sql
db=bookshop_find_av

echo "=== setup: fresh DB at 1.5.0, seeded, admin view with comment and grant ==="
$PSQL -c "drop database if exists $db" postgres 2>/dev/null || true
$PSQL -c "create database $db" postgres
$R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S15 2>&1 | tail -1
cd /workspace/migace
node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1
$PSQL -d $db -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1
node tests/field/ground/seed.mjs $db small 42 >/dev/null 2>&1
$PSQL -d $db << 'SQL'
do $$ begin if not exists (select 1 from pg_roles where rolname='reporting') then create role reporting login; end if; end $$;
grant usage on schema public to reporting;
create view v_admin_emails as select id, email from customer;
comment on view v_admin_emails is 'Admin view: customer emails, do not drop';
grant select on v_admin_emails to reporting;
SQL

echo "=== status ==="
$R status --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16

echo "=== dry-run ==="
$R migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16

echo "=== fix long emails so the type change can succeed ==="
$PSQL -d $db -c "update customer set email = left(email, 20) where length(email) > 20"

echo "=== run ==="
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres $S16

echo "=== view after? ==="
$PSQL -d $db -Atc "select count(*) from pg_class where relname='v_admin_emails' and relkind='v'"

echo "=== mig_log ==="
$PSQL -d $db -c "select event, message from mig_log where event like '%view%'"

echo "=== logged text: can it be run as it stands? ==="
$PSQL -d $db -c "create view public.v_admin_emails as  SELECT id,
    email
   FROM customer;
grant SELECT on public.v_admin_emails to reporting" 2>&1
$PSQL -d $db -Atc "select coalesce(obj_description('v_admin_emails'::regclass,'pg_class'),'(no comment)')"
$PSQL -d $db -Atc "select count(*) from information_schema.role_table_grants where grantee='reporting'"

echo "=== psql dry run (fresh DB) ==="
db2=bookshop_find_av2
$PSQL -c "drop database if exists $db2" postgres 2>/dev/null || true
$PSQL -c "create database $db2" postgres
$R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/$db2" --user postgres $S15 2>&1 | tail -1
node tests/field/ground/seed.mjs $db2 small 42 >/dev/null 2>&1
$PSQL -d $db2 -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1
node tests/field/ground/seed.mjs $db2 small 42 >/dev/null 2>&1
$PSQL -d $db2 << 'SQL'
create view v_admin_emails as select id, email from customer;
comment on view v_admin_emails is 'Admin view: customer emails, do not drop';
grant select on v_admin_emails to reporting;
SQL
$PSQL -d $db2 -c "update customer set email = left(email, 20) where length(email) > 20"
PGOPTIONS="-c migace.parameters=dry_run -c migace.dry_run=yes" psql -X -q -h /workspace/pgrun -d $db2 -f $S16 2>&1 | grep -i "NOTICE\|view\|v_admin\|drop\|error\|dry" | tail -5
echo "=== view after psql dry run? ==="
$PSQL -d $db2 -Atc "select count(*) from pg_class where relname='v_admin_emails' and relkind='v'"
