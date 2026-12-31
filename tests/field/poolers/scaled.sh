#!/usr/bin/env bash
# scaled.sh — a scaled PostgreSQL in containers: a primary, two streaming replicas, and PgBouncer in front.
#
#   scaled.sh up [postgresql] [pgbouncer]   the versions; default 18 and v1.26.2-p0. BOUNCER_ARCH=amd64 takes an image of
#                                           the other processor (emulated); OLD=1 uses md5 for passwords, as versions
#                                           before 1.14 need it
#   scaled.sh url <entry> [options]         the JDBC address: primary, replica1, replica2, or an entry of PgBouncer:
#                                           session, transaction, statement, reader (both replicas, by transaction);
#                                           of PgCat: cat-session, cat-transaction, cat-split; of Odyssey: ody-session,
#                                           ody-transaction
#   scaled.sh at <entry>                    the same entry as host, port and database inside the network of the setup
#   scaled.sh password                      the password of the user bookshop; made for this setup, in no file
#   scaled.sh psql <primary|replica1|replica2> [args]
#   scaled.sh pools                         what PgBouncer says of its pools
#   scaled.sh spread <session|statement>    adds Pgpool-II in front of all servers, which sends reading statements to the
#                                           replicas, chosen for each session or each statement; the entry is "spread"
#   scaled.sh pgcat | odyssey               adds that pooler; cat-split sends what only reads to the replicas (REPLICAS)
#   scaled.sh haproxy                       adds a forwarder that only passes connections on to the primary: the entry proxy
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
    export PGPASSWORD="$POSTGRES_PASSWORD"; auth=scram-sha-256; [ -z "${OLD:-}" ] || auth=md5
    box primary 768m --shm-size 128m -e "POSTGRES_HOST_AUTH_METHOD=$auth" -e "POSTGRES_INITDB_ARGS=--auth-host=$auth" -e POSTGRES_PASSWORD -e "POSTGRES_USER=$U" -e "POSTGRES_DB=$DB" -p 127.0.0.1::5432 "$PG" \
        postgres -c wal_level=replica -c max_wal_senders=5 -c wal_keep_size=256MB -c max_connections=200
    answers primary
    podman exec "$N-primary" bash -c 'echo "host replication all all '"$auth"'" >> "$PGDATA/pg_hba.conf"'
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
auth_type = $auth
auth_file = /tmp/users
admin_users = $U
default_pool_size = ${POOL:-20}
max_client_conn = 500
server_reset_query_always = ${RESET_ALWAYS:-0}
ignore_startup_parameters = extra_float_digits,options"
    box pgbouncer "${BOUNCER_ARCH:+1}64m" ${BOUNCER_ARCH:+--arch "$BOUNCER_ARCH"} -e PGPASSWORD -e INI -p 127.0.0.1::6432 --entrypoint sh "$BOUNCER" -c \
        "umask 077; printf '%s\n' \"\$INI\" > /tmp/b.ini; printf '\"$U\" \"%s\"\n' \"\$PGPASSWORD\" > /tmp/users; exec pgbouncer /tmp/b.ini"
    sleep 1
    podman exec "$N-primary" psql -U "$U" -d "$DB" -Atc "select version()" -c "select 'replica '||client_addr||' '||state from pg_stat_replication"
    podman logs "$N-pgbouncer" 2>&1 | grep -m1 -o 'process up: [^,]*'
    ;;
url)
    case "$2" in
        primary|replica1|replica2) echo "jdbc:postgresql://$(port "$2" 5432)/$DB${3:+?$3}" ;;
        session|transaction|statement|reader) echo "jdbc:postgresql://$(port pgbouncer 6432)/$2${3:+?$3}" ;;
        proxy) echo "jdbc:postgresql://$(port haproxy 5000)/$DB${3:+?$3}" ;;
        cat-*) echo "jdbc:postgresql://$(port pgcat 6432)/$2${3:+?$3}" ;;
        ody-*) echo "jdbc:postgresql://$(port odyssey 6432)/$2${3:+?$3}" ;;
        spread) echo "jdbc:postgresql://$(port pgpool 9999)/$DB${3:+?$3}" ;;
        *) echo "no entry $2" >&2; exit 2 ;;
    esac ;;
at)
    case "$2" in
        primary|replica1|replica2) echo "$N-$2 5432 $DB" ;;
        spread) echo "$N-pgpool 9999 $DB" ;;
        proxy) echo "$N-haproxy 5000 $DB" ;;
        cat-*) echo "$N-pgcat 6432 $2" ;;
        ody-*) echo "$N-odyssey 6432 $2" ;;
        *) echo "$N-pgbouncer 6432 $2" ;;
    esac ;;
