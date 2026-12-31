#!/bin/bash
# tests/field/poolers/rep-play-2f.sh — T6 setup 3, play 2f: a replica that is behind.
# pg_wal_replay_pause() on 5433, upgrade rep_g on the PRIMARY to 1.5.0, then check
# of the 1.5.0 script on the replica (replica still behind), then pg_wal_replay_resume(),
# check again. Is the message right for somebody who does not know the replica is behind?
set -uo pipefail
export PGUSER=postgres   # seed.mjs runs psql without -U; without this the role is the OS user
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"
S150=$REL/1.5.0/migace/migration-script-pg.sql
S140=$REL/1.4.0/migace/migration-script-pg.sql
DB=rep_g
PP="psql -h 127.0.0.1 -p 5432 -U postgres -q"   # primary
RP="psql -h 127.0.0.1 -p 5433 -U postgres -q"   # replica

echo "=== build: $DB at 1.4.0 on the primary ==="
$PP -d postgres -c "drop database if exists $DB" -c "create database $DB"
$RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres $REL/1.3.0/migace/migration-script-pg.sql >/dev/null 2>&1
node /workspace/migace/tests/field/ground/seed.mjs "$DB" small 42 >/dev/null
$PP -d "$DB" -c "alter table order_item disable trigger trg_order_item_total" >/dev/null
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres $S140 >/dev/null 2>&1
$PP -d "$DB" -Atc "select 'release: ' || value from mig_meta where key='release'"

echo ""
echo "=== pause WAL replay on the replica ==="
$RP -d postgres -Atc "select pg_wal_replay_pause()"
$RP -d postgres -Atc "select 'primary: ' || application_name || ' ' || state || ' replay_lag=' || coalesce(replay_lag::text,'?') from pg_stat_replication" 2>/dev/null || true

echo ""
echo "=== upgrade $DB to 1.5.0 on the PRIMARY while the replica is paused ==="
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres $S150 2>&1 | tail -2
echo "exit: $?"
$PP -d "$DB" -Atc "select 'primary release: ' || value from mig_meta where key='release'"

echo ""
echo "=== check of the 1.5.0 script on the REPLICA (still behind) ==="
$RP -d "$DB" -Atc "select 'replica release: ' || value from mig_meta where key='release'" 2>&1 || true
echo "\$ migace-runner check --url jdbc:postgresql://127.0.0.1:5433/$DB --user postgres \$S150"
$RUNNER check --url "jdbc:postgresql://127.0.0.1:5433/$DB" --user postgres $S150 2>&1; echo "exit: $?"

echo ""
echo "=== resume WAL replay on the replica ==="
$RP -d postgres -Atc "select pg_wal_replay_resume()"
sleep 2
$RP -d "$DB" -Atc "select 'replica release now: ' || value from mig_meta where key='release'" 2>&1 || true

echo ""
echo "=== check of the 1.5.0 script on the REPLICA (caught up) ==="
$RUNNER check --url "jdbc:postgresql://127.0.0.1:5433/$DB" --user postgres $S150 2>&1; echo "exit: $?"
