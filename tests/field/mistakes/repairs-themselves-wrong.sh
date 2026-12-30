#!/usr/bin/env bash
# tests/field/mistakes/repairs-themselves-wrong.sh
# T4 point 4: "Repairs that are themselves wrong" — three more stories.
# The question of every story: a repair that mig test calls good, and that fails or
# ends differently on a real database.
#
#   1. two repairs of the same part in two releases, on an installation that skipped
#      the first repair and on one that did not;
#   2. a repair that is taken back in the next release;
#   3. an upgrade that failed twice, at two different parts.
#
# For each story: the whole output of mig test (no tail), then the installations on a
# real PostgreSQL, then the schema against a fresh install of the same release.
#
# The mistake is the same in all three: a check that no book's stock is negative
# (ck_book_stock, stock >= 0), released as 1.5.0. One installation holds a book with
# stock -1, so the part fails there.
#
# Run: bash tests/field/mistakes/repairs-themselves-wrong.sh
# Every program prints what it prints; nothing is cut and nothing is typed by hand.
set -u

PGHOST="${PGHOST:-/workspace/pgrun}"
PGHOST_TCP="${PGHOST_TCP:-127.0.0.1}"
PGPORT="${PGPORT:-5432}"
RUNNER="${RUNNER:-/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner}"
REPO="$(cd "$(dirname "$0")/../../.." && pwd)"
MIG="$REPO/node_modules/.bin/mig"
BASE="$REPO/examples/bookshop"
SCHEMA_COMPARE="$REPO/tests/field/t2/schema-compare.sh"
MIGACE_PASSWORD="${MIGACE_PASSWORD:-}"

say() { printf '%s\n' "$*"; }
psqlx() { psql -h "$PGHOST" -U postgres -d "$1" -Atc "$2" 2>&1; }
drop() { psql -h "$PGHOST" -U postgres -c "drop database if exists $1" >/dev/null 2>&1; }
create() { psql -h "$PGHOST" -U postgres -c "create database $1" >/dev/null 2>&1; }
# Run the runner on a database. $1 db, $2 script, rest = options. The whole output goes
# to the log; nothing is cut.
run() {
    local db="$1" script="$2"; shift 2
    MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes "$@" \
        --url "jdbc:postgresql://$PGHOST_TCP:$PGPORT/$db" --user postgres "$script" 2>&1
}

# A project and a private staging dir for its per-release scripts. The scripts must NOT
# live in a directory that holds other scripts' fingerprint files: the runner reads the
# .json next to the .sql and refuses when its "script" field names another script.
# Globals DIR and STAGE are set by new_project.
new_project() {
    DIR="$(mktemp -d /tmp/repairs-wrong.XXXXXX)"
    STAGE="$(mktemp -d /tmp/repairs-wrong-stage.XXXXXX)"
    cp -r "$BASE"/. "$DIR"/
}

# Stage one release: compile, copy the script and its fingerprint file into the private
# stage dir, and fix the fingerprint file's "script" field to the staged name.
stage_release() {
    local version="$1"
    (cd "$DIR" && "$MIG" release "$version" >/dev/null 2>&1 && "$MIG" compile >/dev/null 2>&1)
    cp "$DIR/build/migace/migration-script-pg.sql" "$STAGE/script-$version.sql"
    cp "$DIR/build/migace/migration-script-pg.json" "$STAGE/script-$version.json"
    node -e "const f=require('$STAGE/script-$version.json'); f.script='script-$version.sql'; require('fs').writeFileSync('$STAGE/script-$version.json', JSON.stringify(f))"
}

# A harmless snippet of 1.4.0, so that the release before the mistake is not the baseline.
write_harmless() {
    cat > "$DIR/migrations/20261101-0900-book-language.migql.yaml" <<'EOF'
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
    sed -i 's/  stock       integer       not null,/  stock       integer       not null,\n  language    varchar(2),/' "$DIR/schema/101-generated.sql"
}

