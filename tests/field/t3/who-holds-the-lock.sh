#!/usr/bin/env bash
# One report holds "book"; four sessions of the application work with other tables; one waits behind the run.
# Whom does the run name? Needs RUNNER, a JDK 21 as JAVA_HOME and build-releases.sh; PostgreSQL in a container.
set -u; cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1; PG=ground/pg.sh; T3="${T3:-$HOME/.cache/migace-field/t3}"; TMP="$(mktemp -d)"
for v in 1.3.0 1.4.0; do mkdir -p "$TMP/$v"; for e in sql json; do cp "$T3/$v.$e" "$TMP/$v/migration-script-pg.$e"; done; done
$PG up holder 17 >/dev/null; trap 'rm -rf "$TMP"; $PG down holder >/dev/null 2>&1' EXIT
port=$(podman port migace-pg-holder 5432 | head -1 | sed 's/.*://'); export MIGACE_PASSWORD=$($PG password holder)
q() { podman exec -i -e PGAPPNAME="${APP:-psql}" migace-pg-holder psql -XqAt -U postgres -d "$DB" "$@"; }
for try in 1 2 3; do DB=h$try; podman exec migace-pg-holder createdb -U postgres $DB
  U="jdbc:postgresql://127.0.0.1:$port/$DB"
  $RUNNER migrate --install --yes --url $U --user postgres $TMP/1.3.0/migration-script-pg.sql > $TMP/install.log 2>&1 || { tail -5 $TMP/install.log; exit 1; }
  APP=the-report q -c begin -c 'select count(*) from book' -c 'select pg_sleep(16)' -c commit </dev/null >/dev/null & sleep 0.5
  for t in customer orders review order_item; do APP=shop-$t q -c begin -c "select count(*) from $t" -c 'select pg_sleep(16)' -c commit </dev/null >/dev/null & done; sleep 0.5
  $RUNNER start --yes --url $U --user postgres $TMP/1.4.0/migration-script-pg.sql > $TMP/h$try.log 2>&1 & r=$!; sleep 2.5
  APP=shop-behind q -c 'select count(*) from book' </dev/null >/dev/null &
  sleep 1.2; echo "try $try: PostgreSQL says the run waits for: $(q -c "select string_agg(b.application_name, ', ') from pg_stat_activity a, unnest(pg_blocking_pids(a.pid)) p join pg_stat_activity b on b.pid = p where a.query like '%migace_step%' and a.wait_event_type = 'Lock'" </dev/null)"
  wait $r; echo "  exit $?"; grep 'waiting for a lock' $TMP/h$try.log | sed 's/; /;\n     /g' | cut -c1-190; wait $(jobs -p) 2>/dev/null
done
