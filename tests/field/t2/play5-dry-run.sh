#!/bin/bash
# Play 5: status and dry run before and after each upgrade of play 2.
# Does a dry run change anything? Compare a dump before and after.
# Both ways: the runner (status and --dry-run) and psql (migace.dry_run).
set -e
export PATH=/home/agent/bin:$PATH PGUSER=postgres

PSQL="psql -h /workspace/pgrun -U postgres -q"
SEED="node /workspace/migace/tests/field/ground/seed.mjs"
REL=/workspace/releases/bookshop2
RUNNER="/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner"

# Function: build a database at 1.3.0 + seed, with the trigger disabled.
build_base() {
    local db=$1
    $PSQL -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '${db}' and pid <> pg_backend_pid()" > /dev/null 2>&1
    $PSQL -d postgres -c "drop database if exists ${db}"
    $PSQL -c "create database ${db}"
    PGOPTIONS="-c migace.parameters=install -c migace.install=yes" \
        $PSQL -d "${db}" -v ON_ERROR_STOP=1 -q -f $REL/1.3.0/migace/migration-script-pg.sql > /dev/null
    $SEED "$db" small 42 > /dev/null
    $PSQL -d "${db}" -c "alter table order_item disable trigger trg_order_item_total" > /dev/null
}

# Function: dump the database, excluding the \restrict and \unrestrict lines.
dump_db() {
    local db=$1 out=$2
    pg_dump -h /workspace/pgrun -U postgres "${db}" | grep -v "^\\\\restrict\|^\\\\unrestrict" > "${out}"
}

# Function: compare two dumps, return the diff line count.
compare_dumps() {
    local f1=$1 f2=$2
    diff "$f1" "$f2" | wc -l
}

echo "=== Play 5: status and dry run before/after each upgrade ==="
echo "=== Both ways: runner (status, --dry-run) and psql (migace.dry_run) ==="

# Upgrade 1: 1.3.0 -> 1.4.0
echo ""
echo "--- Upgrade 1.3.0 -> 1.4.0 ---"
db="bookshop_p5_fixed"
build_base "$db"

# Before the upgrade: runner status and dry run
echo "=== Runner: status before ==="
$RUNNER status --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql 2>&1 | tail -8

echo "=== Runner: --dry-run before ==="
$RUNNER migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql 2>&1 | tail -8

# Dump before the dry run
dump_db "$db" /workspace/logs/p5_runner_before_14.dump

# psql dry run before
echo "=== psql: migace.dry_run before ==="
PGOPTIONS="-c migace.parameters=dry_run -c migace.dry_run=yes" \
    psql -h /workspace/pgrun -U postgres -d "${db}" -v ON_ERROR_STOP=1 -f $REL/1.4.0/migace/migration-script-pg.sql 2>&1 | grep -E "NOTICE|ERROR" | tail -8

# Dump after the psql dry run
dump_db "$db" /workspace/logs/p5_psql_dryrun_before_14.dump

# Compare: did the psql dry run change anything?
echo "=== Dump comparison after psql dry run (should be 0 lines differ) ==="
compare_dumps /workspace/logs/p5_runner_before_14.dump /workspace/logs/p5_psql_dryrun_before_14.dump

# Now run the actual upgrade (runner with --yes)
echo "=== Runner: actual upgrade 1.3.0 -> 1.4.0 ==="
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql 2>&1 | tail -3

# After the upgrade: runner status and dry run
echo "=== Runner: status after ==="
$RUNNER status --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql 2>&1 | tail -8

echo "=== Runner: --dry-run after (should say 'already done' or 'Nothing was changed') ==="
$RUNNER migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql 2>&1 | tail -8

# psql dry run after
echo "=== psql: migace.dry_run after (should say 'Nothing was changed') ==="
PGOPTIONS="-c migace.parameters=dry_run -c migace.dry_run=yes" \
    psql -h /workspace/pgrun -U postgres -d "${db}" -v ON_ERROR_STOP=1 -f $REL/1.4.0/migace/migration-script-pg.sql 2>&1 | grep -E "NOTICE|ERROR" | tail -8

# Dump after the upgrade
dump_db "$db" /workspace/logs/p5_after_14.dump

echo "=== Upgrade 1.3.0 -> 1.4.0 done ==="

