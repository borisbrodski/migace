#!/bin/bash
# tests/field/t2/dead-session-holds-up-later-runs.sh
# C2: A dead session holds up every later run. Hold the migration advisory lock from a
# long-lived psql session (simulating an idle session left behind by a killed runner),
# then start the runner and watch what it says over five minutes. Then terminate the
# holder and see the runner proceed.
set -u
export PATH=/home/agent/bin:$PATH
PG="psql -h /workspace/pgrun -U postgres"
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
db=bookshop_dead_session
LOCKKEY=5569060758718777496   # (1296648001 << 32) | public oid
# Made-up local test value; the local server uses trust auth, so the value is ignored.
PW=migtest123

LOG=/workspace/logs/dead-sess-runner.log
HLOG=/workspace/logs/dead-sess-lockholder.log

# 1. Fresh database at 1.4.0.
S14=/workspace/releases/bookshop2/1.4.0/migace/migration-script-pg.sql
$PG -c "drop database if exists $db" postgres >/dev/null 2>&1
$PG -c "create database $db" postgres >/dev/null 2>&1
MIGACE_PASSWORD="${PW:-***}" $R migrate --yes --install \
  --url "jdbc:postgresql://127.0.0.1:5432/$db" --user postgres "$S14" \
  > /workspace/logs/dead-sess-install.log 2>&1
echo "install exit=$?"

# 2. Hold the run lock from a long-lived psql session (background process).
#    Run this in a separate terminal with background=true:
#    psql -h /workspace/pgrun -U postgres -d bookshop_dead_session \
#      -c "begin; select pg_advisory_lock($LOCKKEY); select pg_sleep(360); commit;" \
#      > $HLOG 2>&1
echo "Lock holder started (see $HLOG). Verify with:"
$PG -d "$db" -Atc "select pid, locktype, mode from pg_locks where locktype='advisory'"

# 3. Start the runner (background). Watch $LOG.
echo "Runner output goes to $LOG. After ~5 minutes the runner will have said 'Still waiting ... for N minutes'."

# 4. After 5 minutes, terminate the holder:
#    $PG -d $db -Atc "select pg_terminate_backend(pid) from pg_locks where locktype='advisory' and pid <> pg_backend_pid()"
echo "Then pg_terminate_backend on the holder; the runner should proceed within seconds."

# 5. Verify: tail $LOG should show "Done: 3 steps ran" (or similar) after the terminate.