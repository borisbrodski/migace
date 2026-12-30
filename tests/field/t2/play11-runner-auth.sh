#!/usr/bin/env bash
# play11-runner-auth.sh — the runner's four refusal cases, with MIGACE_PASSWORD.
#
# The task: play 11 again with the runner. The earlier script gave it --password,
# which it does not have, so it printed its help and never came to the database.
# The manual names MIGACE_PASSWORD. For the runner:
#   a) a wrong password
#   b) a database that does not exist
#   c) a right password without the right to create in the schema
#   d) a schema that is not public, with --schema
# For each: the message, the exit code, and what is in the database afterwards.
# In case d the tables must be in that schema and none in public.
#
# Everything runs over TCP (127.0.0.1) so that the scram line in pg_hba.conf
# applies; the unix socket would match "local ... trust" first.
export PATH=/home/agent/bin:$PATH
export PGUSER=postgres
PSQL="psql -h /workspace/pgrun -U postgres -q"
R=/workspace/runner/migace-runner-0.1.0-SNAPSHOT/bin/migace-runner
SCRIPT=/workspace/releases/bookshop2/1.5.0/migace/migration-script-pg.sql
say() { echo "[$(date +%H:%M:%S)] $*"; }

# ---------------------------------------------------------------- test user
# A test user with a password. The password is a made-up local test value.
PW=migtest123
say "Creating test user migtest"
$PSQL -d postgres -c "drop role if exists migtest" 2>/dev/null
$PSQL -d postgres -c "create role migtest login password '$PW'" 2>/dev/null \
  || { say "FATAL: cannot create role"; exit 1; }

# pg_hba: a scram line for migtest over TCP, ahead of the local trust lines.
HBA=$(psql -h /workspace/pgrun -U postgres -Atc "show hba_file")
cp "$HBA" "$HBA.bak-play11"
# Remove any old scram line for migtest, then insert a fresh one after the first line
grep -v "migtest" "$HBA" > /tmp/hba.new-play11
{ head -1 /tmp/hba.new-play11; echo "host all migtest 127.0.0.1/32 scram-sha-256"; tail -n +2 /tmp/hba.new-play11; } > "$HBA"
psql -h /workspace/pgrun -U postgres -c "select pg_reload_conf()" >/dev/null
say "pg_hba.conf reloaded with a scram line for migtest"

# ---------------------------------------------------------------- case a: wrong password
say "CASE a: a wrong password"
# A database that exists, owned by postgres; the runner as migtest with the wrong password.
$PSQL -d postgres -c "drop database if exists bookshop_p11a" 2>/dev/null
$PSQL -d postgres -c "create database bookshop_p11a owner postgres" 2>/dev/null
$PSQL -d postgres -c "grant connect on database bookshop_p11a to migtest" 2>/dev/null

MIGACE_PASSWORD="wrongpassword" $R migrate --yes --url jdbc:postgresql://127.0.0.1:5432/bookshop_p11a --user migtest --install $SCRIPT 2>&1
echo "EXIT: $?"
say "case a done — checking the database"
$PSQL -d postgres -c "select count(*) as tables_in_p11a from pg_tables where tablename like 'mig_%'" 2>/dev/null

# ---------------------------------------------------------------- case b: missing database
say "CASE b: a database that does not exist"
$PSQL -d postgres -c "drop database if exists bookshop_p11_missing" 2>/dev/null
MIGACE_PASSWORD="$PW" $R migrate --yes --url jdbc:postgresql://127.0.0.1:5432/bookshop_p11_missing --user migtest --install $SCRIPT 2>&1
echo "EXIT: $?"

# ---------------------------------------------------------------- case c: no create right
say "CASE c: a right password without the right to create in the schema"
$PSQL -d postgres -c "drop database if exists bookshop_p11c" 2>/dev/null
$PSQL -d postgres -c "create database bookshop_p11c owner postgres" 2>/dev/null
$PSQL -d postgres -c "grant connect on database bookshop_p11c to migtest" 2>/dev/null
# Revoke create on the public schema from migtest (public usually has create for PUBLIC)
$PSQL -d bookshop_p11c -c "revoke create on schema public from migtest" 2>/dev/null
$PSQL -d bookshop_p11c -c "revoke create on schema public from public" 2>/dev/null

MIGACE_PASSWORD="$PW" $R migrate --yes --url jdbc:postgresql://127.0.0.1:5432/bookshop_p11c --user migtest --install $SCRIPT 2>&1
echo "EXIT: $?"
say "case c done — checking what was created"
$PSQL -d bookshop_p11c -c "select tablename from pg_tables where schemaname='public' order by 1" 2>/dev/null

# ---------------------------------------------------------------- case d: non-public schema
say "CASE d: a schema that is not public, with --schema"
$PSQL -d postgres -c "drop database if exists bookshop_p11d" 2>/dev/null
$PSQL -d postgres -c "create database bookshop_p11d owner postgres" 2>/dev/null
$PSQL -d postgres -c "grant connect on database bookshop_p11d to migtest" 2>/dev/null
$PSQL -d bookshop_p11d -c "create schema if not exists bookshop authorization postgres" 2>/dev/null
$PSQL -d bookshop_p11d -c "grant usage, create on schema bookshop to migtest" 2>/dev/null

MIGACE_PASSWORD="$PW" $R migrate --yes --url jdbc:postgresql://127.0.0.1:5432/bookshop_p11d --user migtest --schema bookshop --install $SCRIPT 2>&1
echo "EXIT: $?"
say "case d done — checking where the tables landed"
echo "-- tables in schema bookshop:"
$PSQL -d bookshop_p11d -c "select tablename from pg_tables where schemaname='bookshop' order by 1" 2>/dev/null
echo "-- tables in schema public:"
$PSQL -d bookshop_p11d -c "select tablename from pg_tables where schemaname='public' order by 1" 2>/dev/null
echo "-- mig_meta fingerprint in schema bookshop:"
$PSQL -d bookshop_p11d -c "select key, value from bookshop.mig_meta where key like '%fingerprint%'" 2>/dev/null

# ---------------------------------------------------------------- cleanup
say "Cleanup"
$PSQL -d postgres -c "drop database if exists bookshop_p11a" 2>/dev/null
$PSQL -d postgres -c "drop database if exists bookshop_p11c" 2>/dev/null
$PSQL -d postgres -c "drop database if exists bookshop_p11d" 2>/dev/null
$PSQL -d postgres -c "drop role if exists migtest" 2>/dev/null
# Restore pg_hba.conf
cp "$HBA.bak-play11" "$HBA"
rm -f "$HBA.bak-play11" /tmp/hba.new-play11
psql -h /workspace/pgrun -U postgres -c "select pg_reload_conf()" >/dev/null
say "play11-runner-auth done"
