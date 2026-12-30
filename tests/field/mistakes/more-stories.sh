#!/usr/bin/env bash
# tests/field/mistakes/more-stories.sh
# T4 stories that wrong-repairs.sh and repairs-themselves-wrong.sh do not play.
# One section per story. The question of every story: a release or a repair that
# mig test calls good and that fails or ends in another state on a real database.
#
# Run: bash tests/field/mistakes/more-stories.sh [story]
#   story: 1..5 to play one story, nothing to play all.
# Needs: PostgreSQL (socket /workspace/pgrun, 127.0.0.1:5432, user postgres),
#        the runner at /workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner,
#        node_modules/.bin/mig (npm ci, npm run build, npm run stage).
#
# Every program prints what it prints; nothing is cut and nothing is typed by hand.
set -u

PGHOST="${PGHOST:-/workspace/pgrun}"
PGHOST_TCP="${PGHOST_TCP:-127.0.0.1}"
PGPORT="${PGPORT:-5432}"
RUNNER="${RUNNER:-/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner}"
MIGACE_PASSWORD="***"
REPO="$(cd "$(dirname "$0")/../../.." && pwd)"
MIG="$REPO/node_modules/.bin/mig"
BASE="$REPO/examples/bookshop"
STORY="${1:-}"

say() { printf '%s\n' "$*"; }
psqlx() { psql -h "$PGHOST" -U postgres -d "$1" -Atc "$2" 2>&1; }
drop() { psql -h "$PGHOST" -U postgres -c "drop database if exists $1" >/dev/null 2>&1; }
create() { psql -h "$PGHOST" -U postgres -c "create database $1" >/dev/null 2>&1; }
want() { [ -z "$STORY" ] || [ "$STORY" = "$1" ]; }

run() {
    local db="$1" script="$2"; shift 2
    MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes "$@" \
        --url "jdbc:postgresql://$PGHOST_TCP:$PGPORT/$db" --user postgres "$script" 2>&1
}

# Each story gets its own fresh copy of the bookshop, so nothing leaks between stories.
new_project() {
    STORY_DIR="$(mktemp -d /tmp/more-stories.XXXXXX)"
    STORY_STAGE="$(mktemp -d /tmp/more-stories-stage.XXXXXX)"
    cp -r "$BASE"/. "$STORY_DIR"/
}

# A compile that fails stops the story with a clear message instead of running on
# with a script of an earlier state.
compile_stop() {
    if ! (cd "$STORY_DIR" && "$MIG" compile); then
        say "ERROR: mig compile failed. Story $STORY stops here; no script was copied."
        say "=== end of more-stories.sh ==="
        exit 1
    fi
}

stage_release() {
    local version="$1"
    (cd "$STORY_DIR" && "$MIG" release "$version" >/dev/null 2>&1)
    compile_stop
    cp "$STORY_DIR/build/migace/migration-script-pg.sql" "$STORY_STAGE/script-$version.sql"
    cp "$STORY_DIR/build/migace/migration-script-pg.json" "$STORY_STAGE/script-$version.json"
    node -e "const f=require('$STORY_STAGE/script-$version.json'); f.script='script-$version.sql'; require('fs').writeFileSync('$STORY_STAGE/script-$version.json', JSON.stringify(f))"
}

# Builds the current working tree into the stage as script-<name>.sql/.json.
stage_current() {
    local name="$1"
    compile_stop
    cp "$STORY_DIR/build/migace/migration-script-pg.sql" "$STORY_STAGE/script-$name.sql"
    cp "$STORY_DIR/build/migace/migration-script-pg.json" "$STORY_STAGE/script-$name.json"
    node -e "const f=require('$STORY_STAGE/script-$name.json'); f.script='script-$name.sql'; require('fs').writeFileSync('$STORY_STAGE/script-$name.json', JSON.stringify(f))"
}

write_harmless() {
    cat > "$STORY_DIR/migrations/20261101-0900-book-language.migql.yaml" <<'EOF'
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
    sed -i 's/  stock       integer       not null,/  stock       integer       not null,\n  language    varchar(2),/' "$STORY_DIR/schema/101-generated.sql"
}

