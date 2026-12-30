#!/usr/bin/env bash
# Three-try experiment: long query on book blocks the index build.
# Each try: reset to 1.4.0, start long query, run upgrade, check ledger.
export PATH=/home/agent/bin:$PATH PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
B=/workspace/releases/bookshop2
db="bookshop_p12_longquery"

reset_db() {
  echo "[$(date +%H:%M:%S)] Resetting database..."
  # Delete all runs and parts
  $PSQL -d "$db" -c "delete from mig_part_run" 2>/dev/null || true
  $PSQL -d "$db" -c "delete from mig_run" 2>/dev/null || true
  $PSQL -d "$db" -c "delete from mig_log" 2>/dev/null || true
  # Drop the column and index that 1.5.0 adds
  $PSQL -d "$db" -c "alter table orders drop column if exists currency" 2>/dev/null || true
  $PSQL -d "$db" -c "drop index if exists ix_orders_currency" 2>/dev/null || true
  # Re-run the 1.4.0 install to get a clean state
  # Actually, we can't re-install. Instead, let's just delete the 1.5.0 parts and re-run.
  # The 1.4.0 parts are already in the ledger. We need to delete only the 1.5.0 run.
  echo "[$(date +%H:%M:%S)] Reset done"
}

try() {
  local n=$1
  echo ""
  echo "=========================================="
  echo "TRY $n"
  echo "=========================================="
  
  reset_db
  
  echo "[$(date +%H:%M:%S)] Starting long query on book (20s, autocommit, no begin)..."
  ( psql -h /workspace/pgrun -U postgres -d "$db" -c "select count(*), pg_sleep(20) from book" > /tmp/longquery-out-${n}.txt 2>&1 ) &
  LONG_PID=$!
  echo "[$(date +%H:%M:%S)] Long query PID: $LONG_PID"
  
  sleep 1
  
  echo "[$(date +%H:%M:%S)] pg_stat_activity:"
  $PSQL -d "$db" -c "select pid, state, left(query, 60) as query, backend_xmin from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()"
  
  echo "[$(date +%H:%M:%S)] pg_locks for long query:"
  $PSQL -d "$db" -c "select count(*) as lock_count from pg_locks where pid = ${LONG_PID}"
  
  echo "[$(date +%H:%M:%S)] Starting upgrade to 1.5.0..."
  local t0=$(date +%s.%N)
  $R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
     ${B}/1.5.0/migace/migration-script-pg.sql 2>&1
  local EXIT_CODE=$?
  local t1=$(date +%s.%N)
  local DUR=$(awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.3f", b-a}')
  echo "[$(date +%H:%M:%S)] Upgrade exit code: $EXIT_CODE, duration: ${DUR}s"
  
  echo "[$(date +%H:%M:%S)] Waiting for long query..."
  wait $LONG_PID 2>/dev/null
  
  echo "[$(date +%H:%M:%S)] Ledger state:"
  $PSQL -d "$db" -c "select id, outcome, started_at, ended_at from mig_run order by id"
  $PSQL -d "$db" -c "select id, run_id, part, state, error_code, error_message from mig_part_run order by id"
  
  echo "[$(date +%H:%M:%S)] Index state:"
  $PSQL -d "$db" -c "select indexname, indexdef from pg_indexes where indexname = 'ix_orders_currency'"
}

for i in 1 2 3; do
  try $i
done

echo ""
echo "=========================================="
echo "ALL TRIES DONE"
echo "=========================================="
