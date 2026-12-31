#!/bin/bash
# tests/field/poolers/rep-play-2e.sh — T6 setup 3, play 2e: the Spring Boot sample (1.3.0)
# on the replica (5433). Database rep_e2 installed on the primary with its own script
# (/workspace/scratch/claude-sample-old), then the sample starts twice:
#   once with --bookshop.database=check, once with migrate (the default).
set -uo pipefail
J=/workspace/migace/samples/spring-boot-bookshop/build/libs/spring-boot-bookshop-1.3.0.jar
O=/workspace/scratch/claude-sample-old/migration-script-pg.sql
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
DB=rep_e2
P="psql -h 127.0.0.1 -p 5432 -U postgres -q"

echo "=== build: empty database $DB, installed on the primary with the sample's own script ==="
$P -d postgres -c "drop database if exists $DB" -c "create database $DB"
$R migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/$DB" --user postgres "$O" 2>&1 | tail -3
echo "exit: $?"

start_sample() {
  local mode=$1 port=$2
  echo ""
  echo "=== sample start with --bookshop.database=$mode against the replica (port $port) ==="
  echo "\$ java -jar spring-boot-bookshop-1.3.0.jar --server.port=$port --spring.datasource.url=jdbc:postgresql://127.0.0.1:5433/$DB --spring.datasource.username=postgres --bookshop.database=$mode"
  timeout 60 java -jar "$J" --server.port=$port \
    --spring.datasource.url="jdbc:postgresql://127.0.0.1:5433/$DB" \
    --spring.datasource.username=postgres \
    --bookshop.database=$mode > /workspace/logs/rep-2e-sample-$mode.log 2>&1
  echo "exit: $?"
  echo "--- the MigAce lines and the outcome: ---"
  grep -E "MigAce|migace|Started BookshopApplication|APPLICATION FAILED|ERROR|Caused by" /workspace/logs/rep-2e-sample-$mode.log | cut -c1-340 | head -16
}

start_sample check 18111
start_sample migrate 18112

echo ""
echo "=== after: ledger on the primary ==="
$P -d $DB -Atc "select key||'='||left(value,50) from mig_meta order by key" | head -10