# The mistake snippet, as released in 1.5.0. A book's stock is never negative.
write_mistake() {
    cat > "$DIR/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
migration: 20261201-0900-book-stock-check
uid: 01JM0000000000000000000040
doc: The stock of a book is never negative.

parts:
  - stock-not-negative:
      constraint-add-check:
        name: ck_book_stock
        table: book
        check: stock >= 0
EOF
    sed -i 's/  constraint ck_book_price check (price_cents >= 0)/  constraint ck_book_price check (price_cents >= 0),\n  constraint ck_book_stock check (stock >= 0)/' "$DIR/schema/101-generated.sql"
}

# The rows that make the mistake happen.
bad_row()  { psqlx "$1" "insert into book (id, title, author, price_cents, stock) values (900005, 'Returned twice', 'A. Author', 990, -1)"; }
bad_row2() { psqlx "$1" "insert into book (id, title, author, price_cents, stock) values (900006, 'A third return', 'B. Author', 900, -2)"; }

say "=== repairs that are themselves wrong: three stories ==="
say "=== the mistake in all three: ck_book_stock check (stock >= 0), released as 1.5.0 ==="

# =====================================================================================
# Story 1: two repairs of the same part in two releases
# =====================================================================================
say ""
say "=== STORY 1: two repairs of the same part in two releases ==="
say "=== 1.5.0 ships the check. 1.6.0 is the first repair: it weakens the check to"
say "===     'stock is not null'. 1.7.0 is the second repair: it drops the weakened"
say "===     constraint and adds it back with 'stock >= -10'. The question: what does"
say "===     an installation that skipped 1.6.0 get from 1.7.0? ==="

new_project
(cd "$DIR" && "$MIG" release 1.3.0 >/dev/null 2>&1)
write_harmless "$DIR"
stage_release 1.4.0
write_mistake "$DIR"
stage_release 1.5.0

# The first repair, released as 1.6.0.
cat > "$DIR/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
migration: 20261201-0900-book-stock-check
uid: 01JM0000000000000000000040
doc: The stock of a book is never negative.
changed: The check was too strict for books that are on order. It now only asks that the stock is set.

parts:
  - stock-not-negative:
      constraint-add-check:
        name: ck_book_stock
        table: book
        check: stock is not null
EOF
sed -i 's/  constraint ck_book_stock check (stock >= 0)/  constraint ck_book_stock check (stock is not null)/' "$DIR/schema/101-generated.sql"
stage_release 1.6.0

# The second repair, compiled on top (not yet released): a new snippet drops the
# weakened constraint and adds it back with a floor of -10.
cat > "$DIR/migrations/20270101-0900-book-stock-floor.migql.yaml" <<'EOF'
migration: 20270101-0900-book-stock-floor
uid: 01JM0000000000000000000041
doc: The stock of a book is never below -10.

parts:
  - stock-floor:
      do: alter table book drop constraint ck_book_stock
  - stock-add-floor:
      constraint-add-check:
        name: ck_book_stock
        table: book
        check: stock >= -10
EOF
sed -i 's/  constraint ck_book_stock check (stock is not null)/  constraint ck_book_stock check (stock >= -10)/' "$DIR/schema/101-generated.sql"
(cd "$DIR" && "$MIG" compile 2>&1)
cp "$DIR/build/migace/migration-script-pg.sql" "$STAGE/script-1.7.0.sql"
cp "$DIR/build/migace/migration-script-pg.json" "$STAGE/script-1.7.0.json"
node -e "const f=require('$STAGE/script-1.7.0.json'); f.script='script-1.7.0.sql'; require('fs').writeFileSync('$STAGE/script-1.7.0.json', JSON.stringify(f))"

say "=== what mig test says about the second repair, BEFORE it is released ==="
(cd "$DIR" && "$MIG" test --project . 2>&1)

say "=== what mig test says AFTER the second repair is released as 1.7.0 ==="
(cd "$DIR" && "$MIG" release 1.7.0 >/dev/null 2>&1)
(cd "$DIR" && "$MIG" test --project . 2>&1)

# --- the installations, each on a fresh database -------------------------------------
say ""
say "=== installation never-there: at 1.4.0, then the second repair (1.7.0) ==="
DB=t4rw1_never
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
say "--- the upgrade to 1.7.0:"
run "$DB" "$STAGE/script-1.7.0.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
drop "$DB"

