#!/usr/bin/env bash
# play12-value-the-next-release-cannot-take.sh — T2 play 12.
#
# On the grown variant, a value that the next release cannot take:
#   a) a text too long for a column that gets shorter (customer.email varchar(255) -> varchar(20))
#   b) a missing value where a column becomes mandatory (orders.ship_by date -> date not null)
#
# The developer's way: edit schema/, mig make, resolve the todos, mig release, mig compile.
# Then the upgrade on a grown database, the error message, the database state, the
# correction of the rows by hand, and the run that goes on.
#
# Requirements: a grown database at 1.5.0 (fingerprint s1:d00201...), the runner,
# the 1.6.0 release in /workspace/releases/bookshop2/1.6.0/, and the project at
# /workspace/scratch/bookshop-line2.
#
# NOTE on the 1.5.0 step: the grown seed puts book prices at the integer boundary
# (2147483647). The trigger trg_order_item_total recomputes orders.total_cents with
# quantity * price_cents, which overflows integer for 1556 rows. So the 1.5.0 upgrade
# (part fill-cents) needs the trigger disabled; it is re-enabled after. This is a
# workaround for the seed's boundary prices, not a product fix.
set -u
export PATH=/home/agent/bin:$PATH PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
db=${1:-bookshop_p12_longquery}
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
PROJ=/workspace/scratch/bookshop-line2
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
S16=/workspace/releases/bookshop2/1.6.0/migace/migration-script-pg.sql
MIG=/workspace/migace/node_modules/.bin/mig

echo "=== 1. the developer's way: edit schema, mig make, resolve todos, mig release ==="
cd "$PROJ"
# (the schema edit and mig make were done by hand; shown here for the record)
#   schema/101-generated.sql: email varchar(255) -> varchar(20); ship_by date -> date not null
#   mig make --no-llm --batch  -> 2 snippets, 2 todos
#   todo 1 (email): delete the todo line, confirm the type (no using)
#   todo 2 (ship_by): replace ? with cast(created_at as date), delete the todo line
#   mig release 1.6.0 --ha-relevant  -> releases/1.6.0.yaml, fingerprint s1:798a35...
#   mig compile  -> build/migace/migration-script-pg.sql
echo "1.6.0 release fingerprint:"
grep fingerprint releases/1.6.0.yaml

echo
echo "=== 2. the database before the 1.6.0 upgrade ==="
$PSQL -d "$db" -Atc "select value from mig_meta where key='fingerprint'"
echo "emails too long for varchar(20): $($PSQL -d "$db" -Atc "select count(*) from customer where length(email) > 20")"
echo "orders with null ship_by: $($PSQL -d "$db" -Atc "select count(*) from orders where ship_by is null")"

echo
echo "=== 3. the 1.6.0 upgrade: it fails on the too-long emails ==="
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres "$S16" 2>&1 | tail -8
echo "runner exit: ${PIPESTATUS[0]}"

echo
echo "=== 4. the database after the failure: as before, not half way ==="
echo "email column length (255 = rolled back): $($PSQL -d "$db" -Atc "select character_maximum_length from information_schema.columns where table_name='customer' and column_name='email'")"
echo "orders with null ship_by (62500 = fill never ran): $($PSQL -d "$db" -Atc "select count(*) filter (where ship_by is null) from orders")"
$PSQL -d "$db" -c "select part, state, error_message from mig_part_run where part like '%email%' or part like '%ship%'"

echo
echo "=== 5. correct the rows by hand (the message names the part, not the rows) ==="
$PSQL -d "$db" -c "update customer set email = left(email, 20) where length(email) > 20"
echo "emails too long now: $($PSQL -d "$db" -Atc "select count(*) from customer where length(email) > 20")"

echo
echo "=== 6. the run goes on ==="
$R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres "$S16" 2>&1 | tail -8
echo "runner exit: ${PIPESTATUS[0]}"

echo
echo "=== 7. the final state ==="
echo "email length: $($PSQL -d "$db" -Atc "select character_maximum_length from information_schema.columns where table_name='customer' and column_name='email'")"
echo "null ship_by: $($PSQL -d "$db" -Atc "select count(*) filter (where ship_by is null) from orders")"
echo "ship_by nullable: $($PSQL -d "$db" -Atc "select is_nullable from information_schema.columns where table_name='orders' and column_name='ship_by'")"
echo "fingerprint: $($PSQL -d "$db" -Atc "select value from mig_meta where key='fingerprint'")"
$PSQL -d "$db" -Atc "select outcome from mig_run order by id desc limit 1"