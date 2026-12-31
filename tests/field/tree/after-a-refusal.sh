#!/usr/bin/env bash
# after-a-refusal.sh — a run that is refused before its first part changes nothing: the version that ran before starts
# as before, and the rolling upgrade that is allowed is still allowed.
#
#   RELEASES=<tree>/releases RUNNER=<migace-runner> after-a-refusal.sh <installed> <refused: all|start|finish> <release> <next>      POSTGRESQL=18
#
# Three things are asked after the refusal: does an application of the installed release start (MigAceCheck in a program of
# its own), does "start" of the next release go through, and are the ledger's state and the schema what they were.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; PG="$HERE/../ground/pg.sh"; NAME="refusal-$$"; W="$(mktemp -d)"; bad=0
trap '"$PG" down "$NAME" >/dev/null; rm -rf "$W"' EXIT
"$PG" up "$NAME" "${POSTGRESQL:-18}" >/dev/null; export MIGACE_PASSWORD; MIGACE_PASSWORD="$("$PG" password "$NAME")"
script() { ls "$RELEASES/$1/migace/migration-script-pg.sql" "$RELEASES/$1/migration-script-pg.sql" 2>/dev/null | head -1; }
run() { local word="$1" release="$2" flags=(--yes); [ "$word" = install ] && flags=(--yes --install); case "$word" in all|install) word=migrate ;; esac
    "$RUNNER" "$word" "${flags[@]}" --url "$URL" --user postgres "$(script "$release")" 2>&1; }
starts() { rm -rf "$W/app"; mkdir -p "$W/app/META-INF/migace"; cp "$(dirname "$(script "$1")")"/migration-script-pg.* "$W/app/META-INF/migace/"
    "${JAVA_HOME:+$JAVA_HOME/bin/}java" -Xmx128m -cp "$(dirname "$RUNNER")/../lib/*:$W/app" "$HERE/Starts.java" "$URL" postgres 2>/dev/null; }
state() { "$PG" psql "$NAME" -d "$DB" -XAtc "select key, value from mig_meta where key in ('release','fingerprint','phase','run') order by 1" </dev/null; }
number=0
while [ $# -ge 4 ]; do
    installed="$1" how="$2" refused="$3" next="$4"; shift 4; number=$((number + 1)); DB="r$number"
    "$PG" psql "$NAME" -Xqc "create database $DB" </dev/null; URL="$("$PG" url "$NAME" "$DB")"
    run install "$installed" >/dev/null || { echo "install of $installed failed"; exit 2; }
    was="$(state)"; before="$(starts "$installed")"; [ "$before" = starts ] || { echo "the control: $installed $before"; exit 2; }
    if out="$(run "$how" "$refused")"; then echo "NOT REFUSED $installed, $how $refused"; bad=$((bad + 1)); continue; fi
    is="$(state)"; after="$(starts "$installed")"; on="$(run start "$next")"; code=$?
    word='ok    '; if [ "$after" != starts ] || [ $code != 0 ] || [ "$was" != "$is" ]; then word=BROKEN; bad=$((bad + 1)); fi
    echo "$word $installed, $how $refused is refused: $(grep -m1 -E '^(FAILED|ERROR)' <<< "$out" | cut -c1-120)"
    [ "$was" = "$is" ] || echo "         the state: $(diff <(echo "$was") <(echo "$is") | grep '^[<>]' | tr '\n' ' ')"
    echo "         $installed: ${after:0:260}"
    echo "         start $next: $code$([ $code = 0 ] || echo ", $(grep -m1 -E '^(FAILED|ERROR)' <<< "$on" | cut -c1-200)")"
done
echo "PostgreSQL ${POSTGRESQL:-18}: $bad of $number broken"; [ "$bad" = 0 ]
