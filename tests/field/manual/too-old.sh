#!/usr/bin/env bash
# too-old.sh — The page "The database is too old": databases of several pasts meet the script of a release whose old snippets are archived. MIG=<mig.mjs> RUNNER=<migace-runner>
set -u; W=$(mktemp -d "${TMPDIR:-/tmp}/too-old-XXXXXX"); N=mig-too-old-$$; trap 'podman rm -f $N > /dev/null 2>&1; rm -rf "$W"' EXIT; cd "$W" || exit 1; mkdir schema migrations; export MIGACE_PASSWORD=throwaway-1 JAVA_OPTS=-Xmx256m; U=01MB7XFQKTTZD3EZ1C9XAPVC5
m() { node "$MIG" "$@" > out 2>&1 || { echo "mig $*"; tail -6 out; }; }; snippet() { printf 'migration: %s\nuid: %s\ndoc: A\n\n%s\n\ntestdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n' "$1" "$U$2" "$3" > "migrations/$1.migql.yaml"; }; cols() { echo "create table book (id bigint primary key, title varchar(100)$1);" > schema/101.sql; }
printf 'dialects: [ postgresql ]\nname: bookshop\n' > migace.yaml; cols ''; m baseline 1.0.0 --no-llm; m release 1.0.0; m compile --output 1.0.0.sql
cols ', isbn varchar(17)'; snippet 20250301-0900-isbn A "parts:
  - add:
      do: alter table book add column isbn varchar(17)
  - odd-titles:
      when: exists (select 1 from book where title = 'odd')
      do: update book set title = 'even' where title = 'odd'
  - fill:
      do: update book set isbn = cast(100 / id as varchar(17)) where isbn is null"; m release 1.1.0; m compile --output 1.1.0.sql
cols ', isbn varchar(17), pages int'; snippet 20250601-0900-pages B "parts:
  - add:
      do: alter table book add column pages int"; m release 1.2.0; m compile --output 1.2.0.sql; sed 's/^doc: A/doc: The same with another text/' -i migrations/20250601*; m compile --output 1.3.0.sql; sed 's/^doc: The same.*/doc: A/' -i migrations/20250601*; m baseline 1.2.0 --release 1.2.0 --accept-unsettled; m archive --accept-unsettled; ls archive/*
cols ', isbn varchar(17), pages int, shelf int'; snippet 20260601-0900-shelf C "parts:
  - add:
      do: alter table book add column shelf int"; m test; m release 2.0.0; m compile --output 2.0.0.sql
