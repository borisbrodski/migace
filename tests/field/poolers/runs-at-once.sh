#!/usr/bin/env bash
# runs-at-once.sh — can several runs of the migration script change one database at the same time?
#
#   runs-at-once.sh <runs> <entry> <quiet|load> <tries> <runner> <script> <baseline.sql>
#
# For every try: the bookshop at 1.0.0, then <runs> runs of the same script through the entry of scaled.sh (primary,
# session, transaction, ...), each starting 0 to 250 ms after the first. NAME names the setup, which must be up.
# What the runs say is not believed. Three witnesses of the server itself are asked:
#   changes  an event trigger writes down every change of the schema that was committed, with its time and the name of
#            the client (run-1, run-2, ...; PgBouncer hands that name to the server). "overlap" is true when the time
#            from the first to the last change of one run meets that of another. CONTROL=1 proves that it can be true.
#   ledger   the runs of mig_run, and whether the times of two of them meet
#   locks    pg_locks, read every 20 ms: the most sessions that held the lock of a run at one moment, and how many
#            different clients were seen as its holder
# Afterwards the promise of the page is played: the same run again on the primary itself, and the schema is compared.
# "load" is pgbench with 8 clients through the same entry, on a table of its own.
# One line of JSON for each try goes to the standard output.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; X="$HERE/scaled.sh"
RUNS="$1"; ENTRY="$2"; LOAD="$3"; TRIES="$4"; RUNNER="$5"; SCRIPT="$6"; BASELINE="$7"; NAME="${NAME:-scaled}"; export NAME
BOX="migace-$NAME-primary"; LIMIT="${LIMIT:-6}"; RETRY="${RETRY:-3}"; read -r H P D < <("$X" at "$ENTRY"); SECONDS_MAX="${SECONDS_MAX:-900}"
W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
export MIGACE_PASSWORD JAVA_TOOL_OPTIONS="-Xmx128m"; MIGACE_PASSWORD="$("$X" password)"
U="$("$X" url "$ENTRY")"; DIRECT="$("$X" url primary)"
q() { podman exec -i "$BOX" psql -qAtX -U bookshop -d bookshop "$@"; }
schema() { podman exec "$BOX" pg_dump -U bookshop -d bookshop -n public --schema-only | grep -v '^.\(un\)\?restrict' | md5sum | cut -c1-12; }

reset() {
    { echo "select pg_terminate_backend(pid) from pg_stat_activity where backend_type = 'client backend' and pid <> pg_backend_pid();
        drop event trigger if exists watch_ddl; drop schema if exists watch cascade; drop schema public cascade; create schema public;"
      cat "$BASELINE"
      echo "reset all; create schema watch;
        create table watch.ddl (at timestamptz, pid int, app text, tag text, object text);
        create table watch.load (id int primary key, n int); insert into watch.load select g, 0 from generate_series(1, 100) g;
        create function watch.ddl() returns event_trigger language plpgsql as \$\$ begin
          insert into watch.ddl select clock_timestamp(), pg_backend_pid(), current_setting('application_name'), command_tag, object_identity
          from pg_event_trigger_ddl_commands() where schema_name = 'public'; end \$\$;
        create event trigger watch_ddl on ddl_command_end execute function watch.ddl();"
    } | q >/dev/null 2>"$W/reset"
}
healthy() { # the sessions of the pool were ended by reset; some poolers hand out a dead one before they notice
    for _ in $(seq 1 60); do
        podman exec -i -e "PGPASSWORD=$MIGACE_PASSWORD" "$BOX" bash -c "cat > /tmp/h.sql; pgbench -n -C -c 4 -j 1 -t 3 -f /tmp/h.sql -h $H -p $P -U bookshop $D" > "$W/healthy" 2>&1 <<< 'select pg_sleep(0.02);' && ! grep -q aborted "$W/healthy" && return
        sleep 0.5
    done; echo "the pool did not recover" >&2; exit 1
}
one() { # name, milliseconds to wait
    sleep "$(printf '0.%03d' "$2")"
    timeout "$LIMIT" "$RUNNER" migrate --yes --url "$U?ApplicationName=run-$1" --user bookshop "$SCRIPT" > "$W/$1" 2>&1; echo $? > "$W/$1.code"
}
control() { # what an overlap looks like: two clients that change the schema at the same time
    podman exec -i -e "PGAPPNAME=run-$1" "$BOX" psql -qAtX -U bookshop -d bookshop > "$W/$1" 2>&1 <<< "create table control_$1 (x int); select pg_sleep(0.4); create index on control_$1 (x); drop table control_$1;"; echo 0 > "$W/$1.code"
}
said() { # what a run said, as one word
    local code; code="$(cat "$W/$1.code")"
    if [ "$code" = 124 ]; then echo waits
    elif [ "$code" = 0 ]; then grep -q '^Done: ' "$W/$1" && echo done || echo nothing
    elif grep -qE 'reached another session|in this same session' "$W/$1"; then echo refused
    elif grep -qE 'pg_temp\.migace_|parameter "migace\.' "$W/$1"; then echo raw
    else echo other; fi
}

