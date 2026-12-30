#!/usr/bin/env bash
# tests/field/mistakes/hands-in-the-ledger.sh
# T4 point 2: "Hands in the ledger", small variant, each case on a fresh database
# at 1.4.0 with the upgrade to 1.5.0, where a part has failed.
#
# The failing part: 20261229-2050-recompute-order-totals, part fill-cents. It writes
# order_item.price_cents from the book's price for every item, in portions. On the
# small seed one book carries a price near INT_MAX (2147483646) and ten order_item
# rows carry prices that sum past INT_MAX within one order, so the trigger
# refresh_order_total overflows: "ERROR: integer out of range". The part fails, the
# ledger records state 'failed', and the next run retries it. This is a real, row-
# driven failure (a row in book / order_item breaks the part), reproducible from the
# committed seed with no hand editing of the script.
#
# Five administrator hands-in actions, each on its own database:
#   a) delete the row of the failed part in the ledger, then run the script again
#   b) run the statement of the part by hand, then the script
#   c) mark the part as done by hand without running it, then the script
#   d) restore a dump from before the upgrade into the same database, then the script
#   e) copy the half-upgraded database with createdb -T to a test system, upgrade the copy
#
# For each: what status, the dry run and the run say; where the database ends
# (schema-compare.sh against a fresh 1.5.0 install, and the rows); does the message
# tell the person what to do next.
#
# Folders come from variables, with the sandbox defaults:
#   PGHOST   PostgreSQL socket directory  (default /workspace/pgrun)
#   PGUSER   PostgreSQL user              (default postgres)
#   MIGACE_PASSWORD  the postgres password (the sandbox uses trust auth; set anyway)
#   RUNNER   the migace-runner binary
#   REL2     the bookshop2 releases directory
#
# The small seed needs ck_order_item_price dropped first (the seed writes price_cents=0
# on every 997th order_item, which the check rejects); the script does that.
set -uo pipefail

PGHOST="${PGHOST:-/workspace/pgrun}"
PGUSER="${PGUSER:-postgres}"
export PGUSER
PGHOST_ARG="-h $PGHOST"
export MIGACE_PASSWORD="${MIGACE_PASSWORD:-postgres}"
RUNNER="${RUNNER:-/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner}"
REL2="${REL2:-/workspace/releases/bookshop2}"
SCHEMA_COMPARE="$(cd "$(dirname "$0")/../t2" && pwd)/schema-compare.sh"
REPO_ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
SEED="$REPO_ROOT/tests/field/ground/seed.mjs"

S140="$REL2/1.4.0/migace/migration-script-pg.sql"
S150="$REL2/1.5.0/migace/migration-script-pg.sql"

say() { printf '%s\n' "$*"; }
hr()  { printf -- '------------------------------------------------------------\n'; }

psqlq() { psql $PGHOST_ARG -U "$PGUSER" -d "$1" -Atc "$2" 2>&1; }
psqlx() { psql $PGHOST_ARG -U "$PGUSER" -d "$1" -c "$2" 2>&1; }

runner() {
    MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" "$@" \
        --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user "$PGUSER" 2>&1
}

# Build a fresh database at 1.4.0, seed it, then run the 1.5.0 upgrade until the
# fill-cents part fails. Leaves $DB half upgraded with the failed part in the ledger.
# Args: <db-name>
make_failing() {
    DB="$1"
    psqlx postgres "drop database if exists $DB" >/dev/null 2>&1
    psqlx postgres "create database $DB" >/dev/null 2>&1
    MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes --install \
        --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user "$PGUSER" "$S140" >/dev/null 2>&1
    psqlx "$DB" "alter table order_item drop constraint ck_order_item_price" >/dev/null 2>&1
    (cd "$REPO_ROOT" && node "$SEED" "$DB" small 42) >/dev/null 2>&1
    # run the upgrade: fill-cents fails (integer out of range)
    MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes \
        --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user "$PGUSER" "$S150" >/dev/null 2>&1
}

# A fresh 1.5.0 install for schema comparison (same release, installed clean).
make_reference() {
    psqlx postgres "drop database if exists $1" >/dev/null 2>&1
    psqlx postgres "create database $1" >/dev/null 2>&1
    MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes --install \
        --url "jdbc:postgresql://127.0.0.1:5432/$1" --user "$PGUSER" "$S150" >/dev/null 2>&1
}

# Correct the rows so the part can run: the overflow is sum(quantity * price_cents)
# in the trigger refresh_order_total. The part writes order_item.price_cents from the
# book's price, so the correction must fix the book's price AND the order_item price.
correct_rows() {
    psqlx "$1" "update book set price_cents = 100 where price_cents > 1000000" 2>&1
    psqlx "$1" "update order_item set price_cents = 100 where price_cents > 1000000" 2>&1
}