write_mistake() {
    cat > "$STORY_DIR/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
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
    sed -i 's/  constraint ck_book_price check (price_cents >= 0)/  constraint ck_book_price check (price_cents >= 0),\n  constraint ck_book_stock check (stock >= 0)/' "$STORY_DIR/schema/101-generated.sql"
}

bad_row()  { psqlx "$1" "insert into book (id, title, author, price_cents, stock) values (900005, 'Returned twice', 'A. Author', 990, -1)"; }

# =====================================================================================
# Build the project once: 1.3.0 (baseline+), 1.4.0 (harmless), 1.5.0 (the mistake).
# =====================================================================================
say "=== more stories: five stories on the bookshop ==="

new_project
(cd "$STORY_DIR" && "$MIG" release 1.3.0 >/dev/null 2>&1)
write_harmless
stage_release 1.4.0
write_mistake
stage_release 1.5.0

# =====================================================================================
# Story 1: The repair edits the part without `changed`.
# =====================================================================================
if want 1; then
say ""
say "=== STORY 1: the repair edits the part without \`changed\` ==="
say "=== The repair adds a floor to the mistake snippet but omits \`changed\`. ==="

cat > "$STORY_DIR/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
migration: 20261201-0900-book-stock-check
uid: 01JM0000000000000000000040
doc: The stock of a book is never negative.

parts:
  - stock-floor:
      do: update book set stock = 0 where stock < 0
  - stock-not-negative:
      constraint-add-check:
        name: ck_book_stock
        table: book
        check: stock >= 0
EOF

say "--- mig compile:"
(cd "$STORY_DIR" && "$MIG" compile 2>&1)
say "--- mig test:"
(cd "$STORY_DIR" && "$MIG" test --project . 2>&1)

say "--- the three installations, each on a fresh database:"

say "=== broken: the upgrade to 1.5.0 failed (stock -1), then the repair ==="
DB=t4ms1_broken
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
bad_row "$DB" >/dev/null
run "$DB" "$STORY_STAGE/script-1.5.0.sql" >/dev/null 2>&1
say "--- the repair (compiled without \`changed\`):"
stage_current repair1
run "$DB" "$STORY_STAGE/script-repair1.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
say "--- the -1 row, and whether the floor fixed it:"
psqlx "$DB" "select id || ': stock=' || stock from book where stock < 0"
drop "$DB"

say "=== lucky: upgraded to 1.5.0 with no bad row, then the repair ==="
DB=t4ms1_lucky
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
run "$DB" "$STORY_STAGE/script-1.5.0.sql" >/dev/null 2>&1
say "--- the repair on lucky:"
run "$DB" "$STORY_STAGE/script-repair1.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
drop "$DB"

say "=== never-there: at 1.4.0, then the repair ==="
DB=t4ms1_never
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
say "--- the repair on never-there:"
run "$DB" "$STORY_STAGE/script-repair1.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
drop "$DB"
fi

# =====================================================================================
# Story 2: The repair retires the part and forgets what later parts needed from it.
# =====================================================================================
if want 2; then
say ""
say "=== STORY 2: the repair retires the part and forgets what later parts needed ==="
say "=== A later snippet's \`when: ran\` names the retired part. ==="
say "=== The repair drops the check left behind by the failed part and adds the wider one. ==="

new_project
(cd "$STORY_DIR" && "$MIG" release 1.3.0 >/dev/null 2>&1)
write_harmless
stage_release 1.4.0
write_mistake
# A later snippet (also released in 1.5.0) that depends on the part having run.
# The mig_log table has: id, run_id, at, event, snippet_name, part, step, message.
cat > "$STORY_DIR/migrations/20261202-0900-book-stock-log.migql.yaml" <<'EOF'
migration: 20261202-0900-book-stock-log
uid: 01JM0000000000000000000042
doc: Logs the stock of every book after the check ran.