# Upgrade 2: 1.4.0 -> 1.5.0
echo ""
echo "--- Upgrade 1.4.0 -> 1.5.0 ---"
db="bookshop_p5_fixed2"
build_base "$db"
# First upgrade to 1.4.0
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.4.0/migace/migration-script-pg.sql > /dev/null 2>&1

# Before the upgrade: runner status and dry run
echo "=== Runner: status before ==="
$RUNNER status --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -8

echo "=== Runner: --dry-run before ==="
$RUNNER migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -8

# Dump before the dry run
dump_db "$db" /workspace/logs/p5_runner_before_15.dump

# psql dry run before
echo "=== psql: migace.dry_run before ==="
PGOPTIONS="-c migace.parameters=dry_run -c migace.dry_run=yes" \
    psql -h /workspace/pgrun -U postgres -d "${db}" -v ON_ERROR_STOP=1 -f $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | grep -E "NOTICE|ERROR" | tail -8

# Dump after the psql dry run
dump_db "$db" /workspace/logs/p5_psql_dryrun_before_15.dump

# Compare: did the psql dry run change anything?
echo "=== Dump comparison after psql dry run (should be 0 lines differ) ==="
compare_dumps /workspace/logs/p5_runner_before_15.dump /workspace/logs/p5_psql_dryrun_before_15.dump

# Now run the actual upgrade (runner with --yes)
echo "=== Runner: actual upgrade 1.4.0 -> 1.5.0 ==="
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -3

# After the upgrade: runner status and dry run
echo "=== Runner: status after ==="
$RUNNER status --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -8

echo "=== Runner: --dry-run after ==="
$RUNNER migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -8

# psql dry run after
echo "=== psql: migace.dry_run after ==="
PGOPTIONS="-c migace.parameters=dry_run -c migace.dry_run=yes" \
    psql -h /workspace/pgrun -U postgres -d "${db}" -v ON_ERROR_STOP=1 -f $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | grep -E "NOTICE|ERROR" | tail -8

# Dump after the upgrade
dump_db "$db" /workspace/logs/p5_after_15.dump

echo "=== Upgrade 1.4.0 -> 1.5.0 done ==="

# Jump: 1.3.0 -> 1.5.0
echo ""
echo "--- Jump 1.3.0 -> 1.5.0 ---"
db="bookshop_p5_fixed3"
build_base "$db"

# Before the jump: runner status and dry run
echo "=== Runner: status before ==="
$RUNNER status --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -8

echo "=== Runner: --dry-run before ==="
$RUNNER migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -8

# Dump before the dry run
dump_db "$db" /workspace/logs/p5_runner_before_jump.dump

# psql dry run before
echo "=== psql: migace.dry_run before ==="
PGOPTIONS="-c migace.parameters=dry_run -c migace.dry_run=yes" \
    psql -h /workspace/pgrun -U postgres -d "${db}" -v ON_ERROR_STOP=1 -f $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | grep -E "NOTICE|ERROR" | tail -8

# Dump after the psql dry run
dump_db "$db" /workspace/logs/p5_psql_dryrun_before_jump.dump

# Compare: did the psql dry run change anything?
echo "=== Dump comparison after psql dry run (should be 0 lines differ) ==="
compare_dumps /workspace/logs/p5_runner_before_jump.dump /workspace/logs/p5_psql_dryrun_before_jump.dump

# Now run the actual jump (runner with --yes)
echo "=== Runner: actual jump 1.3.0 -> 1.5.0 ==="
$RUNNER migrate --yes --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -3

# After the jump: runner status and dry run
echo "=== Runner: status after ==="
$RUNNER status --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -8

echo "=== Runner: --dry-run after ==="
$RUNNER migrate --dry-run --url "jdbc:postgresql://127.0.0.1:5432/${db}" --user postgres $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | tail -8

# psql dry run after
echo "=== psql: migace.dry_run after ==="
PGOPTIONS="-c migace.parameters=dry_run -c migace.dry_run=yes" \
    psql -h /workspace/pgrun -U postgres -d "${db}" -v ON_ERROR_STOP=1 -f $REL/1.5.0/migace/migration-script-pg.sql 2>&1 | grep -E "NOTICE|ERROR" | tail -8

# Dump after the jump
dump_db "$db" /workspace/logs/p5_after_jump.dump

echo "=== Jump 1.3.0 -> 1.5.0 done ==="

echo ""
echo "=== Play 5 done ==="