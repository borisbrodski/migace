#!/usr/bin/env bash
# every-command.sh — every command of the runner, and psql, through one entry of scaled.sh, judged by the primary.
#
#   every-command.sh <entry> <quiet|load> [tries]
#
# Needs scaled.sh up (NAME), RELEASES and RUNNER. The upgrade is FROM 1.1.0 TO 2.0.0 of the tree, where nothing else is said. Each step starts from a database that was made on the primary itself,
# so that a refused step does not spoil the next one. "load" is pgbench with 8 clients through the same entry;
# in session mode with fewer than the pool has places (POOL, as for scaled.sh), since each client keeps its session.
# One line for each step: its word, exit code, milliseconds, and the message. The words:
#   works      exit 0, and the schema of the primary is what the same step leaves without a pooler
#   refuses    it failed, with a message that names a pooler, a proxy, a replica or the session
#   unclear    it failed with other words
#   WRONG      exit 0, but the primary is not as it should be
#   waits      it did not end within LIMIT (30) seconds
# After a step that did not work, the same step is run on the primary itself: "then" says how that went. A lock that is
# left in the pooler is waited for 5 seconds; then its session is ended, as the page says, and "then" says so.
set -uo pipefail
ENTRY="${1:?entry}"; LOAD="${2:-quiet}"; TRIES="${3:-1}"; LIMIT="${LIMIT:-30}"; A="${FROM:-1.1.0}"; B="${TO:-2.0.0}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; S="$HERE/scaled.sh"; W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
CLIENTS=8; case "$ENTRY" in *session) [ "${POOL:-20}" -gt 8 ] || CLIENTS=$((POOL - 1)) ;; esac
WORK=$'\\set id random(1, 100)\nbegin;\nupdate load.t set n = n + 1 where id = :id;\nselect n from load.t where id = :id;\ncommit;'
[ "$ENTRY" != statement ] || WORK="$(grep -vE '^(begin|commit);' <<< "$WORK")" # that mode takes no transactions of several statements
export MIGACE_PASSWORD JAVA_TOOL_OPTIONS="-Xmx128m"; MIGACE_PASSWORD="$("$S" password)"
BOX="migace-${NAME:-scaled}-primary"; read -r H P D < <("$S" at "$ENTRY"); DIRECT="$("$S" url primary)"; THROUGH="$("$S" url "$ENTRY")"
p() { podman exec -i "$BOX" psql -XqAt -U bookshop -d bookshop "$@"; }
script() { find "$RELEASES/$1" -name migration-script-pg.sql | head -1; }
state() { p -c "select coalesce((select left(value, 12) from mig_meta where key = 'fingerprint'), 'none')" </dev/null 2>/dev/null || echo 'no ledger'; podman exec "$BOX" pg_dump -U bookshop -d bookshop -n public --schema-only | grep -v '^.\(un\)\?restrict' | md5sum | cut -c1-12; }
healthy() { # the sessions of the pool were ended above; some poolers hand out a dead one before they notice
    for _ in $(seq 1 60); do
        podman exec -i -e "PGPASSWORD=$MIGACE_PASSWORD" "$BOX" bash -c "cat > /tmp/h.sql; pgbench -n -c 4 -j 1 -t 3 -C -f /tmp/h.sql -h $H -p $P -U bookshop $D" > "$W/healthy" 2>&1 <<< 'select pg_sleep(0.02);' && ! grep -q aborted "$W/healthy" && return
        sleep 0.5
    done; echo "the pool did not recover" >&2; tail -3 "$W/healthy" >&2; exit 1
}
from() { # the database of a release, made once and kept
    p -c "select pg_terminate_backend(pid) from pg_stat_activity where backend_type = 'client backend' and pid <> pg_backend_pid()" </dev/null >/dev/null
    p -c 'drop schema public cascade; create schema public; create schema if not exists load; create table if not exists load.t (id int primary key, n int); insert into load.t select g, 0 from generate_series(1, 100) g on conflict do nothing' </dev/null >/dev/null 2>&1
    [ "$1" != empty ] || return 0
    if [ ! -f "$W/$1.sql" ]; then
        "$RUNNER" migrate --install --yes --url "$DIRECT" --user bookshop "$(script "${1%+*}")" > "$W/install" 2>&1 || { cat "$W/install" >&2; exit 1; }
        [ "$1" = "${1%+*}" ] || "$RUNNER" start --yes --url "$DIRECT" --user bookshop "$(script "${1#*+}")" > "$W/install" 2>&1 || { cat "$W/install" >&2; exit 1; }
        podman exec "$BOX" pg_dump -U bookshop -d bookshop -n public | sed 's/^CREATE SCHEMA public/CREATE SCHEMA IF NOT EXISTS public/' > "$W/$1.sql"
    else p < "$W/$1.sql" >/dev/null 2>&1; fi
}
play() { # address (through or direct), command, release, options
    local url="$THROUGH"; [ "$1" = through ] || url="$DIRECT"
    if [ "$2" = psql ]; then
        local where=(-h "$H" -p "$P" -d "$D"); [ "$1" = through ] || where=(-h 127.0.0.1 -d bookshop)
        timeout "$LIMIT" podman exec -i -e "PGPASSWORD=$MIGACE_PASSWORD" "$BOX" psql -X -q -o /dev/null "${where[@]}" -U bookshop "${@:4}" -f - < "$(script "$3")"
    else timeout "$LIMIT" "$RUNNER" "$2" --url "$url" --user bookshop "${@:4}" "$(script "$3")"; fi
}
step() { # name, the database it starts from, command, release, options
    local name="$1" base="$2" code word then="" t; shift 2
    if [ ! -f "$W/$name.want" ]; then from "$base"; play direct "$@" > "$W/direct" 2>&1 || { echo "$name fails without a pooler:" >&2; tail -5 "$W/direct" >&2; exit 1; }; state > "$W/$name.want"; fi
    from "$base"; healthy
    if [ "$LOAD" = load ]; then
        podman exec -i -e "PGPASSWORD=$MIGACE_PASSWORD" "$BOX" bash -c "cat > /tmp/l.sql; exec timeout $((LIMIT + 5)) pgbench -n -c $CLIENTS -j 1 -R 400 -T $((LIMIT + 5)) -f /tmp/l.sql -h $H -p $P -U bookshop $D" \
            > "$W/load" 2>&1 <<< "$WORK" &
        sleep 0.7; [ "$(p -c 'select sum(n) > 0 from load.t' </dev/null)" = t ] || { echo "no load arrived" >&2; tail -3 "$W/load" >&2; exit 1; }
    fi
    t=$(date +%s%3N); play through "$@" > "$W/out" 2>&1; code=$?; t=$(($(date +%s%3N) - t))
    state > "$W/got"
    if [ $code = 124 ]; then word=waits
    elif [ $code = 0 ] && cmp -s "$W/got" "$W/$name.want"; then word=works
    elif [ $code = 0 ]; then word=WRONG
    elif grep -qiE 'pooler|proxy|replica' "$W/out"; then word=refuses; else word=unclear; fi
    if [ "$LOAD" = load ]; then podman exec "$BOX" pkill pgbench 2>/dev/null; wait; p -c 'update load.t set n = 0' </dev/null >/dev/null; fi
    if [ $word != works ]; then
        LIMIT=5 play direct "$@" > "$W/again" 2>&1; code2=$?
        [ $code2 != 124 ] || { p -c "select pg_terminate_backend(pid) from pg_locks where locktype = 'advisory' and granted" </dev/null >/dev/null; then="lock ended, "; play direct "$@" > "$W/again" 2>&1; code2=$?; }
        state > "$W/got"; then="; then ${then}$([ $code2 = 0 ] && cmp -s "$W/got" "$W/$name.want" && echo right || echo "WRONG, exit $code2")"
    fi
    printf '%-16s %-6s %-13s %-8s exit %-3s %5d ms%s  %s\n' "$ENTRY" "$LOAD" "$name" "$word" "$code" "$t" "$then" \
        "$([ $word = works ] || { grep -v JAVA_TOOL "$W/out" | sed '/^ *$/d' | grep -E 'ERROR|FATAL' || grep -v JAVA_TOOL "$W/out" | sed '/^ *$/d' | tail -1; } | head -1 | cut -c1-240)"
    [ -z "${LOGS:-}" ] || cp "$W/out" "$LOGS/$ENTRY-$LOAD-$name.log"
}
for _ in $(seq 1 "$TRIES"); do
    step install empty migrate $A --install --yes
    step status $A status $B
    step check $A check $A
    step dry-run $A migrate $B --dry-run
    step start $A start $B --yes
    step finish $A+$B finish $B --yes
    step upgrade $A migrate $B --yes
    step nothing $B migrate $B --yes
    step always $B migrate $B --yes --always
    step psql $A psql $B
done
