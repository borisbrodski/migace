#!/bin/bash
# tests/field/poolers/rep-build.sh — builds the databases the replica plays need:
#   rep_a: at 1.4.0 (from 1.3.0 install, seeded, trigger disabled) — for plays 2a
#   rep_b: at 1.5.0 — for plays 2b, 2e
#   rep_e: at 1.4.0 — for play 2f (replica behind)
#   rep_d: at 1.4.0 — for play 2d (two addresses in one URL)
# All built on the primary (5432). Seeded with the small variant.
set -euo pipefail
export PATH=/home/agent/bin:$PATH PGUSER=postgres
PSQL="psql -h 127.0.0.1 -p 5432 -U postgres -q"
SEED="node /workspace/migace/tests/field/ground/seed.mjs"
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"

build_140() {
  local db=$1
  $PSQL -d postgres -c "drop database if exists ${db}" >/dev/null
  $PSQL -c "create database ${db}"
  $RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
    $REL/1.3.0/migace/migration-script-pg.sql >/dev/null 2>&1
  $SEED "$db" small 42 >/dev/null
  $PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" >/dev/null
  # upgrade to 1.4.0 with the 1.4.0 script
  $RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
    $REL/1.4.0/migace/migration-script-pg.sql >/dev/null 2>&1
  $PSQL -d "${db}" -Atc "select 'built ' || current_database()" >/dev/null && echo "built $db at 1.4.0"
}

build_150() {
  local db=$1
  $PSQL -d postgres -c "drop database if exists ${db}" >/dev/null
  $PSQL -c "create database ${db}"
  $RUNNER migrate --install --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
    $REL/1.3.0/migace/migration-script-pg.sql >/dev/null 2>&1
  $SEED "$db" small 42 >/dev/null
  $PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" >/dev/null
  $RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
    $REL/1.4.0/migace/migration-script-pg.sql >/dev/null 2>&1
  $RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres \
    $REL/1.5.0/migace/migration-script-pg.sql >/dev/null 2>&1
  echo "built $db at 1.5.0"
}

build_140 rep_a
build_150 rep_b
build_140 rep_e
build_140 rep_d
for db in rep_a rep_b rep_e rep_d; do
  $PSQL -d "$db" -Atc "select 'release state: ' || coalesce(value,'(none)') from mig_meta where key = 'release'" 2>/dev/null \
    || $PSQL -d "$db" -Atc "select key || '=' || value from mig_meta order by key"
done