say ""
say "=== installation lucky: at 1.5.0 (the part passed), then 1.6.0, then 1.7.0 ==="
DB=t4rw1_lucky
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
run "$DB" "$STAGE/script-1.5.0.sql"
say "--- the upgrade to 1.7.0 (the first repair ran, now the second):"
run "$DB" "$STAGE/script-1.7.0.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
drop "$DB"

say ""
say "=== installation broken: the upgrade to 1.5.0 failed at the part (stock -1), then 1.7.0 ==="
DB=t4rw1_broken
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
bad_row "$DB" >/dev/null
say "--- the upgrade to 1.5.0 (it must fail at stock-not-negative):"
run "$DB" "$STAGE/script-1.5.0.sql"
say "--- the upgrade to 1.7.0:"
run "$DB" "$STAGE/script-1.7.0.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
say "--- the -1 row, and whether the new rule holds it:"
psqlx "$DB" "select id || ': stock=' || stock from book where stock < 0"
psqlx "$DB" "insert into book (id, title, author, price_cents, stock) values (900006, 'A third return', 'B. Author', 900, -11)"
drop "$DB"

say ""
say "=== installation repaired-by-hand: broken, the row corrected by hand, 1.5.0 run again, then 1.7.0 ==="
DB=t4rw1_hand
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
bad_row "$DB" >/dev/null
run "$DB" "$STAGE/script-1.5.0.sql" >/dev/null 2>&1
say "--- the administrator corrects the row and drops the constraint that stayed behind (if it is there):"
psqlx "$DB" "update book set stock = 0 where stock < 0"
psqlx "$DB" "alter table book drop constraint if exists ck_book_stock"
say "--- the upgrade to 1.7.0:"
run "$DB" "$STAGE/script-1.7.0.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
drop "$DB"

# --- the schema against a fresh install ----------------------------------------------
say ""
say "=== schema of the never-there upgrade against a fresh install of 1.7.0 ==="
DB=t4rw1_never
REF=t4rw1_ref
drop "$DB"; create "$DB"; drop "$REF"; create "$REF"
run "$DB" "$STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
run "$DB" "$STAGE/script-1.7.0.sql" >/dev/null 2>&1
run "$REF" "$STAGE/script-1.7.0.sql" --install
bash "$SCHEMA_COMPARE" "$DB" "$REF"
drop "$DB"; drop "$REF"

# =====================================================================================
# Story 2: a repair that is taken back in the next release
# =====================================================================================
say ""
say "=== STORY 2: a repair that is taken back in the next release ==="
say "=== 1.5.0 ships the check. 1.6.0 weakens it to 'stock is not null' (the repair)."
say "=== 1.7.0 takes the repair back: the check is 'stock >= 0' again. The question:"
say "=== what does an installation that ran the repair get from 1.7.0? ==="

new_project
(cd "$DIR" && "$MIG" release 1.3.0 >/dev/null 2>&1)
write_harmless "$DIR"
stage_release 1.4.0
write_mistake "$DIR"
stage_release 1.5.0

# The repair, released as 1.6.0.
cat > "$DIR/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
migration: 20261201-0900-book-stock-check
uid: 01JM0000000000000000000040
doc: The stock of a book is never negative.
changed: The check was too strict for books that are on order. It now only asks that the stock is set.

parts:
  - stock-not-negative:
      constraint-add-check:
        name: ck_book_stock
        table: book
        check: stock is not null
EOF
sed -i 's/  constraint ck_book_stock check (stock >= 0)/  constraint ck_book_stock check (stock is not null)/' "$DIR/schema/101-generated.sql"
stage_release 1.6.0

# The taking back, compiled on top: the check is 'stock >= 0' again.
cat > "$DIR/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
migration: 20261201-0900-book-stock-check
uid: 01JM0000000000000000000040
doc: The stock of a book is never negative.
changed: The weakening was a mistake. The stock is never below 0 after all.

parts:
  - stock-not-negative:
      constraint-add-check:
        name: ck_book_stock
        table: book
        check: stock >= 0
