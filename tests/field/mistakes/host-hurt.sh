#!/usr/bin/env bash
# tests/field/mistakes/host-hurt.sh
# T4 points 5 and 6: two plays that can hurt a host.
#
# Point 5: an upgrade that fails at two different parts. Two snippets, each with a
# mistake; two bad rows in two tables. The repair corrects both. Played: broken at
# the first part only, and broken at the second after the administrator corrected
# the first by hand. Does mig test know the second one?
#
# Point 6: a data part that is not repeatable and ran half. A part with batch that
# adds something to a number (price_cents = price_cents + 100), killed with kill -9
# in the middle, and started again. Is any row raised twice? Count it. Then the same
# part without batch. What does the manual ask of the author, and does mig make,
# mig compile or mig test warn?
#
# Run: bash tests/field/mistakes/host-hurt.sh
set -u

PGHOST="${PGHOST:-/workspace/pgrun}"
PGHOST_TCP="${PGHOST_TCP:-127.0.0.1}"
PGPORT="${PGPORT:-5432}"
RUNNER="${RUNNER:-/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner}"
REPO="$(cd "$(dirname "$0")/../../.." && pwd)"
MIG="$REPO/node_modules/.bin/mig"
BASE="$REPO/examples/bookshop"
MIGACE_PASSWORD="${MIGACE_PASSWORD:-postgres}"

say() { printf '%s\n' "$*"; }
psqlx() { psql -h "$PGHOST" -U postgres -d "$1" -c "$2" 2>&1; }
psqlq() { psql -h "$PGHOST" -U postgres -d "$1" -Atc "$2" 2>&1; }
drop() { psql -h "$PGHOST" -U postgres -c "drop database if exists $1" >/dev/null 2>&1; }
create() { psql -h "$PGHOST" -U postgres -c "create database $1" >/dev/null 2>&1; }
run() {
    local db="$1" script="$2"; shift 2
    MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes "$@" \
        --url "jdbc:postgresql://$PGHOST_TCP:$PGPORT/$db" --user postgres "$script" 2>&1
}

# =====================================================================================
# Point 5: an upgrade that fails at two different parts
# =====================================================================================
say "=== POINT 5: an upgrade that fails at two different parts ==="
say ""

# Build the project: 1.3.0 bookshop, 1.4.0 harmless, 1.5.0 mistake #1 (book stock
# check), 1.6.0 mistake #2 (order total check), 1.7.0 repair for both.
DIR5="$(mktemp -d /tmp/host-hurt-5.XXXXXX)"
cp -r "$BASE"/. "$DIR5"/
mkdir -p "$DIR5/.."

# 1.3.0: release the bookshop as it is.
(cd "$DIR5" && "$MIG" release 1.3.0 >/dev/null 2>&1)

# 1.4.0: one harmless snippet.
cat > "$DIR5/migrations/20261101-0900-book-language.migql.yaml" <<'EOF'
migration: 20261101-0900-book-language
uid: 01JM0000000000000000000001
doc: A book says in which language it is written.

parts:
  - add-language:
      do: alter table book add column language varchar(2)

testdata:
  - table: book
    fill: all
EOF
sed -i 's/  stock       integer       not null,/  stock       integer       not null,\n  language    varchar(2),/' "$DIR5/schema/101-generated.sql"
(cd "$DIR5" && "$MIG" release 1.4.0 >/dev/null 2>&1 && "$MIG" compile >/dev/null 2>&1)
cp "$DIR5/build/migace/migration-script-pg.sql" "$DIR5/../script-1.4.0.sql"

# 1.5.0: mistake #1 — a check that no book's stock is negative.
cat > "$DIR5/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
migration: 20261201-0900-book-stock-check
uid: 01JM0000000000000000000040
doc: The stock of a book is never negative.

parts:
  - stock-not-negative:
      phase: finish
      constraint-add-check:
        name: ck_book_stock
        table: book
        check: stock >= 0
