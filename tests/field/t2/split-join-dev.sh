#!/usr/bin/env bash
# tests/field/t2/split-join-dev.sh
# C3 (fixed): the table split, played as a developer with MIG-Ace, built from
# the committed fixtures beside this script (tests/field/t2/split-join-dev/).
# Nothing here depends on a scratch project or on a release that is not in the
# repository: the 1.5.0 baseline is a committed fixture (a schema-only dump,
# with the psql \restrict token stripped), the two split snippets are committed,
# and the split schema/ is committed.
#
# The script does two things:
#   1. the SPLIT — assemble the project from the fixtures, mig test, mig
#      compile, run, and check that the data survived (checksum before/after).
#   2. the JOIN — played with mig make (not by hand): the developer makes a
#      baseline of the split state, runs mig make against the joined schema,
#      fills the copy part by hand, compiles, runs, and checks that the data
#      survived the round trip. This is what the finding says the developer
#      has to do; the old version of this script ran the join as plain SQL and
#      said the join preserved the data, which was not proved with MIG-Ace.
#
# Variables (sandbox defaults):
#   PGHOST   PostgreSQL socket directory  (default /workspace/pgrun)
#   PGUSER   PostgreSQL user              (default postgres)
#   R        the MIG-Ace runner           (default /workspace/runner/...)
#   MIG      the mig CLI                  (default node_modules/.bin/mig)
set -euo pipefail
export PATH=/home/agent/bin:$PATH
export PGUSER="${PGUSER:-postgres}"

PGHOST="${PGHOST:-/workspace/pgrun}"
R="${R:-/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner}"
MIG="${MIG:-/workspace/migace/node_modules/.bin/mig}"
HERE="$(cd "$(dirname "$0")" && pwd)"
FIX="$HERE/split-join-dev"
LOG=/workspace/logs
mkdir -p "$LOG"

# The runner and mig need a password the database does not check (trust auth
# here); the value is a placeholder, never a real credential.
export MIGACE_PASSWORD="***"

# A small deterministic seed of the bookshop. The seed of the 1.5.0 baseline
# writes price_cents = 0 on every 997th order_item (seed.mjs), which the
# ck_order_item_price check rejects, so the check is dropped before seeding
# and the seed is run before the split (while customer is still one table).
seed_small() {
    local db="$1"
    psql -h "$PGHOST" -U "$PGUSER" -d "$db" \
        -c "alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1 || true
    (cd /workspace/migace && node tests/field/ground/seed.mjs "$db" small 42 >/dev/null 2>&1) || true
    psql -h "$PGHOST" -U "$PGUSER" -d "$db" \
        -c "update customer set notes = 'note-' || id::text" >/dev/null 2>&1
}

checksum() {  # checksum <db> <table>
    psql -h "$PGHOST" -U "$PGUSER" -d "$1" -Atc \
        "select count(*) || '|' || md5(string_agg(id::text || '|' || loyalty_level || '|' || coalesce(notes,''), ',' order by id)) from $2"
}