EOF
sed -i 's/  constraint ck_book_stock check (stock is not null)/  constraint ck_book_stock check (stock >= 0)/' "$DIR/schema/101-generated.sql"
(cd "$DIR" && "$MIG" compile 2>&1)
cp "$DIR/build/migace/migration-script-pg.sql" "$STAGE/script-1.7.0.sql"
cp "$DIR/build/migace/migration-script-pg.json" "$STAGE/script-1.7.0.json"
node -e "const f=require('$STAGE/script-1.7.0.json'); f.script='script-1.7.0.sql'; require('fs').writeFileSync('$STAGE/script-1.7.0.json', JSON.stringify(f))"

say "=== what mig test says about the taking back, BEFORE it is released ==="
(cd "$DIR" && "$MIG" test --project . 2>&1)

say "=== what mig test says AFTER the taking back is released as 1.7.0 ==="
(cd "$DIR" && "$MIG" release 1.7.0 >/dev/null 2>&1)
(cd "$DIR" && "$MIG" test --project . 2>&1)

say ""
say "=== installation lucky: at 1.5.0, then the repair (1.6.0), then the taking back (1.7.0) ==="
DB=t4rw2_lucky
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
run "$DB" "$STAGE/script-1.5.0.sql"
run "$DB" "$STAGE/script-1.6.0.sql"
say "--- the upgrade to 1.7.0 (the check goes back to 'stock >= 0'):"
run "$DB" "$STAGE/script-1.7.0.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
say "--- can a -1 row still be inserted?"
psqlx "$DB" "insert into book (id, title, author, price_cents, stock) values (900007, 'One more return', 'C. Author', 950, -1)"
drop "$DB"

say ""
say "=== installation broken: 1.5.0 failed at the part, then 1.7.0 ==="
DB=t4rw2_broken
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
bad_row "$DB" >/dev/null
say "--- the upgrade to 1.5.0 (it must fail):"
run "$DB" "$STAGE/script-1.5.0.sql"
say "--- the upgrade to 1.7.0:"
run "$DB" "$STAGE/script-1.7.0.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
drop "$DB"

say ""
say "=== installation never-there: at 1.4.0, then 1.7.0 straight ==="
DB=t4rw2_never
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
say "--- the upgrade to 1.7.0:"
run "$DB" "$STAGE/script-1.7.0.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
drop "$DB"

say ""
say "=== schema of the lucky upgrade against a fresh install of 1.7.0 ==="
DB=t4rw2_lucky
REF=t4rw2_ref
drop "$DB"; create "$DB"; drop "$REF"; create "$REF"
run "$DB" "$STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
run "$DB" "$STAGE/script-1.5.0.sql" >/dev/null 2>&1
run "$DB" "$STAGE/script-1.6.0.sql" >/dev/null 2>&1
run "$DB" "$STAGE/script-1.7.0.sql" >/dev/null 2>&1
run "$REF" "$STAGE/script-1.7.0.sql" --install
bash "$SCHEMA_COMPARE" "$DB" "$REF"
drop "$DB"; drop "$REF"

# =====================================================================================
# Story 3: an upgrade that failed twice, at two different parts
# =====================================================================================
say ""
say "=== STORY 3: an upgrade that failed twice, at two different parts ==="
say "=== 1.5.0 ships the stock check (fails on the -1 row). The repair release 1.6.0"
say "=== adds a floor part (stock = 0 where stock < 0) before the check part. An"
say "=== installation with a -1 row and a -2 row: the first upgrade failed at the check"
say "=== (1.5.0); the repair's floor part fixes both rows, but the check part fails"
say "=== again on a third bad row that the floor does not cover. The question: what does"
say "=== an installation that failed twice get from the next run? ==="

new_project
(cd "$DIR" && "$MIG" release 1.3.0 >/dev/null 2>&1)
write_harmless "$DIR"
stage_release 1.4.0
write_mistake "$DIR"
stage_release 1.5.0

# The repair release: a floor part before the check part, then the check again.
cat > "$DIR/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
migration: 20261201-0900-book-stock-check
uid: 01JM0000000000000000000040
doc: The stock of a book is never negative.
changed: A book with a negative stock stopped the check. Such a stock is set to 0 first.

parts:
  - stock-floor:
      do: update book set stock = 0 where stock < 0
  - stock-not-negative:
      constraint-add-check:
        name: ck_book_stock
        table: book
        check: stock >= 0