password) password ;;
pgcat)
    podman rm -f -v "$N-pgcat" >/dev/null 2>&1 || true
    export PGPASSWORD; PGPASSWORD="$(password)"; first="[\"$N-primary\", 5432, \"primary\"]"; all="$first"
    for r in replica1 replica2; do podman container exists "$N-$r" && all+=", [\"$N-$r\", 5432, \"replica\"]"; done
    pool() { # entry, mode, servers, what else
        printf '[pools.%s]\npool_mode = "%s"\n%s\n[pools.%s.users.0]\nusername = "%s"\npassword = "%s"\npool_size = %s\n[pools.%s.shards.0]\nservers = [%s]\ndatabase = "%s"\n' "$1" "$2" "$4" "$1" "$U" "$PGPASSWORD" "${POOL:-20}" "$1" "$3" "$DB"
    }
    one='default_role = "primary"'
    CONF="$(printf '[general]\nhost = "0.0.0.0"\nport = 6432\nadmin_username = "%s"\nadmin_password = "%s"\nworker_threads = 2\nhealthcheck_delay = 0\nban_time = 1\n' "admin" "$PGPASSWORD"
        pool cat-session session "$first" "$one"; pool cat-transaction transaction "$first" "$one"
        pool cat-split transaction "$all" $'default_role = "any"\nquery_parser_enabled = true\nquery_parser_read_write_splitting = true\nprimary_reads_enabled = false')"
    export CONF
    box pgcat 128m -e CONF -p 127.0.0.1::6432 --entrypoint sh "${PGCAT_IMAGE:-ghcr.io/postgresml/pgcat:latest}" -c "umask 077; printf '%s\n' \"\$CONF\" > /tmp/c.toml; exec pgcat /tmp/c.toml"
    "$0" ask cat-session cat-transaction ;;
odyssey)
    podman rm -f -v "$N-odyssey" >/dev/null 2>&1 || true
    export PGPASSWORD; PGPASSWORD="$(password)"
    route() { # entry, mode
        printf 'database "%s" {\n user "%s" {\n  authentication "scram-sha-256"\n  password "%s"\n  storage "primary"\n  storage_db "%s"\n  storage_user "%s"\n  storage_password "%s"\n  pool "%s"\n  pool_size %s\n  pool_timeout 0\n  pool_ttl 60\n  pool_discard %s\n  pool_cancel yes\n  pool_rollback yes\n  client_fwd_error yes\n }\n}\n' \
            "$1" "$U" "$PGPASSWORD" "$DB" "$U" "$PGPASSWORD" "$2" "${POOL:-20}" "$3"
    }
    CONF="$(printf 'daemonize no\nlog_to_stdout yes\nlog_format "%%p %%t %%l [%%i %%s] (%%c) %%m\\n"\nlog_session yes\nworkers 1\nlocks_dir "/tmp"\nunix_socket_dir "/tmp"\nunix_socket_mode "0600"\nlisten {\n host "*"\n port 6432\n}\nstorage "primary" {\n type "remote"\n host "%s"\n port 5432\n}\n' "$N-primary"
        route ody-session session yes; route ody-transaction transaction no)"
    export CONF
    box odyssey 256m --arch amd64 -e CONF -p 127.0.0.1::6432 --entrypoint sh "${ODYSSEY_IMAGE:-ghcr.io/yandex/odyssey:latest}" -c "umask 077; printf '%s\n' \"\$CONF\" > /tmp/o.conf; exec /app/odyssey /tmp/o.conf"
    "$0" ask ody-session ody-transaction ;;
haproxy)
    podman rm -f -v "$N-haproxy" >/dev/null 2>&1 || true
    box haproxy 64m -p 127.0.0.1::5000 --entrypoint sh docker.io/library/haproxy:lts-alpine -c "printf 'defaults\n mode tcp\n timeout connect 5s\n timeout client 1h\n timeout server 1h\nlisten p\n bind *:5000\n server s $N-primary:5432\n' > /tmp/h.cfg; exec haproxy -f /tmp/h.cfg"
    "$0" ask proxy ;;
ask) # waits until each entry answers, and says so
    for e in "${@:2}"; do
        read -r h p d < <("$0" at "$e"); a=""
        for _ in $(seq 1 40); do a="$(podman exec -e "PGPASSWORD=$(password)" "$N-primary" psql -h "$h" -p "$p" -U "$U" -d "$d" -XAtc "select 'answers'" 2>&1)" && break; sleep 0.5; done
        echo "$e: $a"; [ "$a" = answers ] || { podman logs --tail 8 "$h" >&2; exit 1; }
    done ;;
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
*) sed -n '2,24p' "$0"; exit 2 ;;
esac