EOF
sed -i 's/  constraint ck_book_price check (price_cents >= 0)/  constraint ck_book_price check (price_cents >= 0),\n  constraint ck_book_stock check (stock >= 0)/' "$DIR5/schema/101-generated.sql"
(cd "$DIR5" && "$MIG" release 1.5.0 >/dev/null 2>&1 && "$MIG" compile >/dev/null 2>&1)
cp "$DIR5/build/migace/migration-script-pg.sql" "$DIR5/../script-1.5.0.sql"

# 1.6.0: mistake #2 — a check that no order's total is negative.
cat > "$DIR5/migrations/20261202-0900-order-total-check.migql.yaml" <<'EOF'
migration: 20261202-0900-order-total-check
uid: 01JM0000000000000000000041
doc: The total of an order is never negative.

parts:
  - total-not-negative:
      phase: finish
      constraint-add-check:
        name: ck_order_total
        table: orders
        check: total_cents >= 0
EOF
sed -i 's/  constraint fk_orders_status foreign key (status_id) references order_status/  constraint fk_orders_status foreign key (status_id) references order_status,\n  constraint ck_order_total check (total_cents >= 0)/' "$DIR5/schema/101-generated.sql"
(cd "$DIR5" && "$MIG" release 1.6.0 >/dev/null 2>&1 && "$MIG" compile >/dev/null 2>&1)
cp "$DIR5/build/migace/migration-script-pg.sql" "$DIR5/../script-1.6.0.sql"

# 1.7.0: the repair — fix both mistakes.
cat > "$DIR5/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
migration: 20261201-0900-book-stock-check
uid: 01JM0000000000000000000040
doc: The stock of a book is never negative.
changed: A book with a negative stock stopped the check. Such a stock is set to 0 first.

parts:
  - stock-floor:
      phase: finish
      do: update book set stock = 0 where stock < 0
  - stock-not-negative:
      phase: finish
      constraint-add-check:
        name: ck_book_stock
        table: book
        check: stock >= 0
EOF
cat > "$DIR5/migrations/20261202-0900-order-total-check.migql.yaml" <<'EOF'
migration: 20261202-0900-order-total-check
uid: 01JM0000000000000000000041
doc: The total of an order is never negative.
changed: An order with a negative total stopped the check. Such a total is set to 0 first.

parts:
  - total-floor:
      phase: finish
      do: update orders set total_cents = 0 where total_cents < 0
  - total-not-negative:
      phase: finish
      constraint-add-check:
        name: ck_order_total
        table: orders
        check: total_cents >= 0
EOF
(cd "$DIR5" && "$MIG" compile >/dev/null 2>&1)
cp "$DIR5/build/migace/migration-script-pg.sql" "$DIR5/../script-repair.sql"

say "=== mig test on the project before the repair is released ==="
(cd "$DIR5" && "$MIG" test --project . 2>&1)

# Installation 1: broken at the first part only.
say ""
say "=== installation 1: broken at the first part only ==="
DB51=t4hh_51
drop "$DB51"; create "$DB51"
run "$DB51" "$DIR5/../script-1.4.0.sql" --install >/dev/null 2>&1
psql -h "$PGHOST" -U postgres -d "$DB51" -c "insert into book (id, title, author, price_cents, stock) values (900001, 'Bad stock', 'Author', 100, -1)" >/dev/null 2>&1
say "  the upgrade to 1.5.0 fails at the stock check:"
run "$DB51" "$DIR5/../script-1.5.0.sql" 2>&1 | grep -E "FAILED|violated|ERROR|Done" | head -3
say "  the upgrade to 1.6.0 (the second mistake): does it run?"
run "$DB51" "$DIR5/../script-1.6.0.sql" 2>&1 | grep -E "FAILED|violated|ERROR|Done|already" | head -3
say "  the ledger: which parts are done or failed?"
psqlq "$DB51" "select snippet_name, part, state from mig_part_run where state != 'done' order by snippet_name" | head -10
drop "$DB51"