EOF
sed -i 's/  constraint ck_book_stock check (stock >= 0)/  constraint ck_book_stock check (stock >= 0)/' "$DIR/schema/101-generated.sql"
(cd "$DIR" && "$MIG" compile 2>&1)
cp "$DIR/build/migace/migration-script-pg.sql" "$STAGE/script-1.6.0.sql"
cp "$DIR/build/migace/migration-script-pg.json" "$STAGE/script-1.6.0.json"
node -e "const f=require('$STAGE/script-1.6.0.json'); f.script='script-1.6.0.sql'; require('fs').writeFileSync('$STAGE/script-1.6.0.json', JSON.stringify(f))"

say "=== what mig test says about this release, BEFORE it is released ==="
(cd "$DIR" && "$MIG" test --project . 2>&1)

say "=== what mig test says AFTER it is released as 1.6.0 ==="
(cd "$DIR" && "$MIG" release 1.6.0 >/dev/null 2>&1)
(cd "$DIR" && "$MIG" test --project . 2>&1)

say ""
say "=== installation broken twice: 1.5.0 fails at stock-not-negative (stock -1), then the"
say "===     repair 1.6.0 runs its floor part, and its check part fails on a -2 row ==="
DB=t4rw3_twice
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
bad_row "$DB" >/dev/null
bad_row2 "$DB" >/dev/null
say "--- the first failure, the upgrade to 1.5.0:"
run "$DB" "$STAGE/script-1.5.0.sql"
say "--- the ledger: what the first failure left behind:"
psqlx "$DB" "select snippet_name || '.' || part || ': ' || state || ' — ' || coalesce(left(error_message, 60), '') from mig_part_run where snippet_name = '20261201-0900-book-stock-check' order by id"
say "--- the constraints that are there after the first failure:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname like 'ck_book%' order by conname"
say "--- the second failure: the repair 1.6.0, with the -1 row corrected but the -2 row still there:"
psqlx "$DB" "update book set stock = 0 where stock = -1"
run "$DB" "$STAGE/script-1.6.0.sql"
say "--- the ledger now:"
psqlx "$DB" "select snippet_name || '.' || part || ': ' || state || ' — ' || coalesce(left(error_message, 60), '') from mig_part_run where snippet_name = '20261201-0900-book-stock-check' order by id"
say "--- the constraints that are there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname like 'ck_book%' order by conname"
say "--- a third run, with the -2 row still there:"
run "$DB" "$STAGE/script-1.6.0.sql"
drop "$DB"

say ""
say "=== installation lucky: 1.5.0 passed, then the repair 1.6.0, then the same again ==="
DB=t4rw3_lucky
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
run "$DB" "$STAGE/script-1.5.0.sql"
say "--- the upgrade to 1.6.0:"
run "$DB" "$STAGE/script-1.6.0.sql"
say "--- the same run again (nothing must be done twice):"
run "$DB" "$STAGE/script-1.6.0.sql"
say "--- the constraints that are there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname like 'ck_book%' order by conname"
drop "$DB"

say ""
say "=== schema of the lucky upgrade against a fresh install of 1.6.0 ==="
DB=t4rw3_lucky
REF=t4rw3_ref
drop "$DB"; create "$DB"; drop "$REF"; create "$REF"
run "$DB" "$STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
run "$DB" "$STAGE/script-1.5.0.sql" >/dev/null 2>&1
run "$DB" "$STAGE/script-1.6.0.sql" >/dev/null 2>&1
run "$REF" "$STAGE/script-1.6.0.sql" --install
bash "$SCHEMA_COMPARE" "$DB" "$REF"
drop "$DB"; drop "$REF"

# =====================================================================================
# Story 4: a foreign key that points to the wrong table, the snippet edited in place
# =====================================================================================
say ""
say "=== STORY 4: a foreign key that points to the wrong table, edited in place ==="
say "=== 1.5.0 ships a foreign key from review.book_id to customer (the wrong table), as NOT VALID,"
say "=== then validates it: review rows have book_id values that are not customer ids, so the"
say "=== validation fails and the constraint stays behind, not valid. The repair edits the same"
say "=== snippet: the same constraint name, references: book, with a changed: key. The question:"
say "=== what does mig test say, what happens on the broken installation, and what frees it? ==="

