#!/usr/bin/env bash
# scaled.sh — a scaled PostgreSQL in containers: a primary, two streaming replicas, and PgBouncer in front.
#
#   scaled.sh up [postgresql] [pgbouncer]   the versions; default 18 and v1.26.2-p0 (the oldest for arm64: 1.22.1-p0)
#   scaled.sh url <entry> [options]         the JDBC address: primary, replica1, replica2, or an entry of PgBouncer:
#                                           session, transaction, statement, reader (both replicas, by transaction)
#   scaled.sh password                      the password of the user bookshop; made for this setup, in no file
#   scaled.sh psql <primary|replica1|replica2> [args]
#   scaled.sh pools                         what PgBouncer says of its pools
#   scaled.sh spread <session|statement>    adds Pgpool-II in front of all servers, which sends reading statements to the
#                                           replicas, chosen for each session or each statement; the entry is "spread"
#   scaled.sh down
#
# NAME (default scaled) allows several setups beside each other; REPLICAS=0 leaves the replicas out.
# POOL is the size of each pool (default 20). RESET_ALWAYS=1 sets server_reset_query_always.
set -euo pipefail
N=migace-${NAME:-scaled}; DB=bookshop; U=bookshop
box() { podman run -d --name "$N-$1" --network "$N" --memory "$2" --memory-swap "$2" "${@:3}" >/dev/null; }
password() { podman exec "$N-primary" printenv POSTGRES_PASSWORD; }
port() { podman port "$N-$1" "$2" | head -1; }
answers() { for _ in $(seq 1 80); do podman exec "$N-$1" pg_isready -q -h 127.0.0.1 -U "$U" 2>/dev/null && return; sleep 0.5; done; podman logs --tail 15 "$N-$1" >&2; echo "$N-$1 does not answer" >&2; exit 1; }

case "${1:-}" in
up)
    PG="docker.io/library/postgres:${2:-18}"; BOUNCER="docker.io/edoburu/pgbouncer:${3:-v1.26.2-p0}"
    replicas="replica1 replica2"; [ "${REPLICAS:-2}" != 0 ] || replicas=""
    podman network exists "$N" || podman network create "$N" >/dev/null
    export POSTGRES_PASSWORD; POSTGRES_PASSWORD="$(od -An -N18 -tx1 /dev/urandom | tr -d ' \n')"
    export PGPASSWORD="$POSTGRES_PASSWORD"
    box primary 768m --shm-size 128m -e POSTGRES_PASSWORD -e "POSTGRES_USER=$U" -e "POSTGRES_DB=$DB" -p 127.0.0.1::5432 "$PG" \
        postgres -c wal_level=replica -c max_wal_senders=5 -c wal_keep_size=256MB -c max_connections=200
    answers primary
    podman exec "$N-primary" bash -c 'echo "host replication all all scram-sha-256" >> "$PGDATA/pg_hba.conf"'
    podman exec "$N-primary" psql -qU "$U" -d "$DB" -c 'select pg_reload_conf()' >/dev/null
    for r in $replicas; do
        box "$r" 384m --shm-size 128m --user postgres -e PGPASSWORD -p 127.0.0.1::5432 "$PG" bash -c \
            "d=/tmp/data; for i in \$(seq 1 40); do rm -rf \$d; pg_basebackup -h $N-primary -U $U -D \$d -R -X stream && break; sleep 1; done; chmod 700 \$d && exec postgres -D \$d -c hot_standby=on -c max_connections=200"
    done
    for r in $replicas; do answers "$r"; done
    # The settings go in by the environment: the file is made inside the container and nowhere else.
    export INI="[databases]