reset; "$RUNNER" migrate --yes --url "$DIRECT" --user bookshop "$SCRIPT" > "$W/reference" 2>&1 || { cat "$W/reference" >&2; exit 1; }
WANT="$(schema)"; begun=$SECONDS
for try in $(seq 1 "$TRIES"); do
    [ $((SECONDS - begun)) -lt "$SECONDS_MAX" ] || break
    reset; healthy
    if [ "$LOAD" = load ]; then
        podman exec -i -e "PGPASSWORD=$MIGACE_PASSWORD" "$BOX" bash -c "cat > /tmp/l.sql; exec timeout $((LIMIT + 3)) pgbench -n -c 8 -j 2 -R 400 -T $((LIMIT + 2)) -f /tmp/l.sql -h $H -p $P -U bookshop $D" \
            > "$W/load" 2>&1 <<< $'\\set id random(1, 100)\nbegin;\nupdate watch.load set n = n + 1 where id = :id;\nselect n from watch.load where id = :id;\ncommit;' &
        sleep 0.6
    fi
    podman exec -i -e PGAPPNAME=watcher "$BOX" timeout $((LIMIT + 2)) psql -qAtX -U bookshop -d bookshop > "$W/locks" 2>/dev/null <<< "select count(distinct pid) || ' ' || coalesce(string_agg(distinct application_name, ','), '-') from pg_locks join pg_stat_activity using (pid) where locktype = 'advisory' and granted \\watch 0.02" &
    watcher=$!; pids=()
    for n in $(seq 1 "$RUNS"); do
        if [ -n "${CONTROL:-}" ]; then control "$n" & else one "$n" $([ "$n" = 1 ] && echo 0 || echo $((RANDOM % 251))) & fi; pids+=($!)
    done
    wait "${pids[@]}"
    podman exec "$BOX" pkill -f 'psql -qAtX' 2>/dev/null; wait "$watcher" 2>/dev/null
    # Before anything is cleaned: who still holds the lock of a run, and what the ledger says.
    left="$(q -c "select coalesce(string_agg(distinct a.state, ','), 'none') from pg_locks l join pg_stat_activity a using (pid) where l.locktype = 'advisory' and l.granted")"
    ledger="$(q -c "select coalesce(string_agg(outcome, ',' order by id), 'none') from mig_run" 2>/dev/null || echo 'no ledger')"
    changes="$(q -c "with c as (select app, min(at) f, max(at) t, count(*) n from watch.ddl where object !~ '^public\.mig_' group by app)
        select json_build_object('of', coalesce((select json_object_agg(app, n) from c), '{}'), 'overlap', exists (select 1 from c x join c y on x.app < y.app and x.f <= y.t and y.f <= x.t))")"
    meet="$(q -c "with r as (select r.id, r.started_at f, coalesce(r.ended_at, max(p.ended_at), max(p.started_at), r.started_at) t from mig_run r left join mig_part_run p on p.run_id = r.id group by r.id)
        select exists (select 1 from r x join r y on x.id < y.id and x.f < y.t and y.f < x.t)" 2>/dev/null)"; [ "$meet" = t ] && meet=true || meet=false
    holders="$(awk '$1 > m { m = $1 } END { print m + 0 }' "$W/locks")"; clients="$(awk '$2 != "-" { n = split($2, a, ","); for (i = 1; i <= n; i++) s[a[i]] } END { print length(s) }' "$W/locks")"
    if [ "$LOAD" = load ]; then podman exec "$BOX" pkill pgbench 2>/dev/null; wait; fi
    timeout "$RETRY" "$RUNNER" migrate --yes --url "$DIRECT" --user bookshop "$SCRIPT" > "$W/again" 2>&1; again=$?
    # A lock that stayed in the pooler: its session is ended, as the page says, and the run starts again. Behind some poolers
    # a dead run still waits for that lock in another session of the pool and gets it then; so this is counted.
    ended=0
    while [ $again = 124 ] && [ $ended -lt 6 ]; do
        q -c "select pg_terminate_backend(pid) from pg_locks where locktype = 'advisory' and granted" >/dev/null; ended=$((ended + 1))
        timeout "$RETRY" "$RUNNER" migrate --yes --url "$DIRECT" --user bookshop "$SCRIPT" > "$W/again" 2>&1; again=$?
    done
    [ $ended = 0 ] || again="waited, sessions ended $ended times, then $again"
    same=$([ "$(schema)" = "$WANT" ] && echo true || echo false)
    said="$(for n in $(seq 1 "$RUNS"); do said "$n"; done | jq -Rsc 'split("\n")[:-1]')"
    errors="$(for n in $(seq 1 "$RUNS"); do grep -m1 ERROR "$W/$n" | cut -c1-160; done | jq -Rsc 'split("\n")[:-1]')"
    jq -cn --arg name "$NAME" --arg entry "$ENTRY" --arg load "$LOAD" --argjson runs "$RUNS" --argjson try "$try" --argjson said "$said" --argjson changes "${changes:-null}" \
        --argjson ledger_overlap "$meet" --argjson lock_sessions "$holders" --argjson lock_clients "$clients" --arg left "$left" --arg ledger "$ledger" --arg again "$again" --argjson same "$same" --argjson errors "$errors" \
        '{name:$name,entry:$entry,load:$load,runs:$runs,try:$try,said:$said,changes:$changes,ledger_overlap:$ledger_overlap,lock_sessions:$lock_sessions,lock_clients:$lock_clients,lock_left:$left,ledger:$ledger,again:$again,same_schema:$same,errors:$errors}'
done
