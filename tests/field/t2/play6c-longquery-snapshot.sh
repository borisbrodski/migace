#!/usr/bin/env bash
# play6c-longquery-snapshot.sh — the long-query play, played correctly.
#
# A long read-only query on `book` runs without `begin`, holding an older snapshot
# (backend_xmin). One second later the upgrade to 1.5.0 starts. The index build of the
# part `customer-add-ix-customer-notes` must take a row lock on `customer`, which waits
# for the older snapshot to finish; with the statement/lock timeout it is cancelled.
#
# Each try starts from a FRESH database cloned from the template `bookshop_lq_tpl`
# (1.4.0, grown seed, 1 000 000 order_item rows), so no try inherits the column or the
# index of the try before it and all three reach the index part.
#
# After each try the script asks pg_index for EVERY invalid index, and takes the pid of
# the long query from pg_stat_activity (the shell's own $! is the pid of the subshell,
# whose 0 locks say nothing about the backend that holds the snapshot).
export PATH=/home/agent/bin:$PATH PGUSER=postgres
export PGOPTIONS="-c timezone=UTC"
PSQL="psql -h /workspace/pgrun -U postgres -q"
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
B=/workspace/releases/bookshop2
TPL="bookshop_lq_tpl"

try() {
  local n=$1
  local db="bookshop_p12_lq_${n}"
  echo ""
  echo "=========================================="
  echo "TRY ${n}  (database ${db})"
  echo "=========================================="

  echo "[$(date +%H:%M:%S)] Clone the template into a fresh database"
  $PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname='${db}' and pid<>pg_backend_pid()" >/dev/null 2>&1
  $PSQL -d postgres -c "drop database if exists ${db}"
  $PSQL -c "create database ${db} template ${TPL}"
  echo "[$(date +%H:%M:%S)] clone exit=$?  order_item=$($PSQL -d ${db} -Atc 'select count(*) from order_item')  format=$($PSQL -d ${db} -Atc "select value from mig_meta where key='format'")"

  echo "[$(date +%H:%M:%S)] Set a short statement/lock timeout for this session, then start the long query (no begin)"
  # The long query holds an older snapshot; the upgrade's index build waits on it.
  ( psql -h /workspace/pgrun -U postgres -d "${db}" -c "set statement_timeout='60s'; set lock_timeout='60s'; select count(*), pg_sleep(25) from book" > /tmp/longquery-out-${n}.txt 2>&1 ) &
  local shell_pid=$!

  sleep 1

  echo "[$(date +%H:%M:%S)] pg_stat_activity — the pid of the long query is the one whose query names pg_sleep:"
  local long_pid
  long_pid=$($PSQL -d "${db}" -Atc "select pid from pg_stat_activity where datname='${db}' and query ilike '%pg_sleep%' and pid <> pg_backend_pid() limit 1")
  echo "long query pid (from pg_stat_activity): ${long_pid:-<none>}"
  $PSQL -d "${db}" -c "select pid, state, wait_event_type, left(query, 50) as query, backend_xmin from pg_stat_activity where datname='${db}' and pid <> pg_backend_pid()"

  if [ -n "${long_pid}" ]; then
    echo "[$(date +%H:%M:%S)] pg_locks for the long query (pid ${long_pid}):"
    $PSQL -d "${db}" -c "select locktype, mode, granted from pg_locks where pid = ${long_pid}"
  else
    echo "[$(date +%H:%M:%S)] no long-query backend found — skipping the lock check"
  fi

  echo "[$(date +%H:%M:%S)] Starting the upgrade to 1.5.0 (lock_timeout 10s so the index build is cancelled, not hung)"
  local t0=$(date +%s.%N)
  $R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}?lockTimeout=10" --user postgres \
     ${B}/1.5.0/migace/migration-script-pg.sql 2>&1
  local EXIT_CODE=$?
  local t1=$(date +%s.%N)
  local DUR=$(awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.3f", b-a}')
  echo "[$(date +%H:%M:%S)] Upgrade exit code: ${EXIT_CODE}, duration: ${DUR}s"

  echo "[$(date +%H:%M:%S)] Waiting for the long query to finish"
  wait ${shell_pid} 2>/dev/null

  echo "[$(date +%H:%M:%S)] Ledger — runs:"
  $PSQL -d "${db}" -c "select id, outcome, started_at, ended_at from mig_run order by id"
  echo "[$(date +%H:%M:%S)] Ledger — parts of the failed run:"
  $PSQL -d "${db}" -c "select pr.id, pr.run_id, pr.part, pr.state, pr.error_code, pr.error_message from mig_part_run pr order by pr.id"

  echo "[$(date +%H:%M:%S)] EVERY index that is invalid (pg_index.indisvalid = f):"
  $PSQL -d "${db}" -c "select c.relname as index, i.indisvalid from pg_class c join pg_index i on i.indexrelid = c.oid where c.relnamespace = 'public'::regnamespace and not i.indisvalid"

  echo "[$(date +%H:%M:%S)] The index the part builds, ix_customer_notes:"
  $PSQL -d "${db}" -c "select c.relname as index, i.indisvalid, pg_get_indexdef(c.oid) as def from pg_class c join pg_index i on i.indexrelid = c.oid where c.relname = 'ix_customer_notes'"

  echo "[$(date +%H:%M:%S)] TRY ${n} done"
}

for i in 1 2 3; do
  try $i
done

echo ""
echo "=========================================="
echo "ALL TRIES DONE"
echo "=========================================="