#!/usr/bin/env bash
# split-in-phases.sh — a column moves to a table of its own in one rolling upgrade, with the copy that the todo of "mig make" proposes.
# Between the phases the version before goes on writing the old column. How many of its values are there after finish?
#
#   [AGAIN=yes] RUNNER=<migace-runner> split-in-phases.sh <folder of conditions/build.sh> [version of PostgreSQL]
#
# AGAIN=yes is the copy once more in finish, and the drop behind it. It is right only while the new version writes the old column too:
# see split-second-copy-both-write in ../values/cases.mjs.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; REPO="$(cd "$HERE/../../.." && pwd)"; FROM="$(cd "$1" && pwd)"; P="$HERE/../ground/pg.sh"; NAME="split-$$"; ENGINE="${ENGINE:-podman}"
work="$(mktemp -d)"; cp -r "$FROM/project-ha" "$work/p"; "$P" up "$NAME" "${2:-18}" >/dev/null || exit 1; trap '"$P" down "$NAME" >/dev/null; rm -r "$work"' EXIT
export MIGACE_PASSWORD; MIGACE_PASSWORD="$("$P" password "$NAME")"
q() { "$ENGINE" exec -i "migace-pg-$NAME" psql -X -q -At -v ON_ERROR_STOP=1 -U postgres -d shop 2>&1; }
mig() { (cd "$work/p" && node "${MIG:-$REPO/cli/bin/mig.mjs}" "$@" 2>&1); }
runner() { "$RUNNER" "$1" --yes "${@:3}" --url "$("$P" url "$NAME" shop)" --user postgres "$2" 2>&1 | tail -1; }

python3 - "$work/p/schema/101-generated.sql" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read(); line = '  ship_by     date,\n'; assert line in s
open(p, 'w').write(s.replace(line, '') + '\ncreate table shipment (order_id bigint not null, ship_by date, primary key (order_id), constraint fk_shipment_order foreign key (order_id) references orders);\n')
PY
mig make split --no-llm --batch > "$work/make"; grep -o 'A part before this one.*from orders"' "$work/make" | head -1
file="$(ls "$work"/p/migrations/*-split.migql.yaml)"
python3 - "$file" <<'PY'
import re, sys
p = sys.argv[1]; s = open(p).read(); at = s.rindex('\n  - ', 0, s.index('todo:')) + 1; copy = re.search(r'such as "(insert into .*? from orders)"', s).group(1)
open(p, 'w').write(s[:at] + f'  - orders-copy-ship-by:\n      doc: Copies the day by which an order ships.\n      do: {copy}\n\n' + re.sub(r'\n *todo: .*', '', s[at:], count=1))
PY
[ -n "${AGAIN:-}" ] && python3 - "$file" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read(); drop = '  - orders-drop-column-ship-by:\n'; assert drop in s
again = '''  - orders-copy-ship-by-again:
      phase: finish
      doc: Copies what the version before wrote while both versions ran.
      native:
        postgresql: |
          insert into shipment (order_id, ship_by) select id, ship_by from orders
          on conflict (order_id) do update set ship_by = excluded.ship_by where shipment.ship_by is distinct from excluded.ship_by

'''
open(p, 'w').write(s.replace(drop, again + drop + '      phase: finish\n'))
PY
mig test | tail -1; mig release 9.2.0 --ha-relevant > /dev/null; mig compile --output "$work/new.sql" > /dev/null

"$ENGINE" exec "migace-pg-$NAME" createdb -U postgres shop
runner migrate "$(find "$FROM/ha/9.1.0" -name '*pg.sql' | head -1)" --install
q <<'SQL' || exit 1
insert into customer (id, name, email, created_at, loyalty_level) values (1, 'c', 'c@example.org', now(), 'BRONZE');
insert into orders (id, customer_id, created_at, status, status_id, total_cents, ship_by) select i, 1, now(), 'OPEN', (select min(id) from order_status), 0, date '2027-01-01' from generate_series(1, 300) i;
SQL
echo "start:  $(runner start "$work/new.sql")"
# The version before: an update of 100 orders, and 50 new ones.
q <<'SQL' || exit 1
update orders set ship_by = date '2027-02-02' where id <= 100;
insert into orders (id, customer_id, created_at, status, status_id, total_cents, ship_by) select i, 1, now(), 'OPEN', (select min(id) from order_status), 0, date '2027-02-02' from generate_series(301, 350) i;
SQL
echo "finish: $(runner finish "$work/new.sql")"
echo "check:  $("$RUNNER" check --url "$("$P" url "$NAME" shop)" --user postgres "$work/new.sql" 2>&1 | cut -c1-50)"
q <<'SQL'
select 'orders ' || count(*) || ', with the right day ' || count(*) filter (where s.ship_by = case when o.id <= 100 or o.id > 300 then date '2027-02-02' else date '2027-01-01' end)
    || ', with an old day ' || count(*) filter (where o.id <= 100 and s.ship_by = date '2027-01-01') || ', without a day ' || count(*) filter (where s.order_id is null) from orders o left join shipment s on s.order_id = o.id;
SQL
