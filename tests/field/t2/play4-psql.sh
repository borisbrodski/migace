#!/usr/bin/env bash
# play4-psql.sh — play 4 of T2: the same three plays with psql in place of migace-runner.
#
# The same releases as releases2.sh built, the same databases the runner plays used, and the same
# comparison: schema and rows against a fresh install. The trigger of the bookshop is off for the
# run, as in play 3, for the reason the finding names.
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
B=/workspace/releases/bookshop2
cd /workspace/migace || exit 1

say() { echo "[$(date +%H:%M:%S)] $*"; }

# psql needs the permission to install: the with-psql page names the two parameters.
export PGOPTIONS="-c migace.parameters=install -c migace.install=yes"

run_sql() {  # run_sql <db> <release>
  local db=$1 rel=$2
  $PSQL -d "${db}" -v ON_ERROR_STOP=1 -q -f "${B}/${rel}/migace/migration-script-pg.sql" 2>&1 | tail -5
}

prep() {  # prep <db> <release>: fresh database, that release installed with psql, grown rows
  local db=$1 rel=$2
  $PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
  $PSQL -d postgres -c "drop database if exists ${db}"
  $PSQL -c "create database ${db}"
  run_sql "${db}" "${rel}"
  say "${db}: ${rel} installed with psql"
}

# ── the install into an empty database, refused and allowed ────────────────────────────────────
echo "=== install into an empty database, WITHOUT the permission ==="
$PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'bookshop_p4_refuse' and pid <> pg_backend_pid()" > /dev/null 2>&1
$PSQL -d postgres -c "drop database if exists bookshop_p4_refuse"
$PSQL -c "create database bookshop_p4_refuse"
unset PGOPTIONS
$PSQL -d bookshop_p4_refuse -v ON_ERROR_STOP=1 -f "${B}/1.5.0/migace/migration-script-pg.sql" 2>&1 | tail -3
echo "exit code of the run above: ${PIPESTATUS[0]}"
$PSQL -d bookshop_p4_refuse -Atc "select count(*) from pg_tables where schemaname = 'public'" | sed 's/^/tables in the schema after the refusal: /'
export PGOPTIONS="-c migace.parameters=install -c migace.install=yes"

echo "=== and with the permission ==="
$PSQL -d postgres -c "drop database if exists bookshop_p4_refuse" > /dev/null 2>&1
$PSQL -c "create database bookshop_p4_refuse"
run_sql bookshop_p4_refuse 1.5.0
$PSQL -d bookshop_p4_refuse -Atc "select count(*) from mig_run" | sed 's/^/runs in the ledger: /'
echo "--- the second run, which has nothing to do ---"
run_sql bookshop_p4_refuse 1.5.0

say "play4 part 1 done"

# ── the upgrades: 1.3.0 → 1.4.0 → 1.5.0, and the jump 1.3.0 → 1.5.0 ────────────────────────────
# Each upgrade: create a database, install 1.3.0, seed it, run the upgrade, compare with a fresh
# 1.5.0 install. Three tries for the times. The trigger is off for the run, as in play 3.

prep_and_upgrade() {  # prep_and_upgrade <db> <target>
  local db=$1 target=$2
  $PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
  $PSQL -d postgres -c "drop database if exists ${db}"
  $PSQL -c "create database ${db}"
  run_sql "${db}" "1.3.0"
  say "${db}: 1.3.0 installed with psql"
  node tests/field/ground/seed.mjs "${db}" small 42 2>&1 | tail -1
  $PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total"
  say "${db}: seeded, trigger off"
  
  local t0 t1 out
  if [ "${target}" = "1.5.0" ]; then
    # the jump: run both 1.4.0 and 1.5.0 scripts in one go
    t0="$(date +%s.%N)"
    out="$($PSQL -d "${db}" -v ON_ERROR_STOP=1 -q -f "${B}/1.4.0/migace/migration-script-pg.sql" 2>&1)"
    out="$out$($PSQL -d "${db}" -v ON_ERROR_STOP=1 -q -f "${B}/1.5.0/migace/migration-script-pg.sql" 2>&1)"
    t1="$(date +%s.%N)"
  else
    t0="$(date +%s.%N)"
    out="$($PSQL -d "${db}" -v ON_ERROR_STOP=1 -q -f "${B}/${target}/migace/migration-script-pg.sql" 2>&1)"
    t1="$(date +%s.%N)"
  fi
  echo "${out}" | grep -E ', part |Done:|ERROR' | tail -3
  echo "TIME ${target} $(awk -v a="$t0" -v b="$t1" 'BEGIN{printf "%.3f", b-a}')s"
  
  # compare with the reference: a fresh 1.5.0 install, seeded, with the fill effect applied
  # by hand (the snippets are marked as known on install, so they do not run; the reference
  # must have the values the snippets would have written, or it proves nothing)
  local ref="bookshop_p4_ref_${db##*_}"
  $PSQL -d postgres -c "drop database if exists ${ref}" > /dev/null 2>&1
  $PSQL -c "create database ${ref}"
  run_sql "${ref}" "1.5.0"
  # The seed writes price_cents = 0 for every 997th item; the check refuses those.
  # Drop the check, seed, disable the trigger (the seed re-enables it), apply the fill effect,
  # add the check back.
  $PSQL -d "${ref}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1
  $PSQL -d "${ref}" -c "alter table order_item drop constraint ck_order_item_price" > /dev/null 2>&1
  node tests/field/ground/seed.mjs "${ref}" small 42 2>&1 | tail -1
  $PSQL -d "${ref}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null 2>&1
  $PSQL -d "${ref}" -c "update order_item set price_cents = (select b.price_cents from book b where b.id = order_item.book_id)" > /dev/null 2>&1
  $PSQL -d "${ref}" -c "alter table order_item add constraint ck_order_item_price check (price_cents > 0)" > /dev/null 2>&1
  
  echo "--- schema compare ---"
  bash tests/field/t2/schema-compare.sh "${db}" "${ref}" | tail -3
  echo "--- rows compare ---"
  bash tests/field/ground/compare-rows.sh "${db}" "${ref}" | tail -3
}

for n in 1 2 3; do
  say "=== try ${n}: 1.3.0 → 1.4.0 → 1.5.0 ==="
  prep_and_upgrade "bookshop_p4_step${n}" "1.5.0"
done

say "play4 done"