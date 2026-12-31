#!/usr/bin/env bash
# wrong-key.sh — a foreign key to the wrong table fails at the check of the rows, and the next release corrects the same part (story 4 of
# repairs-themselves-wrong.sh, as a project of its own).   RUNNER=<migace-runner> wrong-key.sh [version of PostgreSQL]
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; MIG="$(cd "$HERE/../../.." && pwd)/cli/bin/mig.mjs"; P="$HERE/../ground/pg.sh"; NAME="wrongkey-$$"
work="$(mktemp -d)"; "$P" up "$NAME" "${1:-18}" >/dev/null || exit 1; trap '"$P" down "$NAME" >/dev/null; rm -r "$work"' EXIT
export MIGACE_PASSWORD; MIGACE_PASSWORD="$("$P" password "$NAME")"; mkdir "$work/schema" "$work/migrations"; cd "$work" || exit 1
mig() { node "$MIG" "$@" 2>&1; }
schema() { echo "create table book (id bigint not null, primary key (id)); create table customer (id bigint not null, primary key (id)); create table review (id bigint not null, book_id bigint, primary key (id)$1);" > schema/101.sql; }
snippet() { printf 'migration: 20270101-0900-review-fk\nuid: 01KE2000000000000000000001\n%sdoc: A foreign key of review\n\nparts:\n  - drop-old:\n      do: alter table review drop constraint fk_review_book\n  - fk:\n      constraint-add-foreign-key: { name: fk_review_book, table: review, columns: book_id, references: %s }\n' "$2" "$1" > migrations/20270101-0900-review-fk.migql.yaml; }
release() { echo "$1: $(mig test | grep -E 'roven|✗' | head -3 | tr '\n' ' ' | cut -c1-200)"; mig release "$1" >/dev/null; mig compile --output "$work/$1.sql" >/dev/null; }
run() { "$RUNNER" migrate --yes "${@:2}" --url "$("$P" url "$NAME" shop)" --user postgres "$work/$1.sql" 2>&1 | grep -E '^(ERROR|Done|Nothing)|starts again' | cut -c1-220; }
key() { echo "  the key: $("$P" psql "$NAME" -At -d shop -c "select pg_get_constraintdef(oid) from pg_constraint where conname = 'fk_review_book'")"; }
good=', constraint fk_review_book foreign key (book_id) references book'
echo 'dialects: [postgresql]' > migace.yaml; schema "$good"; mig baseline 1.0.0 --no-llm >/dev/null; release 1.0.0
schema ', constraint fk_review_book foreign key (book_id) references customer'; snippet customer ''; release 1.1.0
schema "$good"; snippet book $'changed: The key pointed to the wrong table.\n'; release 1.2.0
"$P" psql "$NAME" -q -c 'create database shop'; run 1.0.0 --install; "$P" psql "$NAME" -q -d shop -c 'insert into book values (10); insert into review values (1, 10)'
echo "== 1.1.0"; run 1.1.0; key; echo "== 1.2.0"; run 1.2.0; key; echo "== once more"; run 1.2.0