new_project
(cd "$DIR" && "$MIG" release 1.3.0 >/dev/null 2>&1)
write_harmless "$DIR"
stage_release 1.4.0

# The mistake: drop the correct FK and add the wrong one, under the right name.
cat > "$DIR/migrations/20261201-0900-review-fk.migql.yaml" <<'EOF'
migration: 20261201-0900-review-fk
uid: 01JM0000000000000000000050
doc: A foreign key from review to the wrong table.

parts:
  - drop-correct:
      do: alter table review drop constraint fk_review_book
  - fk-wrong:
      constraint-add-foreign-key:
        name: fk_review_book
        table: review
        columns: book_id
        references: customer
EOF
# The schema for 1.5.0: no FK on review.book_id (the wrong one is added by the migration).
sed -i 's/  constraint fk_review_book foreign key (book_id) references book,//' "$DIR/schema/101-generated.sql"
stage_release 1.5.0

# The repair: the SAME snippet, edited — references: book instead of customer, with changed:.
cat > "$DIR/migrations/20261201-0900-review-fk.migql.yaml" <<'EOF'
migration: 20261201-0900-review-fk
uid: 01JM0000000000000000000050
doc: A foreign key from review to the wrong table.
changed: The foreign key pointed to the customer table. It now points to the book table.

parts:
  - drop-correct:
      do: alter table review drop constraint fk_review_book
  - fk-wrong:
      constraint-add-foreign-key:
        name: fk_review_book
        table: review
        columns: book_id
        references: book
EOF
# The schema for the repair: restore the correct FK.
sed -i 's/  constraint fk_review_customer foreign key (customer_id) references customer/  constraint fk_review_book foreign key (book_id) references book,\n  constraint fk_review_customer foreign key (customer_id) references customer/' "$DIR/schema/101-generated.sql"
(cd "$DIR" && "$MIG" compile 2>&1)
cp "$DIR/build/migace/migration-script-pg.sql" "$STAGE/script-1.6.0.sql"
cp "$DIR/build/migace/migration-script-pg.json" "$STAGE/script-1.6.0.json"
node -e "const f=require('$STAGE/script-1.6.0.json'); f.script='script-1.6.0.sql'; require('fs').writeFileSync('$STAGE/script-1.6.0.json', JSON.stringify(f))"

say "=== what mig test says about the repair, BEFORE it is released ==="
(cd "$DIR" && "$MIG" test --project . 2>&1)

say "=== what mig test says AFTER the repair is released as 1.6.0 ==="
(cd "$DIR" && "$MIG" release 1.6.0 >/dev/null 2>&1)
(cd "$DIR" && "$MIG" test --project . 2>&1)

# --- the installations -----------------------------------------------------------------
say ""
say "=== installation broken: 1.5.0 fails at the FK validation, then the repair 1.6.0 ==="
DB=t4rw4_broken
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
# Seed: one review whose book_id is not a customer id.
psqlx "$DB" "insert into customer (id, name, email, created_at, loyalty_level) values (1, 'A. Customer', 'a@example.org', now(), 'none')" >/dev/null 2>&1
psqlx "$DB" "insert into book (id, title, author, price_cents, stock) values (10, 'A Book', 'B. Author', 100, 5)" >/dev/null 2>&1
psqlx "$DB" "insert into review (id, book_id, customer_id, stars, review_text, created_at) values (1, 10, 1, 5, 'Good', now())" >/dev/null 2>&1
say "--- the review row: book_id=10, which is not a customer id"
psqlx "$DB" "select id, book_id, customer_id from review"
say "--- the upgrade to 1.5.0 (it must fail at the FK validation):"
run "$DB" "$STAGE/script-1.5.0.sql"
say "--- the ledger, with the step:"
psqlx "$DB" "select snippet_name || '.' || part || ' step ' || step || '/' || steps || ': ' || state || ' — ' || coalesce(left(error_message, 80), '') from mig_part_run where snippet_name = '20261201-0900-review-fk' order by id"
say "--- the FK that is there after the failure:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'fk_review_book'"
say "--- the repair 1.6.0 (the same snippet, edited):"
run "$DB" "$STAGE/script-1.6.0.sql"
say "--- the FK that is there after the repair:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'fk_review_book'"
drop "$DB"

