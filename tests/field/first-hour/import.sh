#!/usr/bin/env bash
# import.sh — a database that was in production before MIG-Ace: its rows go into a new one that the script installed, and that one is
# upgraded. The way of the first version, because a database without a ledger is not taken over yet.
#
#   RUNNER=<migace-runner> import.sh <script of the release it is at> <script of the next release> [version of PostgreSQL]
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; P="$HERE/../ground/pg.sh"; NAME="import-$$"; BOX="migace-pg-$NAME"; ENGINE="${ENGINE:-podman}"
"$P" up "$NAME" "${3:-18}" >/dev/null || exit 1; trap '"$P" down "$NAME" >/dev/null' EXIT
export MIGACE_PASSWORD; MIGACE_PASSWORD="$("$P" password "$NAME")"
q() { "$ENGINE" exec -i "$BOX" psql -X -q -At -v ON_ERROR_STOP=1 -U postgres -d "$1" 2>&1; }
runner() { "$RUNNER" "$1" --url "$("$P" url "$NAME" "$2")" --user postgres "${@:3}" 2>&1; }
into() { "$ENGINE" exec "$BOX" sh -c "pg_dump -U postgres --data-only $1 old > /tmp/rows.sql && psql -X -q -o /dev/null -U postgres -v ON_ERROR_STOP=1 -1 $2 -f /tmp/rows.sql" 2>&1 | tail -3; }
sums() { for d in "$@"; do echo "  $d: $(q "$d" <<< "select 'orders', count(*), sum(total_cents) from orders; select 'items', count(*) from order_item; select 'next key', last_value from bookshop_seq" | tr '\n' ' ')"; done; }

for d in old asked plain without; do q postgres <<< "create database $d"; done
runner migrate old --install --yes "$1" | tail -1
q old <<'SQL' || exit 1
do $$ declare t text; begin for t in select tablename from pg_tables where tablename like 'mig\_%' loop execute 'drop table '||t||' cascade'; end loop; end $$;
insert into customer (id, name, email, created_at, loyalty_level) select i, 'c'||i, 'c'||i||'@example.org', now(), 'BRONZE' from generate_series(1,2000) i;
insert into book (id, title, author, price_cents, stock) select i, 't'||i, 'a', 1000+i, 5 from generate_series(1,2000) i;
insert into orders (id, customer_id, created_at, status, status_id, total_cents) select i, i, now(), 'OPEN', (select min(id) from order_status), 0 from generate_series(1,2000) i;
insert into order_item (id, order_id, book_id, quantity, price_cents) select i, 1+i%2000, 1+i%2000, 2, 1000 from generate_series(1,6000) i;
-- The shop has given a discount by hand: the total is not the sum of the items any more.
update orders set total_cents = total_cents - 100 where id % 10 = 0;
select setval('bookshop_seq', 7000);
SQL
echo "== what the script says of the old database"; runner status old "$1" | tail -1
for d in asked plain without; do runner migrate "$d" --install --yes "$1" >/dev/null; done
echo "== pg_dump --data-only, as it is"; into "" asked; sums old asked
echo "== without the table whose rows the script has"; into "--exclude-table=order_status" plain; sums old plain
echo "== and with --disable-triggers"; into "--exclude-table=order_status --disable-triggers" without; sums old without
echo "== the check, and the next release"; runner check without "$1" | cut -c1-100; runner migrate without --yes "$2" | tail -1; sums without; runner check without "$2" | cut -c1-100