# Installation 2: broken at the second part after the first was corrected by hand.
say ""
say "=== installation 2: broken at the second part after the first was corrected by hand ==="
DB52=t4hh_52
drop "$DB52"; create "$DB52"
run "$DB52" "$DIR5/../script-1.4.0.sql" --install >/dev/null 2>&1
psql -h "$PGHOST" -U postgres -d "$DB52" -c "insert into book (id, title, author, price_cents, stock) values (900001, 'Bad stock', 'Author', 100, -1)" >/dev/null 2>&1
run "$DB52" "$DIR5/../script-1.5.0.sql" >/dev/null 2>&1   # fails
say "  the admin corrects the first by hand:"
psql -h "$PGHOST" -U postgres -d "$DB52" -c "update book set stock = 0 where stock < 0" >/dev/null 2>&1
run "$DB52" "$DIR5/../script-1.5.0.sql" >/dev/null 2>&1   # now succeeds
psql -h "$PGHOST" -U postgres -d "$DB52" -c "insert into orders (id, customer_id, created_at, total_cents) values (900001, 1, '2026-01-01', -100)" >/dev/null 2>&1
say "  the upgrade to 1.6.0 fails at the order total check:"
run "$DB52" "$DIR5/../script-1.6.0.sql" 2>&1 | grep -E "FAILED|violated|ERROR|Done" | head -3
say "  the ledger: which parts are done or failed?"
psqlq "$DB52" "select snippet_name, part, state from mig_part_run where state != 'done' order by snippet_name" | head -10
say "  does mig test know the second one?"
say "  (mig test was already run above; it does not play a database that is half-upgraded)"
drop "$DB52"

# The repair on installation 2.
say ""
say "=== the repair on installation 2: does it correct both? ==="
DB53=t4hh_53
drop "$DB53"; create "$DB53"
run "$DB53" "$DIR5/../script-1.4.0.sql" --install >/dev/null 2>&1
psql -h "$PGHOST" -U postgres -d "$DB53" -c "insert into book (id, title, author, price_cents, stock) values (900001, 'Bad stock', 'Author', 100, -1)" >/dev/null 2>&1
run "$DB53" "$DIR5/../script-1.5.0.sql" >/dev/null 2>&1   # fails
psql -h "$PGHOST" -U postgres -d "$DB53" -c "update book set stock = 0 where stock < 0" >/dev/null 2>&1
run "$DB53" "$DIR5/../script-1.5.0.sql" >/dev/null 2>&1   # now succeeds
psql -h "$PGHOST" -U postgres -d "$DB53" -c "insert into orders (id, customer_id, created_at, total_cents) values (900001, 1, '2026-01-01', -100)" >/dev/null 2>&1
run "$DB53" "$DIR5/../script-1.6.0.sql" >/dev/null 2>&1   # fails
say "  the repair (1.7.0 compiled) on the database:"
run "$DB53" "$DIR5/../script-repair.sql" 2>&1 | grep -E "stock-floor|stock-not-negative|total-floor|total-not-negative|Done|already|FAILED" | head -10
say "  the ledger after the repair:"
psqlq "$DB53" "select snippet_name, part, state from mig_part_run order by snippet_name" | head -10
drop "$DB53"

# =====================================================================================
# Point 6: a data part that is not repeatable and ran half
# =====================================================================================
say ""
say "=== POINT 6: a data part that is not repeatable and ran half ==="
say ""

# Build a project with a batch part that adds 100 to price_cents without a guard.
DIR6="$(mktemp -d /tmp/host-hurt-6.XXXXXX)"
cp -r "$BASE"/. "$DIR6"/
mkdir -p "$DIR6/.."

# 1.3.0: release the bookshop as it is.
(cd "$DIR6" && "$MIG" release 1.3.0 >/dev/null 2>&1)
# Compile to get the install script (just the schema, no data part yet).
(cd "$DIR6" && "$MIG" compile >/dev/null 2>&1)
cp "$DIR6/build/migace/migration-script-pg.sql" "$DIR6/../script-1.3.0.sql"

