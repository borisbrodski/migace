#!/usr/bin/env bash
# reference-rows.sh — a snippet brings a table with rows that every shop needs. Does a new installation have them, and who says when not?
#
#   RUNNER=<migace-runner> reference-rows.sh forgotten|as-the-page-says|not-listed|row-more-in-schema|row-changed|row-more-in-snippet
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; MIG="$(cd "$HERE/../../.." && pwd)/cli/bin/mig.mjs"; P="$HERE/../ground/pg.sh"; WAY="$1"; NAME="rows-$WAY-$$"
work="$(mktemp -d)"; trap '"$P" down "$NAME" >/dev/null 2>&1; rm -r "$work"' EXIT; mkdir "$work/schema" "$work/migrations"; cd "$work" || exit 1
mig() { node "$MIG" "$@" 2>&1; }
book='create table book (id bigint not null, title varchar(200) not null, primary key (id));'
echo 'dialects: [postgresql]' > migace.yaml; echo "$book" > schema/101.sql; mig baseline 1.0.0 --no-llm >/dev/null; mig release 1.0.0 >/dev/null; mig compile --output 1.0.0.sql >/dev/null
echo "$book create table genre (id bigint not null, name varchar(50) not null, primary key (id));" > schema/101.sql
rows="(1, 'Crime'), (2, 'Travel')"; extra=''
case "$WAY" in row-more-in-schema) rows="$rows, (3, 'Poetry')" ;; row-changed) rows="(1, 'Crime'), (2, 'Journeys')" ;; row-more-in-snippet) extra=$'\n          - { id: 3, name: \'Poetry\' }' ;; esac
[ "$WAY" = forgotten ] || echo "insert into genre (id, name) values $rows;" > schema/130-reference-data.sql
case "$WAY" in forgotten|not-listed) ;; *) printf 'dialects: [postgresql]\nreference-tables:\n  - genre\n' > migace.yaml ;; esac
cat > migrations/20270101-0900-genre.migql.yaml <<Y
migration: 20270101-0900-genre
uid: 01KE2000000000000000000001
doc: Books have a genre

parts:
  - genre:
      do: create table genre (id bigint not null, name varchar(50) not null, primary key (id))
  - genre-rows:
      insert:
        into: genre
        rows:
          - { id: 1, name: 'Crime' }
          - { id: 2, name: 'Travel' }$extra
Y
test="$(mig test)"; echo "$WAY: $(grep -E 'roven|error' <<< "$test" | head -1)"; grep -E '✗|warning|genre|note:' <<< "$test" | grep -v ' ok$' | head -6 | cut -c1-220 | sed 's/^/    /'
mig release 1.1.0 | grep -i -E 'warn|note' ; mig compile --output 1.1.0.sql | grep -i -E 'warn|error'
[ -f 1.1.0.sql ] || exit 0
"$P" up "$NAME" 18 >/dev/null; export MIGACE_PASSWORD; MIGACE_PASSWORD="$("$P" password "$NAME")"
run() { "$RUNNER" migrate --yes "${@:3}" --url "$("$P" url "$NAME" "$1")" --user postgres "$2" 2>&1 | grep -E '^ERROR' | cut -c1-200; }
for d in upgraded fresh; do "$P" psql "$NAME" -q -c "create database $d"; done
run upgraded 1.0.0.sql --install; run upgraded 1.1.0.sql; run fresh 1.1.0.sql --install
for d in upgraded fresh; do echo "    $d: $("$P" psql "$NAME" -At -d "$d" -c "select coalesce(string_agg(name, ', ' order by id), 'no rows') from genre")"; done
