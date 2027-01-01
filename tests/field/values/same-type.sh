#!/usr/bin/env bash
# same-type.sh — a conversion that keeps the type, in a rolling project: is it proven, is the table rewritten, and how long does a reader wait? MIG=<mig.mjs> RUNNER=<migace-runner> JDBC=<driver, if the runner needs one> [ROWS=1000000]
set -u; W=$(mktemp -d "${TMPDIR:-/tmp}/same-type-XXXXXX"); N=mig-same-type-$$; trap 'podman rm -f $N > /dev/null 2>&1; rm -rf "$W"' EXIT; cd "$W" || exit 1; mkdir schema migrations
printf 'dialects: [ postgresql ]\nname: bookshop\nha:\n  enabled: true\n' > migace.yaml; echo 'create table book (id bigint primary key, note varchar(50));' > schema/101.sql
{ node "$MIG" baseline 1.0.0 --no-llm; node "$MIG" release 1.0.0 --ha-relevant; node "$MIG" ha-baseline 1.0.0; node "$MIG" compile --output old.sql; } > out 2>&1 || cat out
printf 'migration: 20270102-0900-a\nuid: 01MB7XFQKTTZD3EZ1C9XAPVC5B\ndoc: A\n\nparts:\n  - a:\n      do: alter table book alter column note type varchar(50) using upper(note)\n\ntestdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n' > migrations/20270102-0900-a.migql.yaml
node "$MIG" test --output new.sql | grep -iE 'start:|warning|Proven'
podman run -d --rm --name "$N" --memory 900m --memory-swap 900m -e POSTGRES_PASSWORD=x -p 127.0.0.1::5432 docker.io/library/postgres:17 > /dev/null; for _ in $(seq 40); do podman exec "$N" pg_isready -h 127.0.0.1 -U postgres -q && break; sleep 1; done
PORT=$(podman port "$N" 5432 | cut -d: -f2); q() { podman exec -i "$N" psql -h 127.0.0.1 -U postgres -X -q "$@" 2>&1; }; run() { MIGACE_PASSWORD=x JAVA_OPTS=-Xmx256m "$RUNNER" "$1" --yes --url "jdbc:postgresql://127.0.0.1:$PORT/postgres" --user postgres "${@:2}" > run.log 2>&1; echo "run $1: $?"; }
run migrate --install old.sql; tail -2 run.log; q -c "insert into book select i, 'a note of book ' || i from generate_series(1, ${ROWS:-1000000}) i" -Atc "select relfilenode from pg_class where relname = 'book'"
cat > reader.sql <<'R'
select count(*) from book where id = 7;
R
podman cp reader.sql "$N:/reader.sql"; podman exec "$N" sh -c 'pgbench -h 127.0.0.1 -U postgres -n -f /reader.sql -c 1 -T 25 -l --log-prefix=/tmp/r postgres' > bench 2>&1 & sleep 2; run start new.sql; tail -3 run.log | cut -c1-200; wait %1; podman exec "$N" sh -c 'cat /tmp/r*' | awk '{if ($3 > m) m = $3} END {printf "longest read of one row: %.0f ms, of %d\n", m / 1000, NR}'
q -Atc "select relfilenode, (select note from book where id = 7) from pg_class where relname = 'book'"