parts:
  - log-stock:
      when: ran book-stock-check.stock-not-negative
      do: |
        insert into mig_log (run_id, at, event, snippet_name, part, step, message)
        select r.id, current_timestamp, 'info', 'book-stock-check', 'stock-not-negative', 1, 'stock check ran'
        from mig_run r where r.id = (select max(id) from mig_run)
EOF
(cd "$STORY_DIR" && "$MIG" release 1.5.0 >/dev/null 2>&1)
compile_stop
cp "$STORY_DIR/build/migace/migration-script-pg.sql" "$STORY_STAGE/script-1.5.0.sql"
cp "$STORY_DIR/build/migace/migration-script-pg.json" "$STORY_STAGE/script-1.5.0.json"
node -e "const f=require('$STORY_STAGE/script-1.5.0.json'); f.script='script-1.5.0.sql'; require('fs').writeFileSync('$STORY_STAGE/script-1.5.0.json', JSON.stringify(f))"

# The repair: the whole snippet is retired; a new snippet drops whatever check is
# there and adds the wider one. The drop is needed because a part that failed left
# its NOT VALID constraint behind (finding t4-repair-does-not-take-effect-on-broken.md).
cat > "$STORY_DIR/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
migration: 20261201-0900-book-stock-check
uid: 01JM0000000000000000000040
retired: The check was too strict. The whole snippet is retired; a new snippet adds the check with a wider set.

parts:
  - stock-not-negative:
      retired: The whole snippet is retired. The new snippet below drops the old rule and adds the wider one.
      constraint-add-check:
        name: ck_book_stock
        table: book
        check: stock >= 0
EOF
cat > "$STORY_DIR/migrations/20261210-0900-book-stock-wide.migql.yaml" <<'EOF'
migration: 20261210-0900-book-stock-wide
uid: 01JM0000000000000000000043
doc: The stock of a book is never below -10.

parts:
  - drop-old-check:
      doc: Drops the rule that the retired snippet left behind, so the new one can go in.
      native:
        postgresql: |
          do $$
          begin
            if exists (select 1 from pg_constraint where conname = 'ck_book_stock') then
              alter table book drop constraint ck_book_stock;
            end if;
          end $$;
  - stock-wide:
      constraint-add-check:
        name: ck_book_stock
        table: book
        check: stock >= -10
EOF
sed -i 's/  constraint ck_book_stock check (stock >= 0)/  constraint ck_book_stock check (stock >= -10)/' "$STORY_DIR/schema/101-generated.sql"
stage_current repair2

say "--- mig test on the project with the retired snippet:"
(cd "$STORY_DIR" && "$MIG" test --project . 2>&1)

say "--- the three installations, each on a fresh database:"

say "=== broken: the upgrade to 1.5.0 failed (stock -1), then the repair ==="
DB=t4ms2_broken
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
bad_row "$DB" >/dev/null
run "$DB" "$STORY_STAGE/script-1.5.0.sql" >/dev/null 2>&1
say "--- the state after the failure (the NOT VALID rule that stayed behind):"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
say "--- the repair on broken:"
run "$DB" "$STORY_STAGE/script-repair2.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
say "--- the -1 row, and whether the new rule holds it:"
psqlx "$DB" "select id || ': stock=' || stock from book where stock < 0"
drop "$DB"

say "=== lucky: upgraded to 1.5.0 with no bad row, then the repair ==="
DB=t4ms2_lucky
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
run "$DB" "$STORY_STAGE/script-1.5.0.sql" >/dev/null 2>&1
say "--- the repair on lucky:"
run "$DB" "$STORY_STAGE/script-repair2.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
drop "$DB"

say "=== never-there: at 1.4.0, then the repair ==="
DB=t4ms2_never
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
say "--- the repair on never-there:"
run "$DB" "$STORY_STAGE/script-repair2.sql"
say "--- the constraint that is there:"
psqlx "$DB" "select conname || ': ' || pg_get_constraintdef(oid) from pg_constraint where conname = 'ck_book_stock'"
drop "$DB"
fi

