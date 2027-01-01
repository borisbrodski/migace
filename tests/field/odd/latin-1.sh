#!/usr/bin/env bash
# latin-1.sh — files of a project that are not UTF-8: what arrives in the database of a customer?   MIG=<mig.mjs> RUNNER=<migace-runner> [POSTGRESQL=18] latin-1.sh
# A schema file and a snippet are written in Latin-1 (ISO 8859-1), as older editors on Windows do and as many old SQL scripts are.
set -uo pipefail; HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; PG="$HERE/../ground/pg.sh"; NAME="latin-$$"; W="$(mktemp -d)"; trap '"$PG" down "$NAME" > /dev/null; rm -r "$W"' EXIT; cd "$W" || exit 1; mkdir schema migrations; printf 'dialects: [ postgresql ]\nname: bookshop\n' > migace.yaml
echo 'create table author (id bigint primary key, name varchar(20));' > schema/101.sql; node "$MIG" baseline 1.0.0 --no-llm > /dev/null; node "$MIG" release 1.0.0 > /dev/null; node "$MIG" compile --output old.sql > /dev/null
printf "create table author (id bigint primary key, name varchar(20), town varchar(20) default 'K\xf6ln' not null);\n" > schema/101.sql; node "$MIG" make --batch --no-llm > /dev/null; f="$(ls migrations/*)"; echo "mig make writes: $(grep -a 'add column' "$f" | sed 's/^ *//')"
printf '\n' > add; printf "  - name-of-the-unknown:\n      do: update author set name = 'M\xfcller' where name is null\n\n" >> add; sed -i "/^testdata:/{
r add
N
}" "$f"; python3 - "$f" <<'PY'
import sys; p = sys.argv[1]; s = open(p, 'rb').read(); part = open('add', 'rb').read().lstrip(b'\n'); s = s.replace(part, b'').replace(b'\ntestdata:', b'\n' + part + b'testdata:', 1); open(p, 'wb').write(s)
PY
echo "mig test: $(node "$MIG" test 2>&1 | grep -aE 'roven|error|✗|warning' | head -3)"; node "$MIG" release 1.1.0 > /dev/null; node "$MIG" compile --output new.sql 2>&1 | grep -aiE 'warning|error'
"$PG" up "$NAME" "${POSTGRESQL:-18}" > /dev/null || exit 1; export MIGACE_PASSWORD; MIGACE_PASSWORD="$("$PG" password "$NAME")"; "$PG" psql "$NAME" -Xqc 'create database shop' < /dev/null; U="$("$PG" url "$NAME" shop)"; "$RUNNER" migrate --yes --install --url "$U" --user postgres old.sql > /dev/null 2>&1; "$PG" psql "$NAME" -d shop -Xqc 'insert into author (id) values (1)' < /dev/null; "$RUNNER" migrate --yes --url "$U" --user postgres new.sql 2>&1 | grep -E 'Done|ERROR'; echo "the row of the customer: $("$PG" psql "$NAME" -d shop -XAtc "select name || ', ' || town || ', bytes ' || encode(convert_to(name, 'UTF8'), 'hex') from author" < /dev/null)"
