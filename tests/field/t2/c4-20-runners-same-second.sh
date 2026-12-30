#!/usr/bin/env bash
# tests/field/t2/c4-20-runners-same-second.sh
# C4: 20 runners in the same second on one database. Check the ledger and pg_locks
# while they run.
set -euo pipefail
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres

R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S14=/workspace/releases/bookshop2/1.4.0/migace/migration-script-pg.sql
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
db=bookshop_c4_20runners

echo "=== 1. build a fresh database at 1.4.0, seeded ==="
psql -h /workspace/pgrun -U postgres -c "drop database if exists $db" postgres >/dev/null 2>&1
psql -h /workspace/pgrun -U postgres -c "create database $db" postgres >/dev/null 2>&1
MIGACE_PASSWORD="***" $R migrate --yes --install \
  --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres "$S14" 2>&1 | tail -1
cd /workspace/migace && node tests/field/ground/seed.mjs "$db" small 42 >/dev/null 2>&1 || true

echo "=== 2. start 20 runners in the same second ==="
for i in $(seq 1 20); do
  MIGACE_PASSWORD="***" $R migrate --yes \
    --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres "$S15" \
    > /workspace/logs/c4-runner-$i.log 2>&1 &
done
wait

echo "=== 3. check the ledger ==="
psql -h /workspace/pgrun -U postgres -d "$db" -Atc "
  select id, started_at, ended_at, outcome from mig_run order by id
"
echo "=== 4. check the outcomes ==="
psql -h /workspace/pgrun -U postgres -d "$db" -Atc "
  select outcome, count(*) from mig_run group by outcome order by outcome
"

echo "=== 5. check how many runners waited vs didn't ==="
echo "waited: $(grep -l 'Waiting for the end of a run' /workspace/logs/c4-runner-*.log | wc -l)"
echo "didn't wait: $(grep -L 'Waiting for the end of a run' /workspace/logs/c4-runner-*.log | wc -l)"

echo "=== 6. check the mig_log for runs 2-8 ==="
psql -h /workspace/pgrun -U postgres -d "$db" -Atc "
  select run_id, at, event, message from mig_log where run_id >= 2 order by id limit 30
"