# =====================================================================================
# Story 3: The repair has a `when` that is true in the wrong installations.
# =====================================================================================
if want 3; then
say ""
say "=== STORY 3: the repair has a \`when\` that is true in the wrong installations ==="
say "=== A data repair that runs where a book has a price above 1000000. ==="
say "=== The lucky installations hold such a book too; the repair runs there. ==="

new_project
(cd "$STORY_DIR" && "$MIG" release 1.3.0 >/dev/null 2>&1)
write_harmless
stage_release 1.4.0
write_mistake
stage_release 1.5.0

# A repair that runs where a book has a price above 1000000. The team means it to
# run only on the installations that never had the mistake (the lucky ones), but
# the condition is on the data, and the data is the same everywhere. So it runs
# everywhere it should not: on the broken installation too, where it does no good.
# The repair is a data repair: it caps the price of every book above 1000000.
# The expensive book is inserted after the 1.4.0 install, so it is there in all three
# installations. The repair runs on never-there (where it should not) and on broken
# (where it does no good, because the mistake is in the stock, not the price).
cat > "$STORY_DIR/migrations/20270101-0900-book-price-cleanup.migql.yaml" <<'EOF'
migration: 20270101-0900-book-price-cleanup
uid: 01JM0000000000000000000044
doc: Cleans up books with a price above 1000000.

parts:
  - fix-high-prices:
      when: exists (select 1 from book where price_cents > 1000000)
      do: update book set price_cents = 1000000 where price_cents > 1000000
EOF
stage_current repair3

say "--- mig test on the project with the repair:"
(cd "$STORY_DIR" && "$MIG" test --project . 2>&1)

say "--- the three installations, each on a fresh database:"

say "=== broken: the upgrade to 1.5.0 failed (stock -1), then the repair ==="
DB=t4ms3_broken
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
psqlx "$DB" "insert into book (id, title, author, price_cents, stock) values (900006, 'Expensive book', 'A. Author', 2000000, 5)"
bad_row "$DB" >/dev/null
run "$DB" "$STORY_STAGE/script-1.5.0.sql" >/dev/null 2>&1
say "--- the repair on broken (the condition is true, so it runs; the mistake is not fixed):"
run "$DB" "$STORY_STAGE/script-repair3.sql"
say "--- the -1 row, whether the repair touched it (it did not):"
psqlx "$DB" "select id || ': stock=' || stock from book where stock < 0"
drop "$DB"

say "=== lucky: upgraded to 1.5.0 with no bad row, then the repair ==="
DB=t4ms3_lucky
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
psqlx "$DB" "insert into book (id, title, author, price_cents, stock) values (900006, 'Expensive book', 'A. Author', 2000000, 5)"
run "$DB" "$STORY_STAGE/script-1.5.0.sql" >/dev/null 2>&1
say "--- the repair on lucky (the condition is true, so it runs; this is where it is meant):"
run "$DB" "$STORY_STAGE/script-repair3.sql"
say "--- what the repair changed on lucky (the price is capped, as meant):"
psqlx "$DB" "select id || ': price_cents=' || price_cents from book where id = 900006"
drop "$DB"

say "=== never-there: at 1.4.0, then the repair ==="
DB=t4ms3_never
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
psqlx "$DB" "insert into book (id, title, author, price_cents, stock) values (900006, 'Expensive book', 'A. Author', 2000000, 5)"
say "--- the repair on never-there (the condition is true, so it runs; this is where it should not):"
run "$DB" "$STORY_STAGE/script-repair3.sql"
say "--- what the repair changed on never-there (the price is capped, though nothing was wrong):"
psqlx "$DB" "select id || ': price_cents=' || price_cents from book where id = 900006"
drop "$DB"
fi

# =====================================================================================
# Story 4: A part that is right in one time zone.
# =====================================================================================
if want 4; then
say ""
say "=== STORY 4: a part that is right in one time zone ==="
say "=== A data part casts a timestamptz to a date. Berlin and New York, same rows. ==="