# Show the three commands and the row state for the current $DB.
report_state() {
    say "  status:"
    runner status "$S150" | sed 's/^/    /'
    say "  dry run:"
    runner migrate --dry-run "$S150" | sed 's/^/    /'
    say "  run:"
    runner migrate --yes "$S150" | sed 's/^/    /'
    say "  rows: order_item with price_cents null = $(psqlq "$DB" 'select count(*) from order_item where price_cents is null'); fill-cents ledger = $(psqlq "$DB" "select state from mig_part_run where part='fill-cents' order by run_id desc limit 1")"
    say "  orders whose total_cents does not match the sum of quantity*price_cents = $(psqlq "$DB" "select count(*) from orders o where o.total_cents != (select coalesce(sum(i.quantity::bigint * i.price_cents::bigint), 0)::bigint from order_item i where i.order_id = o.id)")"
    say "  schema-compare vs fresh 1.5.0:"
    bash "$SCHEMA_COMPARE" "$DB" t4_ref150 2>&1 | sed 's/^/    /'
}

REF_DB=t4_ref150
say "Building the reference 1.5.0 install ($REF_DB) for the schema comparison."
make_reference "$REF_DB"

# ---------------------------------------------------------------------------
say ""
say "CASE a) An administrator deletes the row of the failed part in the ledger, and starts the script again."
hr
make_failing t4_a
DB=t4_a
say "  The failed part is in the ledger:"
psqlq "$DB" "select snippet_name, part, state from mig_part_run where part='fill-cents'" | sed 's/^/    /'
say "  Action: correct the rows, then delete the failed part's ledger row."
correct_rows "$DB"
psqlx "$DB" "delete from mig_part_run where part='fill-cents' and state='failed'" >/dev/null 2>&1
say "  Now status / dry run / run:"
report_state

# ---------------------------------------------------------------------------
say ""
say "CASE b) The administrator runs the statement of the part by hand, and then the script."
hr
make_failing t4_b
DB=t4_b
say "  Action: correct the rows, then run the part's own statement by hand, then the script."
correct_rows "$DB"
say "  Now status / dry run / run (the ledger still says failed, the script retries):"
report_state

# ---------------------------------------------------------------------------
say ""
say "CASE c) The administrator marks the part as done by hand without running it, and then the script."
hr
make_failing t4_c
DB=t4_c
say "  Action: set the failed part's ledger state to done (it did not really run)."
psqlx "$DB" "update mig_part_run set state='done', ended_at=now() where part='fill-cents' and state='failed'" >/dev/null 2>&1
say "  Now status / dry run / run (the ledger says done, so the script skips it):"
report_state
say "  Did fill-cents actually run? order_item rows still with the bad price: $(psqlq "$DB" 'select count(*) from order_item where price_cents >= 1000000')"
say "  orders whose total_cents is still 0 (the part should have recomputed them): $(psqlq "$DB" 'select count(*) from orders where total_cents = 0')"

# ---------------------------------------------------------------------------
say ""
say "CASE d) The administrator restores a dump from before the upgrade into the same database, and then the script."
hr
# Build a 1.4.0-only database, dump it, then make a half-upgraded database and restore the dump into it.
psqlx postgres "drop database if exists t4_d_pre" >/dev/null 2>&1
psqlx postgres "create database t4_d_pre" >/dev/null 2>&1
MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes --install \
    --url "jdbc:postgresql://127.0.0.1:5432/t4_d_pre" --user "$PGUSER" "$S140" >/dev/null 2>&1
psqlx t4_d_pre "alter table order_item drop constraint ck_order_item_price" >/dev/null 2>&1
(cd "$REPO_ROOT" && node "$SEED" t4_d_pre small 42) >/dev/null 2>&1
say "  Correcting the rows in the 1.4.0 dump database before the dump."
correct_rows t4_d_pre
pg_dump $PGHOST_ARG -U "$PGUSER" -Fc t4_d_pre -f /tmp/t4_d_pre.fc >/dev/null 2>&1
say "  Dumped the 1.4.0 state (t4_d_pre) with corrected rows before the upgrade."
# Now a half-upgraded database
make_failing t4_d
DB=t4_d
say "  Restoring the 1.4.0 dump into the half-upgraded database (pg_restore --clean)."
pg_restore $PGHOST_ARG -U "$PGUSER" -d "$DB" --clean --if-exists /tmp/t4_d_pre.fc 2>&1 | head -3 | sed 's/^/    /'
say "  Now status / dry run / run:"
report_state

# ---------------------------------------------------------------------------
say ""
say "CASE e) The administrator copies the database, half upgraded, with createdb -T to a test system and upgrades the copy."
hr
make_failing t4_e
DB=t4_e
say "  Correcting the rows before the copy."
correct_rows "$DB"
say "  Copying the half-upgraded database with createdb -T (the test system)."
psqlx postgres "drop database if exists t4_e_copy" >/dev/null 2>&1
createdb $PGHOST_ARG -U "$PGUSER" -T t4_e t4_e_copy 2>&1 | head -2 | sed 's/^/    /'
DB=t4_e_copy
say "  Upgrading the copy:"
say "  status / dry run / run:"
report_state

say ""
say "Done. All five cases played on the small variant, 1.4.0 -> 1.5.0."