#!/usr/bin/env bash
# compare-rows.sh — compare the ROWS of two databases that should hold the same bookshop data.
#
# Why this exists: plays 2 and 3 of t2-played.md compared the SCHEMA of an upgraded database with a
# fresh install of the same release, and they were identical. That shows nothing about the rows,
# because every release played until now changed only the schema. The correction asked for both:
# the count of each table, and a checksum over the columns that exist on both sides.
#
# For each of the six tables of the bookshop (book, customer, order_item, order_status, orders,
# review) it prints
#   1. the COUNT of the table on both sides, and
#   2. a CHECKSUM: md5 of every row, over the columns that exist on BOTH sides only, taken in the
#      order of the table, so that an upgrade that adds a column does not make the checksums
#      differ. The rows are hashed one by one and the hashes are gathered in the order of the
#      primary key, so that the order in which the rows were written cannot change the result.
#
# Usage:  bash tests/field/ground/compare-rows.sh <left-db> <right-db>
#         PGUSER is read from the environment (the seed and the tests use it).
#         PGHOST defaults to /workspace/pgrun.
#
# An upgrade that changes the rows changes the checksum: that is the point of this tool.
#
# Written by: the tester of MIG-Ace, 2026-12-29, for the corrections to plays 2 and 3.

set -euo pipefail

LEFT="${1:?usage: compare-rows.sh <left-db> <right-db>}"
RIGHT="${2:?usage: compare-rows.sh <left-db> <right-db>}"
HOST="${PGHOST:-/workspace/pgrun}"
USER="${PGUSER:-postgres}"

TABLES=(book customer order_item order_status orders review)

psqlq() {  # psqlq <db> <sql>
  psql -h "${HOST}" -U "${USER}" -d "$1" -At -v ON_ERROR_STOP=1 -c "$2"
}

# column_list <db> <table> — the columns of a table, one per line
column_list() {
  psqlq "$1" "select column_name from information_schema.columns
              where table_schema = 'public' and table_name = '$2'
              order by ordinal_position"
}

# common_cols <dbA> <dbB> <table> — the columns BOTH sides have, space separated
common_cols() {
  comm -12 <(column_list "$1" "$3" | sort) <(column_list "$2" "$3" | sort) | tr '\n' ' '
}

# key_col <db> <table> — the first column, which is the primary key of every bookshop table
key_col() {
  column_list "$1" "$2" | head -1
}

echo "=== compare-rows: ${LEFT} vs ${RIGHT} ==="
printf '%-14s %10s %10s  %-32s %-32s %-6s %s\n' TABLE LEFT RIGHT "md5(left)" "md5(right)" RESULT "cols"
fails=0
for t in "${TABLES[@]}"; do
  cols="$(common_cols "$LEFT" "$RIGHT" "$t")"
  if [ -z "${cols// /}" ]; then
    printf '%-14s %10s %10s  %-32s %-32s %-6s %s\n' "$t" - - - - SKIP "no common columns"
    continue
  fi
  n_cols="$(echo "${cols}" | wc -w)"
  # The expression that hashes one row: every common column cast to text, joined by a unit
  # separator that cannot occur in the data.
  expr=""
  for c in ${cols}; do
    # Each column is wrapped: coalesce(col::text, '<NULL>') so that a null gets its own mark
    # instead of poisoning the whole concatenation (a || null is null, and string_agg would
    # skip the row). The mark is a string no data value can hold: the unit separator plus 'N'.
    if [ -z "${expr}" ]; then expr="coalesce(${c}::text, U&'\001fN')"; else expr="${expr} || U&'\001f' || coalesce(${c}::text, U&'\001fN')"; fi
  done
  key="$(key_col "$LEFT" "$t")"
  chk() {  # chk <db>
    psqlq "$1" "select coalesce(md5(string_agg(h, U&'\001f')), '(empty)')
                from (select md5(${expr}) as h from ${t} order by ${key}) s"
  }
  cl="$(psqlq "$LEFT" "select count(*) from ${t}")"
  cr="$(psqlq "$RIGHT" "select count(*) from ${t}")"
  hl="$(chk "$LEFT")"
  hr="$(chk "$RIGHT")"
  # A table with rows must give a checksum, not '(empty)': that would mean the expression
  # produced null for every row, which is the bug this fix repairs. Fail loudly.
  if [ "${cl}" != "0" ] && [ "${hl}" = "(empty)" ]; then
    echo "ERROR: ${LEFT}.${t} has ${cl} rows but the checksum is '(empty)' — the expression is broken" >&2
    exit 1
  fi
  if [ "${cr}" != "0" ] && [ "${hr}" = "(empty)" ]; then
    echo "ERROR: ${RIGHT}.${t} has ${cr} rows but the checksum is '(empty)' — the expression is broken" >&2
    exit 1
  fi
  if [ "${cl}" = "${cr}" ] && [ "${hl}" = "${hr}" ]; then
    verdict="OK"
  else
    verdict="DIFF"
    fails=$((fails + 1))
  fi
  printf '%-14s %10s %10s  %-32s %-32s %-6s %s\n' "$t" "${cl}" "${cr}" "${hl}" "${hr}" "${verdict}" "${n_cols} cols"
done
echo "=== ${fails} of ${#TABLES[@]} tables differ ==="
exit $((fails > 0))