# Now add the data part: raise price_cents by 100, with batch, no guard.
# 600,000 books, batch: 500 by id — the part takes long enough to kill in the middle.
cat > "$DIR6/migrations/20261203-0900-price-raise.migql.yaml" <<'EOF'
migration: 20261203-0900-price-raise
uid: 01JM0000000000000000000050
doc: Every book's price is raised by 100 cents.

parts:
  - raise-price:
      do: update book set price_cents = price_cents + 100
      batch: 500 by id
EOF
(cd "$DIR6" && "$MIG" compile >/dev/null 2>&1)
cp "$DIR6/build/migace/migration-script-pg.sql" "$DIR6/../script-raise.sql"

say "=== what mig compile says about the non-repeatable part ==="
(cd "$DIR6" && "$MIG" compile 2>&1) | grep -i "warn\|error\|repeat\|batch\|guard" | head -5
say "(no output above means mig compile did not warn)"

say ""
say "=== what mig test says about the non-repeatable part ==="
(cd "$DIR6" && "$MIG" test --project . 2>&1) | grep -i "warn\|error\|repeat\|batch\|guard\|broken" | head -5
say "(no output above means mig test did not warn)"

# Installation with batch: killed with kill -9 in the middle.
say ""
say "=== with batch: killed with kill -9 in the middle ==="
DB61=t4hh_61
drop "$DB61"; create "$DB61"
# Install the bookshop first (1.3.0), then run the data part separately.
say "  installing the bookshop 1.3.0..."
MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes --install \
    --url "jdbc:postgresql://$PGHOST_TCP:$PGPORT/$DB61" --user postgres "$DIR6/../script-1.3.0.sql" >/dev/null 2>&1
say "  seeding 600,000 books..."
psql -h "$PGHOST" -U postgres -d "$DB61" -c "insert into book (id, title, author, price_cents, stock) select g, 'Book ' || g, 'Author', 1000, 10 from generate_series(1, 600000) g" >/dev/null 2>&1
say "  books before the part: count and price_cents of id 1:"
psqlq "$DB61" "select (select count(*) from book) || ' books; id 1: ' || (select price_cents from book where id = 1)"
say "  starting the data part in the background, killing it after 1.6s..."
MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes \
    --url "jdbc:postgresql://$PGHOST_TCP:$PGPORT/$DB61" --user postgres "$DIR6/../script-raise.sql" &
PID61=$!
sleep 1.6
kill -9 $PID61 2>/dev/null
wait $PID61 2>/dev/null
say "  the part was killed. The ledger says:"
psqlq "$DB61" "select snippet_name, part, state from mig_part_run where snippet_name like '%price%' or snippet_name like '%raise%'" | head -5
say "  the batch table says:"
psqlq "$DB61" "select part, last_key, portions, rows_changed from mig_batch" | head -5
say "  books raised at the moment of the kill (price_cents != 1000):"
RAISED_AT_KILL=$(psqlq "$DB61" "select count(*) from book where price_cents != 1000")
psqlq "$DB61" "select count(*) from book where price_cents != 1000"
say "  restarting the part..."
run "$DB61" "$DIR6/../script-raise.sql" 2>&1 | grep -E "raise-price|Done|FAILED|already" | head -5
say "  books after the restart: raised once (price_cents = 1100):"
psqlq "$DB61" "select count(*) from book where price_cents = 1100"
say "  books after the restart: raised twice (price_cents = 1200):"
psqlq "$DB61" "select count(*) from book where price_cents = 1200"
say "  books after the restart: total count (should be 600,000):"
psqlq "$DB61" "select count(*) from book"
drop "$DB61"