podman run -d --rm --name "$N" --memory 500m --memory-swap 500m -e POSTGRES_PASSWORD=throwaway-1 -p 127.0.0.1::5432 docker.io/library/postgres:17 > /dev/null; for _ in $(seq 40); do podman exec "$N" pg_isready -h 127.0.0.1 -U postgres -q && break; sleep 1; done; PORT=$(podman port "$N" 5432 | cut -d: -f2)
q() { podman exec -i "$N" psql -h 127.0.0.1 -U postgres -X -q -At "$@" 2>&1; }; run() { local db=$1 what=$2; shift 2; echo "  \$ $what $*"; "$RUNNER" "$what" --url "jdbc:postgresql://127.0.0.1:$PORT/$db" --user postgres "$@" > run.log 2>&1; local code=$?; grep -vE '^(This session|The full run|Views, func)' run.log | cut -c1-460 | tail -"${L:-3}" | sed 's/^/    /'; echo "    = $code"; }
new() { echo; echo "### $*"; db=db$((${db#db} + 1)); q -c "create database $db"; L=1 run $db migrate --yes --install 1.0.0.sql > /dev/null; q -d $db -c "insert into book values (1, 'odd'), (2, null)"; }; db=db0
new "at 1.0.0, straight to 2.0.0, then by the way of the page"; run $db status 2.0.0.sql; run $db migrate --yes --dry-run 2.0.0.sql; run $db migrate --yes 2.0.0.sql; run $db check 2.0.0.sql; echo "  columns: $(q -d $db -c "select count(*) from information_schema.columns where table_name = 'book'")"; run $db migrate --yes 1.2.0.sql; run $db migrate --yes 2.0.0.sql
new "at 1.1.0: only one of the two archived ones is missing"; L=1 run $db migrate --yes 1.1.0.sql; run $db migrate --yes 2.0.0.sql
new "at 1.2.0, an archived part was left out by its condition, whose rows are there by now"; q -d $db -c "delete from book where title = 'odd'"; L=1 run $db migrate --yes 1.2.0.sql; q -d $db -c "insert into book values (3, 'odd')"; run $db migrate --yes 2.0.0.sql; echo "  $(q -d $db -c "select title from book where id = 3")"
new "an archived snippet failed half way (a division by zero) and was never repaired"; q -d $db -c "insert into book values (0, 'zero')"; run $db migrate --yes 1.1.0.sql; run $db migrate --yes 2.0.0.sql; echo "  the rows repaired by hand, and the way of the page"; q -d $db -c "delete from book where id = 0"; L=1 run $db migrate --yes 1.2.0.sql; L=1 run $db migrate --yes 2.0.0.sql
new "a new, empty database with 2.0.0, and then the script of before"; db=db$((${db#db} + 1)); q -c "create database $db"; L=2 run $db migrate --yes --install 2.0.0.sql; run $db migrate --yes 1.2.0.sql
look() { q -d $db -c "select '  the ledger: ' || string_agg(name || ' ' || coalesce(state::text, '-'), ', ' order by name) from mig_snippet" 2>&1 | head -3; }
psql() { q -d $db -v ON_ERROR_STOP=1 -o /dev/null -f - < "$1" > run.log 2>&1; echo "  \$ psql -f $1: $?"; grep -E "ERROR|decided|left out" run.log | cut -c1-250 | sed 's/^/    /' | head -3; }
fresh() { new "$1"; q -d $db -c "delete from book where title = 'odd'"; }
fresh "every release in turn: 1.1.0, 1.2.0, 2.0.0; a part is left out each time"; for v in 1.1.0 1.2.0 2.0.0; do L=1 run $db migrate --yes $v.sql; done; look
fresh "1.2.0 sent twice, with --always"; L=1 run $db migrate --yes 1.2.0.sql; look; L=1 run $db migrate --yes --always 1.2.0.sql; look; L=2 run $db migrate --yes 2.0.0.sql
echo "  the ways out:"; L=1 run $db migrate --yes 1.2.0.sql; L=1 run $db migrate --yes --always 1.2.0.sql; look; L=2 run $db migrate --yes 2.0.0.sql; L=1 run $db migrate --yes --decide-again 1.2.0.sql; look; L=1 run $db migrate --yes 2.0.0.sql
fresh "1.2.0 sent twice with psql, as a page for hosts has it"; psql 1.2.0.sql; look; psql 1.2.0.sql; look; psql 2.0.0.sql
fresh "1.2.0 twice, then a release that archived nothing, then 2.0.0"; L=1 run $db migrate --yes 1.2.0.sql; L=1 run $db migrate --yes --always 1.2.0.sql; L=1 run $db migrate --yes 1.3.0.sql; look; L=2 run $db migrate --yes 2.0.0.sql
fresh "1.2.0 twice: what status, a dry run and the check say"; L=1 run $db migrate --yes 1.2.0.sql; L=1 run $db migrate --yes --always 1.2.0.sql; L=6 run $db status 1.2.0.sql; L=6 run $db status 2.0.0.sql; L=3 run $db migrate --dry-run 2.0.0.sql
fresh "after a refusal: does the version before still start, and its next release go through?"; L=1 run $db migrate --yes 2.0.0.sql; L=2 run $db check 1.0.0.sql; L=6 run $db status 1.1.0.sql; L=1 run $db migrate --yes 1.1.0.sql; L=1 run $db check 1.1.0.sql
