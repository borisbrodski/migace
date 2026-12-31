#!/usr/bin/env bash
# killed-run.sh — a run is killed with kill -9: what stays behind on the server, and how long do the others wait?
#
#   killed-run.sh <entry> <part|random> <tries>     entry: primary, session or transaction of scaled.sh
#
# "part" kills in the middle of the data part fill-cents of 1.4.0 -> 1.5.0, which a trigger on order_item makes slow;
# "random" kills at any moment of the run. One line of JSON for each try:
#   server_ms   how long after the kill the server went on with the statement of the run
#   lock_ms     how long after the kill the lock of the run was held; "stays": still held after HOLD_S (20) seconds
#   holder      the state of the session that holds it then
#   next        the same entry, started right after the kill with --wait-for-run: exit code, milliseconds, last line
#   direct      after that, a run on the primary: the same
# Needs scaled.sh up (NAME), RELEASES and RUNNER as tests/field/search does. Only a database called bookshop is touched.
set -uo pipefail
ENTRY="${1:?entry}"; AT="${2:?part or random}"; TRIES="${3:?tries}"; WAIT="${WAIT:-25}"; HOLD_S="${HOLD_S:-20}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; S="$HERE/scaled.sh"; W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
export MIGACE_PASSWORD; MIGACE_PASSWORD="$("$S" password)"
p() { "$S" psql primary -XqAt "$@" </dev/null; }
now() { date +%s%3N; }
last() { grep -v JAVA_TOOL "$1" | sed '/^ *$/d' | grep -vE '^ +(Where|at)' | tail -1 | cut -c1-260; }
run() { "$RUNNER" migrate --yes --url "$("$S" url "$1" "ApplicationName=$2")" --user bookshop "${@:3}" "$RELEASES/1.5.0/migace/migration-script-pg.sql"; }

# The start of every try: 1.4.0 with rows, once made and kept as a dump.
p -c 'drop schema public cascade; create schema public' 2>/dev/null
"$RUNNER" migrate --install --yes --url "$("$S" url primary)" --user bookshop "$RELEASES/1.4.0/migace/migration-script-pg.sql" > "$W/install.log" 2>&1 || { cat "$W/install.log" >&2; exit 1; }
p -v ON_ERROR_STOP=1 -c "insert into customer (id, name, created_at, loyalty_level) values (1000, 'c', now(), 0)" \
  -c "insert into book (id, title, author, price_cents, stock) values (1000, 'b', 'a', 100, 1)" \
  -c "insert into orders (id, customer_id, status, status_id, total_cents, created_at) select 1000, 1000, code, id, 0, now() from order_status order by id limit 1" \
  -c "alter table order_item disable trigger user; insert into order_item (id, order_id, book_id, quantity, price_cents) select g, 1000, 1000, 1, 1 from generate_series(1000, 13000) g" \
  -c 'drop trigger trg_order_item_total on order_item; create function slow() returns trigger language plpgsql as $$ begin perform pg_sleep(0.0002); return new; end $$; create trigger slow before update on order_item for each row execute function slow()' || exit 1
podman exec "migace-${NAME:-scaled}-primary" pg_dump -U bookshop -d bookshop -n public > "$W/start.sql" || exit 1

for try in $(seq 1 "$TRIES"); do
    p -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid() and backend_type = 'client backend'" >/dev/null
    p -c 'drop schema public cascade' 2>/dev/null; "$S" psql primary -Xq < "$W/start.sql" >/dev/null 2>&1; p -c analyze
    run "$ENTRY" killed > "$W/killed.log" 2>&1 & r=$!
    if [ "$AT" = part ]; then
        for _ in $(seq 1 150); do grep -q 'fill-cents: portion 1' "$W/killed.log" && break; sleep 0.1; done
    else sleep "0.$((RANDOM % 900 + 100))"; sleep $((RANDOM % 8)); fi
    # The start script of the runner may be the parent of the JVM: both go.
    pkill -9 -P $r 2>/dev/null; kill -9 $r 2>/dev/null && alive=true || alive=false; wait $r 2>/dev/null; t0=$(now)
    where="$(p -c "select part||' '||step||'/'||steps||' '||state from mig_part_run where run_id = (select max(id) from mig_run) order by id desc limit 1")"
    ( run "$ENTRY" next --wait-for-run "$WAIT" > "$W/next.log" 2>&1; echo "$? $(( $(now) - t0 ))" > "$W/next.end" ) & n=$!
    # In one session, so that a look costs little: until when does the statement run, until when is the lock held?
    "$S" psql primary -XqAt > "$W/watch" 2>&1 <<Q
create temp table seen (what text, ms int, info text);
do \$\$ declare t timestamptz := clock_timestamp(); s text; h text; begin
  for i in 1..$((HOLD_S * 50)) loop
    perform pg_stat_clear_snapshot();
    select string_agg(state, ',') into s from pg_stat_activity where application_name = 'killed' and state = 'active';
    select a.application_name||' '||a.state into h from pg_locks l join pg_stat_activity a using (pid) where l.locktype = 'advisory' and l.granted and l.database = (select oid from pg_database where datname = current_database()) limit 1;
    if s is not null then insert into seen values ('server', extract(epoch from clock_timestamp() - t) * 1000, s); end if;
    if h like 'killed %' then insert into seen values ('lock', extract(epoch from clock_timestamp() - t) * 1000, h); end if;
    commit; perform pg_sleep(0.02);
  end loop; end \$\$;
select coalesce((select max(ms) from seen where what = 'server'), 0), coalesce((select max(ms) from seen where what = 'lock'), 0), coalesce((select info from seen where what = 'lock' order by ms desc limit 1), '');
Q
    wait $n
    t1=$(now); run primary direct --wait-for-run "$WAIT" > "$W/direct.log" 2>&1; direct=$?; t2=$(now)
    IFS='|' read -r server lock holder < <(tail -1 "$W/watch"); read -r ncode nms < "$W/next.end"
    [ "${lock:-0}" -ge $((HOLD_S * 1000 - 500)) ] 2>/dev/null && lock='"stays"'
    jq -cn --arg entry "$ENTRY" --arg at "$AT" --argjson try "$try" --argjson alive "$alive" --arg where "$where" --argjson server "${server:-null}" --argjson lock "${lock:-null}" --arg holder "$holder" \
        --argjson ncode "$ncode" --argjson nms "$nms" --arg nlast "$(last "$W/next.log")" --argjson dcode "$direct" --argjson dms "$((t2 - t1))" --arg dlast "$(last "$W/direct.log")" \
        --arg end "$(p -c "select left(value, 12) from mig_meta where key = 'fingerprint'")" \
        '{entry:$entry,at:$at,try:$try,was_running:$alive,where:$where,server_ms:$server,lock_ms:$lock,holder:$holder,next:{code:$ncode,ms:$nms,last:$nlast},direct:{code:$dcode,ms:$dms,last:$dlast},end:$end}'
done
