#!/usr/bin/env bash
# pg.sh — a PostgreSQL of any version in a container, thrown away after a run.
#
#   pg.sh up <name> [version]     starts postgres:<version> (default 18) and waits until it answers
#   pg.sh url <name> [database]   the address for the JDBC driver
#   pg.sh password <name>         its password, made for this container alone; it is written to no file
#   pg.sh psql <name> [args...]   psql inside the container, as the user postgres
#   pg.sh exec <name> <cmd...>    any other command inside the container, such as pg_dump
#   pg.sh down <name>             removes the container with its data
#   pg.sh clean                   removes every container that this script started
#   pg.sh list                    the containers that this script started
#
# ENGINE=docker or ENGINE=podman picks the program; without it, the first one whose engine answers.
# PG_IMAGE replaces the image, PG_MEMORY the limit of memory (default 1g).
# PG_ARGS are settings of the server, such as "-c max_connections=300".
set -euo pipefail

LABEL=org.openbrod.migace.field=pg
die() { echo "pg.sh: $*" >&2; exit 1; }

engine() {
    if [ -n "${ENGINE:-}" ]; then echo "$ENGINE"; return; fi
    local each
    for each in docker podman; do
        # "info" asks the engine itself: the program alone says nothing about a server that is down.
        if "$each" info >/dev/null 2>&1; then echo "$each"; return; fi
    done
    die "neither docker nor podman answers"
}

command="${1:-}"; [ -n "$command" ] || die "a command is missing; the head of this file lists them"
shift
E="$(engine)"
named() { [ -n "${1:-}" ] || die "$command needs a name"; echo "migace-pg-$1"; }

case "$command" in
up)
    box="$(named "${1:-}")"; version="${2:-18}"
    password="$(od -An -N18 -tx1 /dev/urandom | tr -d ' \n')"
    # The data lives in a volume without a name, which "down" removes together with the container.
    # shellcheck disable=SC2086
    POSTGRES_PASSWORD="$password" "$E" run -d --name "$box" --label "$LABEL" --memory "${PG_MEMORY:-1g}" --memory-swap "${PG_MEMORY:-1g}" --shm-size 256m \
        -e POSTGRES_PASSWORD -p 127.0.0.1::5432 "${PG_IMAGE:-docker.io/library/postgres:$version}" postgres ${PG_ARGS:-} >/dev/null
    for _ in $(seq 1 60); do
        # Over TCP: while the image sets the database up, a first server answers on the socket only.
        if "$E" exec "$box" pg_isready -q -h 127.0.0.1 -U postgres 2>/dev/null; then
            echo "$1: $("$E" exec "$box" psql -U postgres -Atc 'show server_version') on $("$E" port "$box" 5432 | head -1) ($E)"
            exit 0
        fi
        sleep 0.5
    done
    "$E" logs --tail 20 "$box" >&2 || true
    die "$box did not answer in 30 seconds; it is kept for a look, 'pg.sh down $1' removes it"
    ;;
url)      box="$(named "${1:-}")"; echo "jdbc:postgresql://$("$E" port "$box" 5432 | head -1)/${2:-postgres}" ;;
password) box="$(named "${1:-}")"; "$E" exec "$box" printenv POSTGRES_PASSWORD ;;
psql)     box="$(named "${1:-}")"; shift; "$E" exec -i "$box" psql -U postgres "$@" ;;
exec)     box="$(named "${1:-}")"; shift; "$E" exec -i "$box" "$@" ;;
down)     box="$(named "${1:-}")"; "$E" rm -f -v "$box" >/dev/null ;;
clean)    ids="$("$E" ps -aq --filter "label=$LABEL")"; [ -z "$ids" ] || "$E" rm -f -v $ids >/dev/null ;;
list)     "$E" ps -a --filter "label=$LABEL" --format '{{.Names}} {{.Image}} {{.Status}}' ;;
*)        die "no command '$command'" ;;
esac
