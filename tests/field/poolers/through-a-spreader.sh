#!/usr/bin/env bash
# through-a-spreader.sh — every command of the runner, and psql, through Pgpool-II, which sends reading statements to replicas.
#
#   through-a-spreader.sh <session|statement> [tries]
#
# Needs scaled.sh up with replicas (NAME), RELEASES and RUNNER. For each step: exit code, the last line, what the
# primary holds afterwards, and how many statements Pgpool sent to the primary and to the replicas.
set -uo pipefail
MODE="${1:?session or statement}"; TRIES="${2:-1}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; S="$HERE/scaled.sh"; N="migace-${NAME:-scaled}"; W="$(mktemp -d)"; trap 'rm -rf "$W"' EXIT
"$S" spread "$MODE" >/dev/null; export MIGACE_PASSWORD; MIGACE_PASSWORD="$("$S" password)"; U="$("$S" url spread)"
p() { "$S" psql primary -XqAt "$@" </dev/null; }
step() { # name, command...
    local name="$1" from code; shift; from="$(podman logs "$N-pgpool" 2>&1 | wc -l)"
    "$@" > "$W/out" 2>&1; code=$?
    podman logs "$N-pgpool" 2>&1 | tail -n "+$((from + 1))" | grep -o 'DB node id: [0-9]' | sort | uniq -c | awk '{n[$5 == 0 ? "primary" : "replicas"] += $1} END {printf "%d/%d", n["primary"], n["replicas"]}' > "$W/nodes"
    printf '%-26s exit %-3s sent %-9s primary: %-46s %s\n' "$name" "$code" "$(cat "$W/nodes")" \
        "$(p -c "select coalesce((select string_agg(outcome, ',' order by id) from mig_run), 'no run')||' '||(select left(value, 9) from mig_meta where key = 'fingerprint')" 2>/dev/null || echo 'no ledger')" \
        "$(grep -v JAVA_TOOL "$W/out" | sed '/^ *$/d' | grep -E 'ERROR|FATAL' | head -1 | cut -c1-330 | grep . || grep -v JAVA_TOOL "$W/out" | sed '/^ *$/d' | tail -1 | cut -c1-200)"
    [ -z "${LOGS:-}" ] || cp "$W/out" "$LOGS/$MODE-$name.log"
}
r() { timeout 60 "$RUNNER" "$1" --url "$U" --user bookshop "${@:3}" "$RELEASES/$2/migace/migration-script-pg.sql"; }
script() { timeout 60 podman exec -i -e "PGPASSWORD=$MIGACE_PASSWORD" "$N-primary" psql -X -q -o /dev/null -h "$N-pgpool" -p 9999 -U bookshop -d bookshop -f - < "$RELEASES/$1/migace/migration-script-pg.sql"; }
for try in $(seq 1 "$TRIES"); do
    echo "== $MODE, try $try"; p -c 'drop schema public cascade; create schema public' 2>/dev/null; sleep 0.5
    step install r migrate 1.3.0 --install --yes
    p -c "select 1 from mig_meta limit 1" >/dev/null 2>&1 || { echo "   installed on the primary itself, to go on"; "$RUNNER" migrate --install --yes --url "$("$S" url primary)" --user bookshop "$RELEASES/1.3.0/migace/migration-script-pg.sql" >/dev/null 2>&1; }
    step status r status 1.4.0; step check r check 1.3.0; step dry-run r migrate 1.4.0 --dry-run
    step start r start 1.4.0 --yes; step finish r finish 1.4.0 --yes
    step upgrade r migrate 1.5.0 --yes; step again r migrate 1.5.0 --yes; step again-always r migrate 1.5.0 --yes --always; step check-after r check 1.5.0
    p -c 'drop schema public cascade; create schema public' 2>/dev/null; "$RUNNER" migrate --install --yes --url "$("$S" url primary)" --user bookshop "$RELEASES/1.3.0/migace/migration-script-pg.sql" >/dev/null 2>&1; sleep 0.5
    step psql-upgrade script 1.5.0
done