echo "=== 1. the split: assemble the project from the fixtures ==="
PROJ="$(mktemp -d /tmp/split-join-dev-proj.XXXXXX)"
mkdir -p "$PROJ/migrations" "$PROJ/schema" "$PROJ/baselines/1.5.0"
cp "$FIX/migace.yaml" "$PROJ/"
cp "$FIX"/schema/*.sql "$PROJ/schema/"
cp "$FIX/baselines/1.5.0/1.5.0.sql" "$PROJ/baselines/1.5.0/"
cp "$FIX"/snippets/*.yaml "$PROJ/migrations/"
echo "project: $PROJ"

echo "=== 2. a database at 1.5.0 (from the baseline dump), seeded ==="
DB=bookshop_split_dev
psql -h "$PGHOST" -U "$PGUSER" -c "drop database if exists $DB" postgres >/dev/null 2>&1
psql -h "$PGHOST" -U "$PGUSER" -c "create database $DB" postgres >/dev/null 2>&1
psql -h "$PGHOST" -U "$PGUSER" -d "$DB" -f "$FIX/baselines/1.5.0/1.5.0.sql" >/dev/null 2>&1
seed_small "$DB"
echo "seeded: $(psql -h "$PGHOST" -U "$PGUSER" -d "$DB" -Atc 'select count(*) from customer') customers"

echo "=== 3. checksum before (customer, one table) ==="
BEFORE=$(checksum "$DB" customer)
echo "before: $BEFORE"

echo "=== 4. mig test (the known FK/pkey problem: the test data for customer_profile has no matching customer row) ==="
( cd "$PROJ" && "$MIG" test --project . 2>&1 | tail -4 ) || true

echo "=== 5. mig compile ==="
( cd "$PROJ" && "$MIG" compile --project . 2>&1 | tail -2 )
SPLIT_SCRIPT="$PROJ/build/migace/migration-script-pg.sql"

echo "=== 6. run the split ==="
"$R" migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres "$SPLIT_SCRIPT" \
    > "$LOG/split-dev-run.log" 2>&1
echo "migrate: $(tail -1 "$LOG/split-dev-run.log")"

echo "=== 7. checksum after (customer_profile, the split moved the columns) ==="
AFTER_SPLIT=$(checksum "$DB" customer_profile)
echo "after (customer_profile): $AFTER_SPLIT"
if [ "$BEFORE" = "$AFTER_SPLIT" ]; then
    echo "MATCH: the split preserved the data"
else
    echo "MISMATCH: the split did NOT preserve the data"
fi

echo "=== 8. the join: a baseline of the split state, then mig make against the joined schema ==="
# A clean split-state database (no seed, no dropped check) for the join baseline,
# so mig make sees only the customer change and not the seeding noise.
SB="$(mktemp -d /tmp/split-join-state.XXXXXX)"
psql -h "$PGHOST" -U "$PGUSER" -c "drop database if exists bookshop_split_state" postgres >/dev/null 2>&1
psql -h "$PGHOST" -U "$PGUSER" -c "create database bookshop_split_state" postgres >/dev/null 2>&1
psql -h "$PGHOST" -U "$PGUSER" -d bookshop_split_state -f "$FIX/baselines/1.5.0/1.5.0.sql" >/dev/null 2>&1
"$R" migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/bookshop_split_state" --user postgres "$SPLIT_SCRIPT" >/dev/null 2>&1
pg_dump -h "$PGHOST" -U "$PGUSER" -d bookshop_split_state --schema-only --no-owner --no-privileges 2>/dev/null \
    | grep -v '^\\restrict \|^\\unrestrict ' > "$SB/join-baseline.sql"

JPROJ="$(mktemp -d /tmp/split-join-join.XXXXXX)"
mkdir -p "$JPROJ/migrations" "$JPROJ/schema" "$JPROJ/baselines/1.8.0"
cp "$FIX/join/migace.yaml" "$JPROJ/"
cp "$FIX/join"/schema/*.sql "$JPROJ/schema/"
cp "$SB/join-baseline.sql" "$JPROJ/baselines/1.8.0/1.8.0.sql"
echo "mig make --from 1.8.0 (the join diff):"
( cd "$JPROJ" && "$MIG" make --from 1.8.0 --no-llm --batch --project . 2>&1 | tail -6 ) || true

echo "=== 9. the developer fills the copy part (loyalty_level and notes come back from customer_profile) ==="
CUST_SNIPPET="$(ls "$JPROJ"/migrations/*customer.migql.yaml | head -1)"
python3 - "$CUST_SNIPPET" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
s = s.replace(
    '''      doc: |
        Fills the empty rows of the column customer.loyalty_level. Still to decide: Choose a value for the rows of customer that exist.
      todo: Choose a value for the rows of customer that exist
      do: update customer set loyalty_level = ? where loyalty_level is null''',
    '''      doc: |
        Fills the empty rows of the column customer.loyalty_level from the customer_profile table, which the split moved the values to.
      do: update customer set loyalty_level = (select loyalty_level from customer_profile where customer_profile.id = customer.id) where loyalty_level is null''')
s = s.replace(
    '''  - customer-add-column-notes:
      doc: Adds the column customer.notes.
      do: alter table customer add column notes varchar(500)''',
    '''  - customer-add-column-notes:
      doc: Adds the column customer.notes.
      do: alter table customer add column notes varchar(500)

  - customer-fill-notes:
      doc: Fills the empty rows of the column customer.notes from the customer_profile table.
      do: update customer set notes = (select notes from customer_profile where customer_profile.id = customer.id) where notes is null''')
open(p, 'w').write(s)
print("copy parts filled")
PY
( cd "$JPROJ" && "$MIG" compile --project . 2>&1 | tail -2 )
JOIN_SCRIPT="$JPROJ/build/migace/migration-script-pg.sql"

echo "=== 10. run the join on the split database ==="
"$R" migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres "$JOIN_SCRIPT" \
    > "$LOG/split-join-dev-run.log" 2>&1
echo "migrate: $(tail -1 "$LOG/split-join-dev-run.log")"

echo "=== 11. checksum after (customer, the join put the columns back) ==="
AFTER_JOIN=$(checksum "$DB" customer)
echo "after join (customer): $AFTER_JOIN"
if [ "$BEFORE" = "$AFTER_JOIN" ]; then
    echo "MATCH: the join (played with mig make) also preserved the data — full round trip"
else
    echo "MISMATCH: the join did NOT preserve the data"
fi

echo "=== 12. the joined schema equals a fresh 1.5.0 install (catalog) ==="
REF=bookshop_split_ref
psql -h "$PGHOST" -U "$PGUSER" -c "drop database if exists $REF" postgres >/dev/null 2>&1
psql -h "$PGHOST" -U "$PGUSER" -c "create database $REF" postgres >/dev/null 2>&1
psql -h "$PGHOST" -U "$PGUSER" -d "$REF" -f "$FIX/baselines/1.5.0/1.5.0.sql" >/dev/null 2>&1
bash "$HERE/schema-compare.sh" "$DB" "$REF" 2>&1 | grep -E "catalog comparison|dump comparison" || true

echo "=== done. projects: $PROJ (split), $JPROJ (join) ==="