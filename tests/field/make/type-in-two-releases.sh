#!/usr/bin/env bash
# type-in-two-releases.sh — a column gets another type by way of a new column, in two rolling upgrades: the first adds the column and fills
# it, the second drops the old one. What the version before the first one writes between its phases stands in the old column alone.
#
#   [AGAIN=yes] RUNNER=<migace-runner> type-in-two-releases.sh <folder of conditions/build.sh> [version of PostgreSQL]
#
# AGAIN=yes fills once more in finish of the first release.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; REPO="$(cd "$HERE/../../.." && pwd)"; FROM="$(cd "$1" && pwd)"; P="$HERE/../ground/pg.sh"; NAME="type-$$"; ENGINE="${ENGINE:-podman}"
work="$(mktemp -d)"; cp -r "$FROM/project-ha" "$work/p"; "$P" up "$NAME" "${2:-18}" >/dev/null || exit 1; trap '"$P" down "$NAME" >/dev/null; rm -r "$work"' EXIT
export MIGACE_PASSWORD; MIGACE_PASSWORD="$("$P" password "$NAME")"
q() { "$ENGINE" exec -i "migace-pg-$NAME" psql -X -q -At -v ON_ERROR_STOP=1 -U postgres -d shop 2>&1; }
mig() { (cd "$work/p" && node "${MIG:-$REPO/cli/bin/mig.mjs}" "$@" 2>&1); }
runner() { echo "$1 ${3:-}: $("$RUNNER" "$1" --yes "${@:4}" --url "$("$P" url "$NAME" shop)" --user postgres "$2" 2>&1 | tail -1 | cut -c1-110)"; }
schema() { python3 - "$work/p/schema/101-generated.sql" "$1" "$2" <<'PY'
import sys
p, old, new = sys.argv[1:]; s = open(p).read(); assert s.count(old) == 1, old; open(p, 'w').write(s.replace(old, new))
PY
}
snippet() { cat > "$work/p/migrations/$1.migql.yaml"; }
old="$(grep -E '^  ship_by ' "$work/p/schema/101-generated.sql")"

schema "$old" "$old"$'\n'"  ship_at     timestamp,"
snippet 20270201-0900-ship-at <<Y
migration: 20270201-0900-ship-at
uid: 01KE1000000000000000000001
doc: The day by which an order ships gets a time, in a column of its own

parts:
  - add-ship-at:
      doc: Adds the column.
      do: alter table orders add column ship_at timestamp

  - fill-ship-at:
      doc: Fills it from the old column.
      do: update orders set ship_at = cast(ship_by as timestamp) where ship_at is null
${AGAIN:+
  - fill-ship-at-again:
      phase: finish
      doc: Brings what the version before wrote while both versions ran.
      do: update orders set ship_at = cast(ship_by as timestamp) where ship_by is not null and (ship_at is null or cast(ship_at as date) <> ship_by)
}
testdata:
  - table: orders
    fill: all
  - table: orders
    fill: required
Y
mig test | tail -1; mig release 9.2.0 --ha-relevant >/dev/null; mig compile --output "$work/a.sql" >/dev/null
schema "$old"$'\n' ""
snippet 20270301-0900-ship-by-goes <<'Y'
migration: 20270301-0900-ship-by-goes
uid: 01KE1000000000000000000002
doc: Every version reads the new column

parts:
  - drop-ship-by:
      doc: Drops the old column.
      do: alter table orders drop column ship_by

testdata:
  - table: orders
    fill: all
  - table: orders
    fill: required
Y
mig test | tail -1; mig release 9.3.0 --ha-relevant >/dev/null; mig compile --output "$work/b.sql" >/dev/null

"$ENGINE" exec "migace-pg-$NAME" createdb -U postgres shop
runner migrate "$(find "$FROM/ha/9.1.0" -name '*pg.sql' | head -1)" 9.1.0 --install
q <<< "insert into customer (id, name, email, created_at, loyalty_level) values (1, 'c', 'c@example.org', now(), 'BRONZE');
insert into orders (id, customer_id, created_at, status, status_id, total_cents, ship_by) select i, 1, now(), 'OPEN', (select min(id) from order_status), 0, '2027-01-01' from generate_series(1, 300) i" || exit 1
runner start "$work/a.sql" 9.2.0
# The version 9.1.0, which knows the old column alone.
q <<< "update orders set ship_by = '2027-02-02' where id <= 100;
insert into orders (id, customer_id, created_at, status, status_id, total_cents, ship_by) select i, 1, now(), 'OPEN', (select min(id) from order_status), 0, '2027-02-02' from generate_series(301, 350) i" || exit 1
runner finish "$work/a.sql" 9.2.0; runner start "$work/b.sql" 9.3.0; runner finish "$work/b.sql" 9.3.0
q <<< "select 'orders ' || count(*) || ', right ' || count(*) filter (where ship_at = case when id <= 100 or id > 300 then '2027-02-02' else '2027-01-01' end::timestamp) || ', the day of before ' || count(*) filter (where id <= 100 and ship_at = '2027-01-01') || ', without a day ' || count(*) filter (where ship_at is null) from orders"
