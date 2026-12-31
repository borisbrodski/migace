#!/usr/bin/env bash
# failover.sh — a failover in the middle of a run, behind HAProxy: the primary dies, a replica is promoted, and the
# same command runs again with the same address.
#
#   failover.sh <tries> [postgresql]      one line of JSON for each try; every try has a setup of its own
#
# After the data part fill-cents has committed its first portion the container of the primary is killed. HAProxy sends
# new connections to replica1, which is promoted DELAY (default 2) seconds later: until then it only reads.
#   first    the run that was met; early  the same command before the promotion; again  after it; third  once more
set -uo pipefail
TRIES="${1:?tries}"; PGV="${2:-18}"; DELAY="${DELAY:-2}"; export NAME="${NAME:-failover}" REPLICAS=2
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; S="$HERE/scaled.sh"; N="migace-$NAME"; W="$(mktemp -d)"
trap '"$S" down; rm -rf "$W"' EXIT
export MIGACE_PASSWORD; now() { date +%s%3N; }
last() { grep -v JAVA_TOOL "$1" | sed '/^ *$/d' | grep -vE '^ +(Where|at)' | tail -1 | cut -c1-330; }
run() { local t; t=$(now); timeout 60 "$RUNNER" migrate --yes --url "$URL" --user bookshop "$RELEASES/1.5.0/migace/migration-script-pg.sql" > "$W/$1" 2>&1; echo "$? $(( $(now) - t ))" > "$W/$1.end"; }
say() { local code ms; read -r code ms < "$W/$1.end"; jq -cn --argjson code "$code" --argjson ms "$ms" --arg last "$(last "$W/$1")" '{code:$code,ms:$ms,last:$last}'; }
for try in $(seq 1 "$TRIES"); do
    "$S" down; "$S" up "$PGV" > "$W/up" 2>&1 || { cat "$W/up" >&2; exit 1; }
    MIGACE_PASSWORD="$("$S" password)"
    "$RUNNER" migrate --install --yes --url "$("$S" url primary)" --user bookshop "$RELEASES/1.4.0/migace/migration-script-pg.sql" > "$W/install" 2>&1 || { cat "$W/install" >&2; exit 1; }
    "$S" psql primary -Xq -v ON_ERROR_STOP=1 < "$HERE/slow-part.sql" || exit 1
    # A replica that does not stream yet has nothing to take over.
    for _ in $(seq 1 100); do
        [ "$("$S" psql primary -XqAt -c "select count(*) from pg_stat_replication where state = 'streaming' and replay_lsn = pg_current_wal_lsn()" </dev/null)" = 2 ] && break; sleep 0.3
    done
    export CFG="defaults
  mode tcp
  timeout connect 2s
  timeout client 5m
  timeout server 5m
frontend f
  bind *:5000
  default_backend b
backend b
  option redispatch
  default-server inter 300ms fall 2 rise 2 on-marked-down shutdown-sessions
  server primary $N-primary:5432 check
  server replica1 $N-replica1:5432 check backup"
    podman run -d --name "$N-haproxy" --network "$N" --memory 128m --memory-swap 128m -e CFG -p 127.0.0.1::5000 --entrypoint sh docker.io/library/haproxy:lts-alpine -c 'echo "$CFG" > /tmp/h.cfg; exec haproxy -f /tmp/h.cfg' >/dev/null
    URL="jdbc:postgresql://$(podman port "$N-haproxy" 5000 | head -1)/bookshop"; sleep 1.5
    run first & r=$!
    for _ in $(seq 1 300); do grep -q 'fill-cents: portion 1' "$W/first" 2>/dev/null && break; sleep 0.1; done
    podman kill -s KILL "$N-primary" >/dev/null; t0=$(now); wait $r; noticed=$(( $(now) - t0 ))
    sleep 1; run early
    sleep "$DELAY"; podman exec "$N-replica1" psql -XqAt -U bookshop -d bookshop -c 'select pg_promote()' </dev/null >/dev/null
    held="$(podman exec "$N-replica1" psql -XqAt -U bookshop -d bookshop -c "select part||' '||state||' '||coalesce(rows_changed::text, '-') from mig_part_run order by id desc limit 1" </dev/null)"
    run again; run third
    jq -cn --argjson try "$try" --argjson noticed "$noticed" --arg held "$held" --argjson first "$(say first)" --argjson early "$(say early)" --argjson again "$(say again)" --argjson third "$(say third)" \
        --arg end "$(podman exec "$N-replica1" psql -XqAt -U bookshop -d bookshop -c "select (select string_agg(outcome, ',' order by id) from mig_run)||' '||(select left(value, 9) from mig_meta where key = 'fingerprint')||' wrong prices: '||(select count(*) from order_item where price_cents <> 100)" </dev/null)" \
        '{try:$try,first_ended_ms_after_the_kill:$noticed,first:$first,early:$early,replica_had:$held,again:$again,third:$third,end:$end}'
done
