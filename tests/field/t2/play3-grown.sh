#!/usr/bin/env bash
# play3-grown.sh — play 3 of T2 on the grown variant: 1 000 000 order items.
#
# The releases are the ones releases2.sh built. The trigger trg_order_item_total of the bookshop is
# DISABLED for the run: it sums quantity * price_cents as integers and overflows on the largest
# prices of the seed, so the fill part of 1.4.0 cannot pass with it on — see
# MIG-Ace-vault/test-findings/t2-bookshop-trigger-overflow.md. That is written into the line of the
# played table.
#
# Every step is logged, so a failure says which one it was. Three tries for every time, on its own
# database each time. Run: nohup bash tests/field/t2/play3-grown.sh > /workspace/logs/play3.log 2>&1 &
# Not `set -e`: a step that fails is logged and the script carries on to the next try.
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
B=/workspace/releases/bookshop2
cd /workspace/migace || exit 1

say() { echo "[$(date +%H:%M:%S)] $*"; }

prep() {   # prep <db>: fresh, 1.3.0 installed, grown rows in it, the trigger off
  local db=$1
  # Every connection of the database is closed first: a leftover psql of an earlier try holds the
  # database and "drop database" then fails with "is being accessed by other users".
  $PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
  $PSQL -d postgres -c "drop database if exists ${db}" || { say "DROP FAILED ${db}"; return 1; }
  $PSQL -c "create database ${db}" || { say "CREATE FAILED ${db}"; return 1; }
  $R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
     ${B}/1.3.0/migace/migration-script-pg.sql > /dev/null 2>&1 || { say "INSTALL FAILED ${db}"; return 1; }
  say "${db}: installed 1.3.0"
  node tests/field/ground/seed.mjs "${db}" grown 42 2>&1 | tail -1
  $PSQL -d "${db}" -Atc "select count(*) from order_item" | sed "s/^/${db}: order_item rows: /"
  $PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" \
    || { say "TRIGGER FAILED ${db}"; return 1; }
  say "${db}: ready"
}

timed() {  # timed <db> <release>: seconds of the whole run, and the parts it ran
  # Timed with date and not with `time`: the output of `time` goes to the stderr of the SHELL and is
  # not caught by the command substitution, so `grep real` found nothing and every time read 0 s.
  local db=$1 rel=$2 out t0 t1
  t0="$(date +%s.%N)"
  out="$( $R migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
         ${B}/${rel}/migace/migration-script-pg.sql 2>&1 )"
  t1="$(date +%s.%N)"
  printf '%s\n' "$out" | grep -E ', part |Done:|ERROR' | tail -4
  echo "TIME ${rel} $(awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.3f", b-a}')s"
}

for n in 1 2 3; do
  db="bookshop_p3_g${n}"
  say "=== try ${n}: ${db} ==="
  prep "${db}" || continue
  timed "${db}" 1.4.0
  timed "${db}" 1.5.0
done

say "=== the one jump, three tries ==="
for n in 1 2 3; do
  db="bookshop_p3_j${n}"
  say "--- jump try ${n}: ${db} ---"
  prep "${db}" || continue
  timed "${db}" 1.5.0
done

say "play3-grown done"