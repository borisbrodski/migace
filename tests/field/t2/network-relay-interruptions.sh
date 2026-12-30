#!/usr/bin/env bash
# Play: three network interruptions during fill-cents, through a small Python TCP relay.
# Point 5 of the reviewer's task. Observed 2026-12-30.
#
# The relay (/workspace/scratch/relay.py) sits between the MIG-Ace runner and
# PostgreSQL: the runner connects to 127.0.0.1:15432, the relay forwards to 5432.
# A control file (/tmp/relay_control) tells the relay to freeze (stop forwarding for
# N seconds), close (drop the open connections, the relay stays up), or resume.
#
# The migration run is the 1.5.0 script on a database at 1.4.0 (bookshop_relay140,
# grown seed, trigger and price constraint dropped so fill-cents runs as a clean
# slow update over 1,000,000 rows). fill-cents takes ~3s on the grown variant.
#
# Three scenarios, each on a fresh database:
#   1. freeze 60s then release — the relay stops forwarding for 60s mid-run.
#   2. close both sides — the relay closes the connections mid-run.
#   3. freeze 10min — the relay stops forwarding for 600s mid-run.
#
# For each: what the runner says and when, whether the PostgreSQL session survives,
# and what the next start finds.
set -uo pipefail
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres

R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
S15=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
S140=/workspace/releases/bookshop2/1.4.0/migace/migration-script-pg.sql
RELAY_URL="jdbc:postgresql://127.0.0.1:15432/bookshop_relay140"
CONTROL=/tmp/relay_control

fresh_db() {
  psql -h /workspace/pgrun -U postgres -c "drop database if exists bookshop_relay140" postgres >/dev/null 2>&1
  psql -h /workspace/pgrun -U postgres -c "create database bookshop_relay140" postgres >/dev/null 2>&1
  $R migrate --yes --install --url "jdbc:postgresql://127.0.0.1:5432/bookshop_relay140" --user postgres "$S140" >/dev/null 2>&1
  psql -h /workspace/pgrun -U postgres -d bookshop_relay140 \
    -c "drop trigger if exists trg_order_item_total on order_item; alter table order_item drop constraint if exists ck_order_item_price" >/dev/null 2>&1
  cd /workspace/migace && node tests/field/ground/seed.mjs bookshop_relay140 grown 42 >/dev/null 2>&1
}

reset_control() { rm -f "$CONTROL"; }

echo "############ Scenario 1: freeze 60s then release ############"
fresh_db
reset_control
( sleep 0.5; echo "freeze:60" > "$CONTROL" ) &
FREEZE_TIMER=$!
START=$(date +%s%N)
MIGACE_PASSWORD="***" $R migrate --yes --url "$RELAY_URL" --user postgres "$S15" > /workspace/logs/relay-s1.log 2>&1
RC=$?
END=$(date +%s%N)
echo "runner exit: $RC  wall: $(( (END - START) / 1000000 ))ms"
echo "--- runner output (tail) ---"
tail -6 /workspace/logs/relay-s1.log
echo "--- relay log (tail) ---"
tail -5 /workspace/logs/relay.log
reset_control; wait $FREEZE_TIMER 2>/dev/null

echo ""
echo "--- after scenario 1: ledger, then next start ---"
psql -h /workspace/pgrun -U postgres -d bookshop_relay140 -Atc \
  "select snippet_name, part, state, rows_changed from mig_part_run where part='fill-cents' order by id" 2>&1
echo "--- next start (status) ---"
MIGACE_PASSWORD="***" $R status "$S15" --url "$RELAY_URL" --user postgres 2>&1 | tail -3

echo ""
echo "############ Scenario 2: close both sides ############"
fresh_db
reset_control
( sleep 1; echo "close" > "$CONTROL" ) &
CLOSE_TIMER=$!
START=$(date +%s%N)
MIGACE_PASSWORD="***" $R migrate --yes --url "$RELAY_URL" --user postgres "$S15" > /workspace/logs/relay-s2.log 2>&1
RC=$?
END=$(date +%s%N)
echo "runner exit: $RC  wall: $(( (END - START) / 1000000 ))ms"
echo "--- runner output (tail) ---"
tail -6 /workspace/logs/relay-s2.log
echo "--- relay log (tail) ---"
tail -5 /workspace/logs/relay.log
reset_control; wait $CLOSE_TIMER 2>/dev/null

echo ""
echo "--- after scenario 2: ledger, then next start ---"
psql -h /workspace/pgrun -U postgres -d bookshop_relay140 -Atc \
  "select snippet_name, part, state, rows_changed from mig_part_run where part='fill-cents' order by id" 2>&1
echo "--- next start (status) ---"
MIGACE_PASSWORD="***" $R status "$S15" --url "$RELAY_URL" --user postgres 2>&1 | tail -3

echo ""
echo "############ Scenario 3: freeze 10min (runner given 90s, then killed) ############"
fresh_db
reset_control
( sleep 0.5; echo "freeze:600" > "$CONTROL" ) &
FREEZE3_TIMER=$!
START=$(date +%s%N)
# The runner is given 90s; if the 10min freeze holds it, the timeout kills it.
timeout 90 bash -c "MIGACE_PASSWORD='***' $R migrate --yes --url '$RELAY_URL' --user postgres '$S15' > /workspace/logs/relay-s3.log 2>&1"
RC=$?
END=$(date +%s%N)
echo "runner exit: $RC (124 = timeout killed it)  wall: $(( (END - START) / 1000000 ))ms"
echo "--- runner output (tail) ---"
tail -6 /workspace/logs/relay-s3.log
echo "--- relay log (tail) ---"
tail -5 /workspace/logs/relay.log
reset_control; wait $FREEZE3_TIMER 2>/dev/null

echo ""
echo "--- after scenario 3: ledger, then next start ---"
psql -h /workspace/pgrun -U postgres -d bookshop_relay140 -Atc \
  "select snippet_name, part, state, rows_changed from mig_part_run where part='fill-cents' order by id" 2>&1
echo "--- next start (status) ---"
MIGACE_PASSWORD="***" $R status "$S15" --url "$RELAY_URL" --user postgres 2>&1 | tail -3
echo "=== done ==="