# Installation without batch: killed with kill -9 in the middle.
say ""
say "=== without batch: killed with kill -9 in the middle ==="
DIR6B="$(mktemp -d /tmp/host-hurt-6b.XXXXXX)"
cp -r "$BASE"/. "$DIR6B"/
mkdir -p "$DIR6B/.."
(cd "$DIR6B" && "$MIG" release 1.3.0 >/dev/null 2>&1)
# Compile to get the install script (just the schema, no data part yet).
(cd "$DIR6B" && "$MIG" compile >/dev/null 2>&1)
cp "$DIR6B/build/migace/migration-script-pg.sql" "$DIR6B/../script-1.3.0.sql"
# Now add the data part without batch.
cat > "$DIR6B/migrations/20261203-0900-price-raise.migql.yaml" <<'EOF'
migration: 20261203-0900-price-raise
uid: 01JM0000000000000000000050
doc: Every book's price is raised by 100 cents.

parts:
  - raise-price:
      do: update book set price_cents = price_cents + 100
EOF
(cd "$DIR6B" && "$MIG" compile >/dev/null 2>&1)
cp "$DIR6B/build/migace/migration-script-pg.sql" "$DIR6B/../script-raise.sql"

DB62=t4hh_62
drop "$DB62"; create "$DB62"
say "  installing the bookshop 1.3.0..."
MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes --install \
    --url "jdbc:postgresql://$PGHOST_TCP:$PGPORT/$DB62" --user postgres "$DIR6B/../script-1.3.0.sql" >/dev/null 2>&1
say "  seeding 600,000 books..."
psql -h "$PGHOST" -U postgres -d "$DB62" -c "insert into book (id, title, author, price_cents, stock) select g, 'Book ' || g, 'Author', 1000, 10 from generate_series(1, 600000) g" >/dev/null 2>&1
say "  books before the part: count and price_cents of id 1:"
psqlq "$DB62" "select (select count(*) from book) || ' books; id 1: ' || (select price_cents from book where id = 1)"
say "  starting the data part in the background, waiting for the ledger to say 'started', then killing it..."
MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes \
    --url "jdbc:postgresql://$PGHOST_TCP:$PGPORT/$DB62" --user postgres "$DIR6B/../script-raise.sql" > /tmp/host-hurt-6b-out.txt 2>&1 &
PID62=$!
# Wait for the ledger to say 'started' (the runner has begun the part).
for i in $(seq 1 60); do
    STATE=$(psqlq "$DB62" "select state from mig_part_run where snippet_name like '%price%' or snippet_name like '%raise%'" 2>/dev/null | head -1)
    if [ "$STATE" = "started" ]; then
        break
    fi
    sleep 0.1
done
sleep 0.5
kill -9 $PID62 2>/dev/null
wait $PID62 2>/dev/null
cat /tmp/host-hurt-6b-out.txt
say "  the part was killed. The ledger says:"
psqlq "$DB62" "select snippet_name, part, state from mig_part_run where snippet_name like '%price%' or snippet_name like '%raise%'" | head -5
say "  books raised at the moment of the kill (price_cents != 1000):"
RAISED_AT_KILL=$(psqlq "$DB62" "select count(*) from book where price_cents != 1000")
psqlq "$DB62" "select count(*) from book where price_cents != 1000"
say "  (0 is the right result without batch: the UPDATE is one transaction, nothing is raised until it commits.)"
say "  restarting the part..."
run "$DB62" "$DIR6B/../script-raise.sql" 2>&1 | grep -E "raise-price|Done|FAILED|already" | head -5
say "  books after the restart: raised once (price_cents = 1100):"
psqlq "$DB62" "select count(*) from book where price_cents = 1100"
say "  books after the restart: raised twice (price_cents = 1200):"
psqlq "$DB62" "select count(*) from book where price_cents = 1200"
say "  books after the restart: total count (should be 600,000):"
psqlq "$DB62" "select count(*) from book"
drop "$DB62"

say ""
say "=== what the manual asks of the author of a non-repeatable part ==="
say "The update construct says: 'Write the statement so that it can run again after"
say "an interruption, for example with where <column> is null.'"
say "The data-migrations doc says: 'If the run is interrupted, it continues with the"
say "next portion.' and 'The where ship_by is null matters. It makes the statement"
say "safe to continue after an interruption.'"
say ""
say "Neither mig compile nor mig test warns about a non-repeatable batch part."
say "The author is on their own."

say ""
say "Done."