say ""
say "=== installation repaired-by-hand: broken, the wrong FK dropped and the ledger rows"
say "=== deleted by hand, then the repair ==="
DB=t4rw4_hand
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
psqlx "$DB" "insert into customer (id, name, email, created_at, loyalty_level) values (1, 'A. Customer', 'a@example.org', now(), 'none')" >/dev/null 2>&1
psqlx "$DB" "insert into book (id, title, author, price_cents, stock) values (10, 'A Book', 'B. Author', 100, 5)" >/dev/null 2>&1
psqlx "$DB" "insert into review (id, book_id, customer_id, stars, review_text, created_at) values (1, 10, 1, 5, 'Good', now())" >/dev/null 2>&1
run "$DB" "$STAGE/script-1.5.0.sql" >/dev/null 2>&1
say "--- the administrator deletes the failed part's ledger rows by hand, and the constraint with it:"
psqlx "$DB" "delete from mig_part_run where snippet_name = '20261201-0900-review-fk' and part = 'fk-wrong'"
psqlx "$DB" "alter table review drop constraint if exists fk_review_book"
say "--- the repair 1.6.0:"
run "$DB" "$STAGE/script-1.6.0.sql"
say "--- the FK that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'fk_review_book'"
drop "$DB"

say ""
say "=== schema of the repaired-by-hand upgrade against a fresh install of 1.6.0 ==="
DB=t4rw4_hand2
REF=t4rw4_ref
drop "$DB"; create "$DB"; drop "$REF"; create "$REF"
run "$DB" "$STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
run "$DB" "$STAGE/script-1.5.0.sql" >/dev/null 2>&1
psqlx "$DB" "delete from mig_part_run where snippet_name = '20261201-0900-review-fk' and part = 'fk-wrong'" >/dev/null 2>&1
psqlx "$DB" "alter table review drop constraint if exists fk_review_book" >/dev/null 2>&1
run "$DB" "$STAGE/script-1.6.0.sql" >/dev/null 2>&1
run "$REF" "$STAGE/script-1.6.0.sql" --install
bash "$SCHEMA_COMPARE" "$DB" "$REF"
drop "$DB"; drop "$REF"

# =====================================================================================
# Story 5: a column-set-not-null that fails on empty values
# =====================================================================================
say ""
say "=== STORY 5: a column-set-not-null that fails on empty values ==="
say "=== 1.5.0 ships a part that makes customer.email not null. The seed puts NULL"
say "=== for every 5th customer. The part fails on validation. The repair fills the"
say "=== values first, or takes the rule back. The question: what does mig test say,"
say "=== what happens on the broken installation, and what frees it? ==="

new_project
(cd "$DIR" && "$MIG" release 1.3.0 >/dev/null 2>&1)
write_harmless "$DIR"
stage_release 1.4.0

# The mistake: make customer.email not null.
cat > "$DIR/migrations/20261201-0900-customer-email-mandatory.migql.yaml" <<'EOF'
migration: 20261201-0900-customer-email-mandatory
uid: 01JM0000000000000000000052
doc: Every customer has an email address.

parts:
  - make-mandatory:
      column-set-not-null:
        table: customer
        column: email
EOF
sed -i 's/  email         varchar(255),/  email         varchar(255) not null,/' "$DIR/schema/101-generated.sql"
stage_release 1.5.0

# The repair: fill the values first, then make the column not null.
cat > "$DIR/migrations/20261201-0900-customer-email-mandatory.migql.yaml" <<'EOF'
migration: 20261201-0900-customer-email-mandatory
uid: 01JM0000000000000000000052
doc: Every customer has an email address.

changed: The part failed on customers without an email. The values are filled first.

parts:
  - fill-email:
      do: update customer set email = 'unknown@example.org' where email is null
  - make-mandatory:
      column-set-not-null:
        table: customer
        column: email
