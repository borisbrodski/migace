#!/usr/bin/env bash
# tests/field/poolers/replica.sh — start|stop a streaming replica of the local
# primary (port 5432) in /workspace/pgreplica on port 5433.
set -euo pipefail
PGBIN=/usr/lib/postgresql/17/bin
DATA=/workspace/pgreplica
RUN=/workspace/pgrun
LOG=/workspace/logs/rep-replica.log
PORT=5433

action="${1:?usage: replica.sh start|stop}"

start() {
  if [ -d "$DATA" ]; then
    echo "replica data dir already exists at $DATA; stop it first" >&2
    exit 1
  fi
  rm -rf "$DATA"
  mkdir -m 0700 "$DATA"
  echo "== pg_basebackup (streaming, from 127.0.0.1, port 5432) =="
  "$PGBIN/pg_basebackup" -R -h 127.0.0.1 -p 5432 -U postgres -D "$DATA" \
    --checkpoint=fast --no-sync 2>&1 | tail -5
  # make sure the replica listens on 5433 and on our socket folder
  cat >> "$DATA/postgresql.conf" <<EOF

# added by tests/field/poolers/replica.sh
port = $PORT
unix_socket_directories = '$RUN'
listen_addresses = '127.0.0.1'
EOF
  echo "== starting replica on port $PORT =="
  "$PGBIN/pg_ctl" -D "$DATA" -l "$LOG" -w start
  echo "== look: a row written on the primary must appear on the replica =="
  psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -Atc \
    "insert into mig_replica_probe(id, note) values (1, 'probe $(date +%s)') on conflict (id) do update set note = excluded.note" 2>/dev/null \
    || { psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -c "create table if not exists mig_replica_probe(id int primary key, note text)"; \
         psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -Atc \
           "insert into mig_replica_probe(id, note) values (1, 'probe $(date +%s)') on conflict (id) do update set note = excluded.note"; }
  psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -Atc \
    "select 'primary: ' || application_name || ' ' || state || ' sent_lsn=' || sent_lsn || ' replay=' || replay_lsn from pg_stat_replication"
  sleep 1
  psql -h 127.0.0.1 -p $PORT -U postgres -d postgres -Atc \
    "select 'replica sees: ' || note from mig_replica_probe where id = 1"
  psql -h 127.0.0.1 -p $PORT -U postgres -d postgres -Atc "select 'replica pg_is_in_recovery: ' || pg_is_in_recovery()"
}

stop() {
  if [ -d "$DATA" ]; then
    "$PGBIN/pg_ctl" -D "$DATA" -m fast -w stop || true
    rm -rf "$DATA"
  fi
  # the probe table served to prove the replica sees the primary's writes; it is
  # no longer needed, so it goes (on the primary, before it is stopped).
  psql -h 127.0.0.1 -p 5432 -U postgres -d postgres -q \
    -c "drop table if exists mig_replica_probe" 2>/dev/null \
    || psql -h /workspace/pgrun -U postgres -d postgres -q \
    -c "drop table if exists mig_replica_probe" 2>/dev/null \
    || true
  echo "replica stopped, $DATA removed, mig_replica_probe dropped"
}

case "$action" in
  start) start ;;
  stop)  stop ;;
  *) echo "usage: replica.sh start|stop" >&2; exit 2 ;;
esac
