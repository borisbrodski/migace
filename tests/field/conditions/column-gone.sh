#!/usr/bin/env bash
# column-gone.sh — a part was left out by a condition on a column, and a later release drops that column. What does the release after it do?
#
#   RUNNER=<migace-runner> column-gone.sh [version of PostgreSQL]
#
# 1.1.0 has the part, 1.2.0 drops the column, 1.3.0 adds another. One database takes every release, another goes from 1.0.0 to 1.3.0.
# Then the part is retired, which is the way out.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; MIG="$(cd "$HERE/../../.." && pwd)/cli/bin/mig.mjs"; P="$HERE/../ground/pg.sh"; NAME="gone-$$"; ENGINE="${ENGINE:-podman}"
work="$(mktemp -d)"; "$P" up "$NAME" "${1:-18}" >/dev/null || exit 1; trap '"$P" down "$NAME" >/dev/null; rm -r "$work"' EXIT
export MIGACE_PASSWORD; MIGACE_PASSWORD="$("$P" password "$NAME")"; mkdir -p "$work/p/schema" "$work/p/migrations"; cd "$work/p" || exit 1
mig() { node "$MIG" "$@" 2>&1; }
table() { echo "create table book (id bigint not null, title varchar(200) not null, $1 primary key (id));" > schema/101.sql; }
snippet() { printf 'migration: %s\nuid: %s\n%sdoc: %s\n\nparts:\n%s\n' "$1" "$2" "${5:-}" "$3" "$4" > "migrations/$1.migql.yaml"; }
release() { echo "$1: $(mig test | grep -E 'roven|: failed|does not exist' | tail -2 | tr '\n' ' ')"; mig release "$1" >/dev/null; mig compile --output "$work/$1.sql" >/dev/null; }
run() { echo "  $1, ${2}: $("$RUNNER" migrate --yes "${@:3}" --url "$("$P" url "$NAME" "$1")" --user postgres "$work/$2.sql" 2>&1 | grep -E '^(ERROR|Done|Nothing)' | tail -1 | cut -c1-150)"; }
repair() { snippet 20270101-0900-repair 01KE2000000000000000000001 'Some installations have books with a stock below zero' "  - repair:
      doc: Sets a stock below zero to zero.
${1:-}      when: exists (select 1 from book where stock < 0)
      do: update book set stock = 0 where stock < 0"; }

echo 'dialects: [postgresql]' > migace.yaml; table 'stock integer,'; mig baseline 1.0.0 --no-llm >/dev/null; release 1.0.0
repair; release 1.1.0
table ''; snippet 20270102-0900-stock-goes 01KE2000000000000000000002 'Books have no stock any more' '  - drop-stock:
      doc: Drops the column.
      do: alter table book drop column stock'; release 1.2.0
table 'isbn varchar(20),'; snippet 20270103-0900-isbn 01KE2000000000000000000003 'Books have a number' '  - add-isbn:
      doc: Adds the column.
      do: alter table book add column isbn varchar(20)

testdata:
  - table: book
    fill: all
  - table: book
    fill: required'; release 1.3.0
for d in every jump; do "$ENGINE" exec "migace-pg-$NAME" createdb -U postgres "$d"; run "$d" 1.0.0 --install; done
for r in 1.1.0 1.2.0 1.3.0; do run every "$r"; done; run jump 1.3.0
echo "== the part is retired"; repair $'      retired: The column stock goes with 1.2.0.\n'; release 1.3.1; run every 1.3.1; run jump 1.3.1
