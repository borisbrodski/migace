#!/usr/bin/env bash
# schema-compare.sh <db-a> <db-b> — dumps the user schema (excluding the MIG-Ace ledger) of two
# databases with pg_dump --schema-only, folds out names that come from the run (comment lines,
# ordering of objects), and diffs the rest. Prints "identical" or the diff.
# Used by the T2 plays: the database of an upgrade must equal a database of the same release
# that was installed fresh.
set -eu

A="$1"; B="$2"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

dump() {
    pg_dump -h /workspace/pgrun -U postgres -d "$1" --schema-only --no-owner --no-privileges \
        --exclude-table-data='mig_*' 2>/dev/null \
        | grep -v '^--$' \
        | grep -v '^$' \
        | grep -v '^\\restrict ' \
        | grep -v '^\\unrestrict ' \
        | sed 's/[[:space:]]*$//' \
        | sort > "$TMP/$2"
}
# sort: order of objects differs between runs; content must be equal

dump "$A" a.sql
dump "$B" b.sql

if diff -q "$TMP/a.sql" "$TMP/b.sql" >/dev/null; then
    echo "identical: $(wc -l < "$TMP/a.sql") lines of schema, both"
else
    echo "DIFFER:"
    diff "$TMP/a.sql" "$TMP/b.sql" | head -40
    exit 1
fi