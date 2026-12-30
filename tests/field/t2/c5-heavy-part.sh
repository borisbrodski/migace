#!/usr/bin/env bash
# tests/field/t2/c5-heavy-part.sh
# C5: Play a part that takes ten minutes (grown variant, heavy part of own making).
# Question: what does the runner say in between, and does status from another session
# say what is going on?
#
# Result (logs /workspace/logs/c5-runner3.log, c5-install.log, postgres.log lines 1768, 1781):
#  - The part is a PL/pgSQL loop of 1.2 billion iterations (about 2 million per second
#    on this host): "the heavy loop took 00:10:10.837357".
#  - The runner says NOTHING between the start line and the finish line. The whole log
#    is one line at the start, then after 10 minutes the loop's own NOTICE and "Done".
#  - status from another session during the run says: "A run of the migration script is
#    going on in the schema public. A dry run waits for nothing: start it again when
#    that run has ended." It does not name the part or the progress.
#  - The ledger (mig_part_run) records the part as "started" with started_at, state
#    "started", ended_at NULL — the only place the running part is visible.
#
# Setup: bookshop_c5_heavy at 1.5.0 (runner install, exit 0, "Done: 19 steps ran."),
# then the heavy snippet (fresh project c5-heavy3, release 1.5.1) compiled and run.
set -euo pipefail
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres

R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
S=/workspace/scratch/c5-heavy3/build/migace/migration-script-pg.sql
db=bookshop_c5_heavy

echo "=== 1. fresh database at 1.5.0, grown seed (order_item fails its check, exit 0) ==="
psql -h /workspace/pgrun -U postgres -c "drop database if exists $db" postgres >/dev/null 2>&1
psql -h /workspace/pgrun -U postgres -c "create database $db" postgres >/dev/null 2>&1
MIGACE_PASSWORD="***" $R migrate --yes --install \
  --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres "$S15" 2>&1 | tail -1

echo "=== 2. run the heavy part in the background, log to /workspace/logs/c5-runner3.log ==="
echo "    (the runner was started detached; check the log while it runs)"
echo "=== 3. while it runs, from another session: ==="
echo "    $R status --url jdbc:postgresql://127.0.0.1:5432/$db --user postgres $S"
echo "    -> 'A run of the migration script is going on in the schema public.'"
echo "    -> psql: select id, state, started_at from mig_part_run where run_id=2;"
echo "    -> state 'started', started_at set, ended_at NULL."
echo "=== 4. after 10:10 the loop finishes and the runner prints: ==="
echo "    'the heavy loop took 00:10:10.837357' / 'Done: 1 step ran.'"
