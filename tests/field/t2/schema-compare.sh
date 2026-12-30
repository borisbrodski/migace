#!/usr/bin/env bash
# schema-compare.sh <db-a> <db-b> — compares the user schema (excluding the MIG-Ace ledger)
# of two databases. Used by the T2 plays: the database of an upgrade must equal a database
# of the same release that was installed fresh.
#
# Two comparisons:
#  1. pg_dump --schema-only, sorted: catches most differences, but sorting loses which
#     table a column line belongs to (a column that moved from one table to another
#     would look the same).
#  2. From the catalog: information_schema.columns (table, column, type, nullable, default)
#     and pg_indexes (table, name, definition), sorted, without the ledger tables. This
#     comparison does not lose the table a column belongs to.
#
# Folders come from variables, with the sandbox defaults:
#   PGHOST   PostgreSQL socket directory  (default /workspace/pgrun)
#   PGUSER   PostgreSQL user              (default postgres)
set -eu

PGHOST="${PGHOST:-/workspace/pgrun}"
PGUSER="${PGUSER:-postgres}"
PGHOST_ARG="-h $PGHOST"

A="$1"; B="$2"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# --- comparison 1: pg_dump --schema-only, sorted ---
dump() {
    pg_dump $PGHOST_ARG -U "$PGUSER" -d "$1" --schema-only --no-owner --no-privileges \
        --exclude-table-data='mig_*' 2>/dev/null \
        | grep -v '^--$' \
        | grep -v '^$' \
        | grep -v '^\\restrict ' \
        | grep -v '^\\unrestrict ' \
        | sed 's/[[:space:]]*$//' \
        | sort > "$TMP/$2"
}
dump "$A" a.sql
dump "$B" b.sql

# --- comparison 2: from the catalog, sorted, without ledger tables ---
catalog() {
    psql $PGHOST_ARG -U "$PGUSER" -d "$1" -AtF '|' -c "
        select table_name, column_name, data_type, is_nullable, coalesce(column_default,'')
        from information_schema.columns
        where table_schema = 'public'
          and table_name not like 'mig\_%'
        order by table_name, column_name;
    " -c "
        select tablename, indexname, indexdef
        from pg_indexes
        where schemaname = 'public'
          and tablename not like 'mig\_%'
        order by tablename, indexname;
    " 2>/dev/null | sed 's/[[:space:]]*$//' | sort > "$TMP/$2"
}
catalog "$A" cat-a.txt
catalog "$B" cat-b.txt

rc=0
if diff -q "$TMP/a.sql" "$TMP/b.sql" >/dev/null; then
    echo "dump comparison: identical ($(wc -l < "$TMP/a.sql") lines of schema, both)"
else
    echo "dump comparison: DIFFER"
    diff "$TMP/a.sql" "$TMP/b.sql" | head -40
    rc=1
fi

if diff -q "$TMP/cat-a.txt" "$TMP/cat-b.txt" >/dev/null; then
    echo "catalog comparison: identical ($(wc -l < "$TMP/cat-a.txt") rows, both)"
else
    echo "catalog comparison: DIFFER"
    diff "$TMP/cat-a.txt" "$TMP/cat-b.txt" | head -40
    rc=1
fi

exit $rc