new_project
(cd "$STORY_DIR" && "$MIG" release 1.3.0 >/dev/null 2>&1)
write_harmless
stage_release 1.4.0

# The bookshop has no timestamptz column in user tables. Add one via a new snippet,
# then a data part casts it to a date. The result differs by timezone for a timestamp
# near midnight UTC.
# The orders table in the baseline has: id, customer_id, status, created_at, total_cents.
# The status_id column is added by the 20260518-1000-order-status migration.
# The order_status table has codes: OPEN, PAID, SHIPPED, CANCELLED, UNKNOWN.
cat > "$STORY_DIR/migrations/20270101-0900-order-tz-date.migql.yaml" <<'EOF'
migration: 20270101-0900-order-tz-date
uid: 01JM0000000000000000000045
doc: The order's created_at gets a timestamptz column and a date column.

parts:
  - add-tz-column:
      do: alter table orders add column created_at_tz timestamptz
  - fill-tz-column:
      do: update orders set created_at_tz = cast(created_at as timestamptz) where created_at_tz is null
  - add-date-column:
      do: alter table orders add column created_date date
  - fill-date:
      do: update orders set created_date = cast(created_at_tz as date) where created_date is null
EOF
sed -i 's/  ship_by     date,/  ship_by     date,\n  created_at_tz timestamptz,\n  created_date date,/' "$STORY_DIR/schema/101-generated.sql"
stage_current tz

# Two databases, same rows, different timezones set at the database level.
DBB=t4ms4_berlin
DBN=t4ms4_newyork
drop "$DBB"; create "$DBB"
drop "$DBN"; create "$DBN"
psql -h "$PGHOST" -U postgres -c "alter database $DBB set timezone = 'Europe/Berlin'" >/dev/null 2>&1
psql -h "$PGHOST" -U postgres -c "alter database $DBN set timezone = 'America/New_York'" >/dev/null 2>&1

# Install the baseline (1.4.0) on both.
run "$DBB" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
run "$DBN" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1

# Insert a customer first (the baseline has none at id 1 after the order-status migration),
# then an order with a timestamp that is near midnight UTC. The orders table after 1.4.0
# has: id, customer_id, status, created_at, total_cents, status_id.
psqlx "$DBB" "insert into customer (id, name, email, created_at, loyalty_level) values (900001, 'Timezone tester', 'tz@example.org', '2026-01-01 00:00:00', 'GOLD')"
psqlx "$DBN" "insert into customer (id, name, email, created_at, loyalty_level) values (900001, 'Timezone tester', 'tz@example.org', '2026-01-01 00:00:00', 'GOLD')"
psqlx "$DBB" "insert into orders (id, customer_id, status, created_at, total_cents, status_id) values (900001, 900001, 'SHIPPED', '2026-06-15 23:30:00', 1000, (select id from order_status where code = 'SHIPPED'))"
psqlx "$DBN" "insert into orders (id, customer_id, status, created_at, total_cents, status_id) values (900001, 900001, 'SHIPPED', '2026-06-15 23:30:00', 1000, (select id from order_status where code = 'SHIPPED'))"

say "--- the columns of orders before the migration (the query must use what is there):"
psqlx "$DBB" "select attname || ': ' || format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'orders'::regclass and attnum > 0 and not attisdropped"

# Run the migration on both.
run "$DBB" "$STORY_STAGE/script-tz.sql" >/dev/null 2>&1
run "$DBN" "$STORY_STAGE/script-tz.sql" >/dev/null 2>&1

say "--- the created_date in Berlin:"
psqlx "$DBB" "select id || ': created_at=' || created_at || ' created_at_tz=' || created_at_tz || ' created_date=' || created_date from orders where id = 900001"
say "--- the created_date in New York:"
psqlx "$DBN" "select id || ': created_at=' || created_at || ' created_at_tz=' || created_at_tz || ' created_date=' || created_date from orders where id = 900001"
say "--- the timezone of each session:"
psqlx "$DBB" "show timezone"
psqlx "$DBN" "show timezone"