EOF
sed -i 's/  email         varchar(255) not null,/  email         varchar(255) not null,/' "$DIR/schema/101-generated.sql"
(cd "$DIR" && "$MIG" compile 2>&1)
cp "$DIR/build/migace/migration-script-pg.sql" "$STAGE/script-1.6.0.sql"
cp "$DIR/build/migace/migration-script-pg.json" "$STAGE/script-1.6.0.json"
node -e "const f=require('$STAGE/script-1.6.0.json'); f.script='script-1.6.0.sql'; require('fs').writeFileSync('$STAGE/script-1.6.0.json', JSON.stringify(f))"

say "=== what mig test says about the repair, BEFORE it is released ==="
(cd "$DIR" && "$MIG" test --project . 2>&1)

say "=== what mig test says AFTER the repair is released as 1.6.0 ==="
(cd "$DIR" && "$MIG" release 1.6.0 >/dev/null 2>&1)
(cd "$DIR" && "$MIG" test --project . 2>&1)

# --- the installations -----------------------------------------------------------------
say ""
say "=== installation broken: 1.5.0 fails at the not-null validation, then the repair ==="
DB=t4rw5_broken
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
psqlx "$DB" "alter table order_item drop constraint ck_order_item_price" >/dev/null 2>&1
(cd "$REPO" && node "$REPO/tests/field/ground/seed.mjs" "$DB" small 42) >/dev/null 2>&1
say "--- the customers with NULL email:"
psqlx "$DB" "select count(*) from customer where email is null"
say "--- the upgrade to 1.5.0 (it must fail at the not-null validation):"
run "$DB" "$STAGE/script-1.5.0.sql"
say "--- the ledger:"
psqlx "$DB" "select snippet_name || '.' || part || ': ' || state || ' — ' || coalesce(left(error_message, 80), '') from mig_part_run where snippet_name = '20261201-0900-customer-email-mandatory' order by id"
say "--- the helper constraint that is there after the failure:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname like 'customer_email%'"
say "--- the repair 1.6.0:"
run "$DB" "$STAGE/script-1.6.0.sql"
say "--- the column after the repair:"
psqlx "$DB" "select column_name || ': ' || is_nullable from information_schema.columns where table_name = 'customer' and column_name = 'email'"
drop "$DB"

say ""
say "=== installation repaired-by-hand: broken, the values filled by hand, then the repair ==="
DB=t4rw5_hand
drop "$DB"; create "$DB"
run "$DB" "$STAGE/script-1.4.0.sql" --install
psqlx "$DB" "alter table order_item drop constraint ck_order_item_price" >/dev/null 2>&1
(cd "$REPO" && node "$REPO/tests/field/ground/seed.mjs" "$DB" small 42) >/dev/null 2>&1
run "$DB" "$STAGE/script-1.5.0.sql" >/dev/null 2>&1
say "--- the administrator fills the values and drops the helper constraint:"
psqlx "$DB" "update customer set email = 'unknown@example.org' where email is null"
psqlx "$DB" "alter table customer drop constraint if exists customer_email_not_null"
psqlx "$DB" "delete from mig_part_run where snippet_name = '20261201-0900-customer-email-mandatory'"
say "--- the repair 1.6.0:"
run "$DB" "$STAGE/script-1.6.0.sql"
say "--- the column after the repair:"
psqlx "$DB" "select column_name || ': ' || is_nullable from information_schema.columns where table_name = 'customer' and column_name = 'email'"
drop "$DB"

say ""
say "=== schema of the repaired-by-hand upgrade against a fresh install of 1.6.0 ==="
DB=t4rw5_hand2
REF=t4rw5_ref
drop "$DB"; create "$DB"; drop "$REF"; create "$REF"
run "$DB" "$STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
run "$DB" "$STAGE/script-1.5.0.sql" >/dev/null 2>&1
psqlx "$DB" "update customer set email = 'unknown@example.org' where email is null" >/dev/null 2>&1
psqlx "$DB" "alter table customer drop constraint if exists customer_email_not_null" >/dev/null 2>&1
psqlx "$DB" "delete from mig_part_run where snippet_name = '20261201-0900-customer-email-mandatory'" >/dev/null 2>&1
run "$DB" "$STAGE/script-1.6.0.sql" >/dev/null 2>&1
run "$REF" "$STAGE/script-1.6.0.sql" --install
bash "$SCHEMA_COMPARE" "$DB" "$REF"
drop "$DB"; drop "$REF"

say ""
say "=== end of the five stories ==="