session = host=$N-primary dbname=$DB pool_mode=session
transaction = host=$N-primary dbname=$DB pool_mode=transaction
statement = host=$N-primary dbname=$DB pool_mode=statement
${replicas:+reader = host=$N-replica1,$N-replica2 dbname=$DB pool_mode=transaction}
[pgbouncer]
listen_addr = 0.0.0.0
listen_port = 6432
auth_type = scram-sha-256
auth_file = /tmp/users
admin_users = $U
default_pool_size = ${POOL:-20}
max_client_conn = 500
server_reset_query_always = ${RESET_ALWAYS:-0}
ignore_startup_parameters = extra_float_digits,options"
    box pgbouncer 64m -e PGPASSWORD -e INI -p 127.0.0.1::6432 --entrypoint sh "$BOUNCER" -c \
        "umask 077; printf '%s\n' \"\$INI\" > /tmp/b.ini; printf '\"$U\" \"%s\"\n' \"\$PGPASSWORD\" > /tmp/users; exec pgbouncer /tmp/b.ini"
    sleep 1
    podman exec "$N-primary" psql -U "$U" -d "$DB" -Atc "select version()" -c "select 'replica '||client_addr||' '||state from pg_stat_replication"
    podman logs "$N-pgbouncer" 2>&1 | grep -m1 -o 'process up: [^,]*'
    ;;
url)
    case "$2" in
        primary|replica1|replica2) echo "jdbc:postgresql://$(port "$2" 5432)/$DB${3:+?$3}" ;;
        session|transaction|statement|reader) echo "jdbc:postgresql://$(port pgbouncer 6432)/$2${3:+?$3}" ;;
        spread) echo "jdbc:postgresql://$(port pgpool 9999)/$DB${3:+?$3}" ;;
        *) echo "no entry $2" >&2; exit 2 ;;
    esac ;;
password) password ;;
spread)
    podman rm -f -v "$N-pgpool" >/dev/null 2>&1 || true
    export PGPASSWORD; PGPASSWORD="$(password)"
    [ "${2:-statement}" = statement ] && each=on || each=off
    backends=""; i=0
    for b in primary replica1 replica2; do
        backends+="backend_hostname$i = '$N-$b'"$'\n'"backend_port$i = 5432"$'\n'"backend_weight$i = $([ $b = primary ] && echo 0 || echo 1)"$'\n'"backend_flag$i = 'DISALLOW_TO_FAILOVER'"$'\n'; i=$((i + 1))
    done
    export CONF="$backends
listen_addresses = '*'
port = 9999
unix_socket_directories = '/tmp'
pcp_socket_dir = '/tmp'
pid_file_name = '/tmp/pgpool.pid'
logdir = '/tmp'
work_dir = '/tmp'
backend_clustering_mode = 'streaming_replication'
load_balance_mode = on
statement_level_load_balance = $each
log_per_node_statement = on
num_init_children = 20
max_pool = 1
enable_pool_hba = on
pool_passwd = '/tmp/pool_passwd'
sr_check_period = 5
sr_check_user = '$U'
sr_check_password = '$PGPASSWORD'
sr_check_database = '$DB'
health_check_period = 0"
    box pgpool 256m -e PGPASSWORD -e CONF -p 127.0.0.1::9999 --entrypoint bash "${PGPOOL_IMAGE:-docker.io/bitnamilegacy/pgpool:latest}" -c \
        "umask 077; echo \"\$CONF\" > /tmp/pgpool.conf; echo 'host all all all scram-sha-256' > /tmp/pool_hba.conf; echo \"$U:TEXT\$PGPASSWORD\" > /tmp/pool_passwd; touch /tmp/pcp.conf; exec pgpool -n -f /tmp/pgpool.conf -a /tmp/pool_hba.conf -F /tmp/pcp.conf"
    for _ in $(seq 1 40); do podman exec -e PGPASSWORD "$N-primary" psql -h "$N-pgpool" -p 9999 -U "$U" -d "$DB" -Atc 'select 1' >/dev/null 2>&1 && break; sleep 0.5; done
    podman exec -e PGPASSWORD "$N-primary" psql -h "$N-pgpool" -p 9999 -U "$U" -d "$DB" -Atc 'show pool_nodes' ;;
psql) box="$2"; shift 2; podman exec -i "$N-$box" psql -U "$U" -d "$DB" "$@" ;;
pools) podman exec -e "PGPASSWORD=$(password)" "$N-primary" psql -h "$N-pgbouncer" -p 6432 -U "$U" -d pgbouncer -c 'show pools' ;;
down) podman rm -f -v $(podman ps -aq --filter "name=^$N-") >/dev/null 2>&1 || true; podman network rm "$N" >/dev/null 2>&1 || true ;;
*) sed -n '2,16p' "$0"; exit 2 ;;
esac
