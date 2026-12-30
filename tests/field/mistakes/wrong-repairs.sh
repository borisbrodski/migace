#!/usr/bin/env bash
# tests/field/mistakes/wrong-repairs.sh
# T4 point 3: "Repairs that are themselves wrong", one of them, played on one computer
# (no cluster, no rolling upgrade). Against four installations. What does mig test
# say to the team before the release?
#
# The mistake is a check that no book's stock is negative; one installation has a book
# with the stock -1 (the row below, ids from 900000 which the bookshop does not have).
#
#   (b) the repair is right for the broken installations and breaks the lucky ones:
#       the team EDITS the mistake snippet to add a floor for the bad rows; the edited
#       snippet re-runs on the broken install (which never finished it), but on the lucky
#       install (which did finish it) the part is already done and is not run again.
#
# The repair is wrong. The question is what mig test says before the release.
#
# The project is built from examples/bookshop (committed): released as 1.3.0, a harmless
# snippet released as 1.4.0, the mistake released as 1.5.0, the wrong repair compiled on
# top. The four installations, on PostgreSQL at $PGHOST:
#   never-there      at 1.4.0, never had the release with the mistake
#   lucky             upgraded to 1.5.0, the part did not fail there (no bad row)
#   broken            the upgrade failed at the part (a -1 row), nobody repaired it
#   repaired-by-hand  the upgrade failed, an administrator fixed the row, ran again
#
# Run: bash tests/field/mistakes/wrong-repairs.sh   (needs the runner, mig, PostgreSQL)
# Logs land in /workspace/logs/wrong-repairs-*.log when run detached.
set -u

PGHOST="${PGHOST:-/workspace/pgrun}"
PGHOST_TCP="${PGHOST_TCP:-127.0.0.1}"
PGPORT="${PGPORT:-5432}"
RUNNER="${RUNNER:-/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner}"
REPO="$(cd "$(dirname "$0")/../../.." && pwd)"
MIG="$REPO/node_modules/.bin/mig"
BASE="$REPO/examples/bookshop"
MIGACE_PASSWORD="${MIGACE_PASSWORD:-}"

say() { printf '%s\n' "$*"; }
psqlx() { psql -h "$PGHOST" -U postgres -d "$1" -Atc "$2" 2>&1; }
drop() { psql -h "$PGHOST" -U postgres -c "drop database if exists $1" >/dev/null 2>&1; }
create() { psql -h "$PGHOST" -U postgres -c "create database $1" >/dev/null 2>&1; }
# Run the runner on a database. $1 db, $2 script, rest = options.
run() {
    local db="$1" script="$2"; shift 2
    MIGACE_PASSWORD="$MIGACE_PASSWORD" "$RUNNER" migrate --yes "$@" \
        --url "jdbc:postgresql://$PGHOST_TCP:$PGPORT/$db" --user postgres "$script" 2>&1
}

# Build the project with the mistake released as 1.5.0 and the wrong repair compiled on
# top. Prints the project dir. The per-release scripts are kept as script-1.4.0.sql,
# script-1.5.0.sql, script-repair.sql beside the project.
build_project() {
    local dir
    dir="$(mktemp -d /tmp/wrong-repairs-b.XXXXXX)"
    cp -r "$BASE"/. "$dir"/
    mkdir -p "$dir/.."   # the scripts go beside the project (the framework does this too)

    # 1.3.0: release the bookshop as it is.
    (cd "$dir" && "$MIG" release 1.3.0 >/dev/null 2>&1)
    # 1.4.0: one harmless snippet (a book says its language).
    cat > "$dir/migrations/20261101-0900-book-language.migql.yaml" <<'EOF'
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
    sed -i 's/  stock       integer       not null,/  stock       integer       not null,\n  language    varchar(2),/' "$dir/schema/101-generated.sql"
    (cd "$dir" && "$MIG" release 1.4.0 >/dev/null 2>&1 && "$MIG" compile >/dev/null 2>&1)
    cp "$dir/build/migace/migration-script-pg.sql" "$dir/../script-1.4.0.sql"

    # The mistake: a check that no book's stock is negative. Released as 1.5.0.
    cat > "$dir/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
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
    sed -i 's/  constraint ck_book_price check (price_cents >= 0)/  constraint ck_book_price check (price_cents >= 0),\n  constraint ck_book_stock check (stock >= 0)/' "$dir/schema/101-generated.sql"
    (cd "$dir" && "$MIG" release 1.5.0 >/dev/null 2>&1 && "$MIG" compile >/dev/null 2>&1)
    cp "$dir/build/migace/migration-script-pg.sql" "$dir/../script-1.5.0.sql"

    # The wrong repair: edit the mistake snippet to add a floor for the bad rows.
    cat > "$dir/migrations/20261201-0900-book-stock-check.migql.yaml" <<'EOF'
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
    (cd "$dir" && "$MIG" compile >/dev/null 2>&1)
    cp "$dir/build/migace/migration-script-pg.sql" "$dir/../script-repair.sql"
    echo "$dir"
}