drop "$DBB"; drop "$DBN"
fi

# =====================================================================================
# Story 5: A snippet that is right alone and wrong after another one that was merged late.
# =====================================================================================
if want 5; then
say ""
say "=== STORY 5: a snippet that is right alone and wrong after another one that was merged late ==="
say "=== Two snippets on the same column, the older one merged after a release that has the newer one. ==="

new_project
(cd "$STORY_DIR" && "$MIG" release 1.3.0 >/dev/null 2>&1)
write_harmless
stage_release 1.4.0

# The released snippet (20261101-0900-book-language) stays as it was in 1.4.0.
# The newer snippet (20270102-0900-book-isbn) is released in 1.5.0, with the schema
# column added at the same time. The older snippet (20270101-0900-book-isbn-old)
# is merged late, after 1.5.0 shipped. The merge script runs the older snippet on
# top of a 1.5.0 install, and it fails because the column is already there.
cat > "$STORY_DIR/migrations/20270102-0900-book-isbn.migql.yaml" <<'EOF'
migration: 20270102-0900-book-isbn
uid: 01JM0000000000000000000047
doc: A book has an ISBN.

parts:
  - add-isbn:
      do: alter table book add column isbn varchar(13)

testdata:
  - table: book
    fill: all
EOF
sed -i 's/  language    varchar(2),/  language    varchar(2),\n  isbn        varchar(13),/' "$STORY_DIR/schema/101-generated.sql"
stage_release 1.5.0
cat > "$STORY_DIR/migrations/20270101-0900-book-isbn-old.migql.yaml" <<'EOF'
migration: 20270101-0900-book-isbn-old
uid: 01JM0000000000000000000046
doc: A book has an ISBN.

parts:
  - add-isbn:
      do: alter table book add column isbn varchar(13)

testdata:
  - table: book
    fill: all
EOF
stage_current merge

say "--- mig test on the project with the two snippets:"
(cd "$STORY_DIR" && "$MIG" test --project . 2>&1)

say "--- the three installations, each on a fresh database:"

say "=== never-there: at 1.4.0, then the merge script ==="
DB=t4ms5_never
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.4.0.sql" --install >/dev/null 2>&1
say "--- the merge script on never-there:"
run "$DB" "$STORY_STAGE/script-merge.sql"
say "--- the columns that are there:"
psqlx "$DB" "select attname || ': ' || format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'book'::regclass and attname in ('language', 'isbn') and attnum > 0 order by attnum"
drop "$DB"

say "=== lucky: at 1.5.0, then the merge script ==="
DB=t4ms5_lucky
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.5.0.sql" --install >/dev/null 2>&1
say "--- the merge script on lucky:"
run "$DB" "$STORY_STAGE/script-merge.sql"
say "--- the columns that are there:"
psqlx "$DB" "select attname || ': ' || format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'book'::regclass and attname in ('language', 'isbn') and attnum > 0 order by attnum"
drop "$DB"

say "=== broken: the merge script fails at the older snippet, then runs again ==="
DB=t4ms5_broken
drop "$DB"; create "$DB"
run "$DB" "$STORY_STAGE/script-1.5.0.sql" --install >/dev/null 2>&1
say "--- the merge script (it fails at the older snippet, the column already exists):"
run "$DB" "$STORY_STAGE/script-merge.sql"
say "--- the columns that are there after the failure:"
psqlx "$DB" "select attname || ': ' || format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'book'::regclass and attname in ('language', 'isbn') and attnum > 0 order by attnum"
say "--- the merge script again (does it continue?):"
run "$DB" "$STORY_STAGE/script-merge.sql"
say "--- the columns that are there after the second run:"
psqlx "$DB" "select attname || ': ' || format_type(atttypid, atttypmod) from pg_attribute where attrelid = 'book'::regclass and attname in ('language', 'isbn') and attnum > 0 order by attnum"
drop "$DB"
fi

say ""
say "=== end of more-stories.sh ==="