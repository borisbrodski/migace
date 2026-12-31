#!/usr/bin/env bash
# rename-under-load.sh — "start" of a rename while the application changes one row after the other: how long does a write wait?
#
#   [TWO=yes] RUNNER=<migace-runner> rename-under-load.sh plain|parted [version of PostgreSQL] [rows]
#
# TWO=yes: a transaction changes two rows with 5 ms between them, so that the copy has to give way.
#
# "parted": the same table in three partitions. "mig baseline" refuses such a table, so the script is the one for the plain table;
# its statements are the same, since a script does not look at the kind of a table.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; MIG="$(cd "$HERE/../../.." && pwd)/cli/bin/mig.mjs"; P="$HERE/../ground/pg.sh"; KIND="$1"; ROWS="${3:-600000}"; NAME="load-$KIND-$$"; ENGINE="${ENGINE:-podman}"
work="$(mktemp -d)"; "$P" up "$NAME" "${2:-18}" >/dev/null || exit 1; trap '"$P" down "$NAME" >/dev/null; rm -r "$work"' EXIT
export MIGACE_PASSWORD; MIGACE_PASSWORD="$("$P" password "$NAME")"; mkdir "$work/schema" "$work/migrations"; cd "$work" || exit 1
mig() { node "$MIG" "$@" > "$work/log" 2>&1 || { cat "$work/log"; exit 1; }; }
q() { "$ENGINE" exec -i "migace-pg-$NAME" psql -X -q -At -v ON_ERROR_STOP=1 -U postgres -d shop; }
table() { echo "create table book (id bigint not null, $1 varchar(100), primary key (id));" > schema/101.sql; }
table author; echo 'dialects: [postgresql]' > migace.yaml; mig baseline 1.0.0 --no-llm; printf 'dialects: [postgresql]\nname: shop\nha:\n  enabled: true\n' > migace.yaml
mig release 1.0.0 --ha-relevant; mig ha-baseline 1.0.0; mig compile --output old.sql; table written_by
printf 'migration: 20270101-0900-r\nuid: 01KE2000000000000000000001\ndoc: Rename\n\nparts:\n  - r:\n      column-rename: { table: book, from: author, to: written_by }\n      new-column:\n        - alter table book add column written_by varchar(100)\n' > migrations/20270101-0900-r.migql.yaml
mig compile --output new.sql
"$ENGINE" exec "migace-pg-$NAME" createdb -U postgres shop; url="$("$P" url "$NAME" shop)"
"$RUNNER" migrate --install --yes --url "$url" --user postgres old.sql > log 2>&1 || cat log
[ "$KIND" = parted ] && q <<SQL
drop table book; create table book (id bigint not null, author varchar(100), primary key (id)) partition by range (id);
create table book_1 partition of book for values from (minvalue) to ($((ROWS / 3))); create table book_2 partition of book for values from ($((ROWS / 3))) to ($((ROWS * 2 / 3))); create table book_3 partition of book for values from ($((ROWS * 2 / 3))) to (maxvalue);
SQL
q <<< "insert into book select i, 'author ' || i from generate_series(1, $ROWS) i; vacuum analyze book"
"$ENGINE" exec -i "migace-pg-$NAME" sh -c 'cat > /tmp/w.sql' <<< "\\set i random(1, $ROWS)
update book set author = 'changed ' || :i where id = :i;"
[ -n "${TWO:-}" ] && "$ENGINE" exec -i "migace-pg-$NAME" sh -c 'cat > /tmp/w.sql' <<< "\\set i random(1, $ROWS / 2)
\\set k random($ROWS / 2 + 1, $ROWS)
begin;
update book set author = 'changed ' || :i where id = :i;
\\sleep 5 ms
update book set author = 'changed ' || :k where id = :k;
commit;"
"$ENGINE" exec "migace-pg-$NAME" sh -c "cd /tmp && pgbench -n -U postgres -c 8 -j 2 -R 400 -T ${SECONDS_OF_LOAD:-30} -l -f w.sql shop" > bench 2>&1 & bench=$!
sleep 4; from=$(date +%s%N); timeout 120 "$RUNNER" start --yes --url "$url" --user postgres new.sql > start.log 2>&1; code=$?; took=$((($(date +%s%N) - from) / 1000000))
wait $bench
# The third number of a line of pgbench is the time of a transaction in microseconds.
echo "$KIND${TWO:+, two rows}, $ROWS rows, $("$ENGINE" exec "migace-pg-$NAME" sh -c "cat /tmp/pgbench_log.*" | awk '{ n++; if ($3 > m) m = $3; if ($3 > 500000) s++; if ($3 > 5000000) f++ } END { printf "%d writes, the longest %.1f s, %d waited over 0.5 s, %d over 5 s", n, m / 1e6, s, f }'); start: code $code, $((took / 1000)).$((took % 1000 / 100)) s"
echo "$KIND, rows that differ: $(q <<< 'select count(*) from book where author is distinct from written_by'), portions that gave way: $(grep -c 'gives way' start.log); $(grep -E 'ERROR|Done' start.log | tail -1 | cut -c1-150)"; grep -E 'failed|ERROR' bench | head -2