say "=== wrong repairs: the edited-snippet repair against four installations ==="

DIRB="$(build_project)"
say "=== what mig test says about the wrong repair before the release ==="
(cd "$DIRB" && "$MIG" test --project . 2>&1)

# lucky: upgraded to 1.5.0, the part did not fail (no bad row). Then the repair.
say "=== lucky: upgraded to 1.5.0 with no bad row, then the repair ==="
DBB2=t4wr_b2
drop "$DBB2"; create "$DBB2"
run "$DBB2" "$DIRB/../script-1.4.0.sql" --install >/dev/null 2>&1
run "$DBB2" "$DIRB/../script-1.5.0.sql" >/dev/null 2>&1
say "  the repair on lucky: does the edited part re-run?"
run "$DBB2" "$DIRB/../script-repair.sql" 2>&1 | grep -E "stock-floor|stock-not-negative|already done|another version|Done" | head -5

# broken: the upgrade failed at the part (a -1 row). Then the repair.
say "=== broken: the upgrade failed at the part (a -1 row), then the repair ==="
DBB3=t4wr_b3
drop "$DBB3"; create "$DBB3"
run "$DBB3" "$DIRB/../script-1.4.0.sql" --install >/dev/null 2>&1
psql -h "$PGHOST" -U postgres -d "$DBB3" -c "insert into book (id, title, author, price_cents, stock) values (900005, 'Returned twice', 'Ann Author', 990, -1)" >/dev/null 2>&1
say "  the upgrade to 1.5.0 fails at the part:"
run "$DBB3" "$DIRB/../script-1.5.0.sql" 2>&1 | grep -E "violated|Failed|ERROR|stock" | head -3
say "  the repair on broken: the failed part is retried first"
run "$DBB3" "$DIRB/../script-repair.sql" 2>&1 | grep -E "stock-floor|stock-not-negative|violated|Failed|Done|already done" | head -5

# repaired-by-hand: the upgrade failed, an admin fixed the row, ran again. Then the repair.
say "=== repaired-by-hand: the admin fixed the row, then the repair ==="
DBB4=t4wr_b4
drop "$DBB4"; create "$DBB4"
run "$DBB4" "$DIRB/../script-1.4.0.sql" --install >/dev/null 2>&1
psql -h "$PGHOST" -U postgres -d "$DBB4" -c "insert into book (id, title, author, price_cents, stock) values (900005, 'Returned twice', 'Ann Author', 990, -1)" >/dev/null 2>&1
run "$DBB4" "$DIRB/../script-1.5.0.sql" >/dev/null 2>&1   # fails
psql -h "$PGHOST" -U postgres -d "$DBB4" -c "update book set stock = 0 where stock < 0" >/dev/null 2>&1
run "$DBB4" "$DIRB/../script-1.5.0.sql" >/dev/null 2>&1   # now succeeds
say "  the repair on repaired-by-hand:"
run "$DBB4" "$DIRB/../script-repair.sql" 2>&1 | grep -E "stock-floor|stock-not-negative|Done|already done" | head -4

# never-there: at 1.4.0, never had the release. The repair runs on it.
say "=== never-there: at 1.4.0, then the repair ==="
DBB1=t4wr_b1
drop "$DBB1"; create "$DBB1"
run "$DBB1" "$DIRB/../script-1.4.0.sql" --install >/dev/null 2>&1
say "  the repair on never-there:"
run "$DBB1" "$DIRB/../script-repair.sql" 2>&1 | grep -E "stock-floor|stock-not-negative|Done" | head -3

for d in "$DBB1" "$DBB2" "$DBB3" "$DBB4"; do drop "$d"; done

say ""