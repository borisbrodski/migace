#!/usr/bin/env bash
# releases2.sh — the ground of T2, corrected: every release carries TWO snippets, and the second
# one of each release does work on the rows that are already there.
#
# Why: next-session.md asks for two snippets per release ("A script that makes three further
# releases … each with two snippets written by mig make after a change of schema/"). Step A wrote
# one per release. And with only schema changes, play 3 on the million rows took 0.3 s and showed
# little, because no release changed the rows that are there. So the second snippet of each release
# is data work, and the last release carries the part that takes more than five seconds on the
# grown variant — the one play 6 needs.
#
# The shape of every release, as the docs ask:
#   1. a change of schema/ that a Hibernate entity would bring  -> mig make --batch --no-llm
#   2. a second snippet for the rows already there, made with `mig make <name> --empty` and then
#      written by hand, because mig make cannot see a data change (generated-snippets.md: "For a
#      change that touches only data, there is no difference in the schema")
#   3. mig test     proves it: baseline, the walks of the rolling upgrades, install on empty
#   4. mig release writes the release file and its fingerprint
#   5. mig compile writes the migration script; the artifacts are kept right after, because the
#      next release overwrites build/migace.
#
# The data work of the second snippet of each release:
#   1.3.0  fill-customer-notes  writes customer.notes for every customer that exists, from the
#                            loyalty level it has, in portions of 20000
#   1.4.0  fill-order-item-price writes order_item.price_cents for the items that exist from the
#                            price of the book they name, in portions of 20000 — it must run
#                            before the check of the same release, which refuses a row with no
#                            price, and the seed writes one every 997th row
#   1.5.0  recompute-order-totals writes order_item.price_cents for EVERY item that exists, from
#                            the price of the book it names, in portions of 20000 — the write is
#                            unconditional, so every row of the table is written; on the grown
#                            variant this is a pass over a million rows and takes longer than
#                            five seconds (the part play 6 needs). The name is what `mig make`
#                            gave the file; the part inside it is fill-cents.
#
# The statements follow what the MigQL statement language accepts (MIG-Ace-vault/migql/
# statement-language.md, functions.md): no `update … from` join, no now(), and a function call is
# not a value before a parenthesis. What the language does not carry is written with the functions
# it has, and the check that every existing row must pass is the action `constraint-add-check`.
#
# Run from anywhere: bash tests/field/ground/releases2.sh   (a few minutes; every mig command runs
# in PGlite, no PostgreSQL server is needed — the proof starts no server.)

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
SCRATCH_DIR="${WORK:-/workspace}/scratch/bookshop-line2"
RELEASES_DIR="${WORK:-/workspace}/releases/bookshop2"
MIG="node ${REPO_ROOT}/cli/bin/mig.mjs"
VERSIONS=(1.3.0 1.4.0 1.5.0)

echo "=== releases2.sh start ==="

# ── The bookshop line in a scratch folder, without the build of the repository ──────────────────
echo "Copying bookshop to ${SCRATCH_DIR} (without build/)..."
mkdir -p "$(dirname "${SCRATCH_DIR}")"
rm -rf "${SCRATCH_DIR}"
cp -a "${REPO_ROOT}/examples/bookshop" "${SCRATCH_DIR}"
rm -rf "${SCRATCH_DIR}/build"
cd "${SCRATCH_DIR}"

# ── The artifacts of a release ────────────────────────────────────────────────────────────────
# `mig release` writes the release file but builds no script; `mig compile` does that, into
# build/migace/, which the next release overwrites. So each release is compiled and kept right
# after it is proven and written, and the release file is copied again at the end: `mig ha enable`
# and `mig release --ha-relevant` write into it after the first copy.
keep_release() {
  ${MIG} compile > /dev/null
  mkdir -p "${RELEASES_DIR}/$1"
  cp "releases/$1.yaml" "${RELEASES_DIR}/$1/"
  cp -r build/migace "${RELEASES_DIR}/$1/"
}

# ── 1.3.0: two snippets ───────────────────────────────────────────────────────────────────────
# (a) the change of schema/ that a new Hibernate field brings: a nullable column and an index.
sed -i 's/  loyalty_level varchar(10)   not null,/  loyalty_level varchar(10)   not null,\n  notes          varchar(500),/' schema/101-generated.sql
echo "create index ix_customer_notes on customer (notes);" >> schema/102-indexes.sql

echo "=== mig make (1.3.0, first snippet) ==="
${MIG} make --batch --no-llm

# (b) the second snippet: data work on the rows that are there. mig make writes an empty file with
#     a todo; the parts are written into that same file, so the name and the uid stay the ones the
#     tool generated.
echo "=== mig make --empty (1.3.0, second snippet) ==="
${MIG} make fill-customer-notes --empty
NOTES_FILE="$(ls -t migrations/*fill-customer-notes.migql.yaml | head -1)"
cat > "${NOTES_FILE}" << 'NOTES'
# yaml-language-server: $schema=../.migace/schemas/migql.schema.json
migration: fill-customer-notes
uid: 01MB1EFTFEV8TW2RFZB3Q6HWAQ
doc: Gives every customer that exists a first note, from the loyalty level it has

parts:
  - fill-notes:
      doc: Writes customer.notes for the customers that exist, 5000 at a time, each portion committed on its own. After a failure the next run continues with the customers that are left.
      do: |
        update customer
        set notes = case loyalty_level
                      when 'GOLD'   then 'A customer of the shop since long'
                      when 'SILVER' then 'A customer of some standing'
                      else 'A customer of the shop'
                    end
        where notes is null
      batch: 5000 by id
      verify-after:
        - all: customer.notes is not null

testdata:
  - table: customer
    fill: all
    row: { loyalty_level: 'GOLD' }
  - table: customer
    fill: required
    row: { loyalty_level: 'BRONZE' }
NOTES
# The name of the snippet is the file's, with the minute mig make ran in; read it back and put it
# into the file, because the name decides the order the snippets run in.
NAME="$(basename "${NOTES_FILE}" .migql.yaml)"
sed -i "s/^migration: fill-customer-notes$/migration: ${NAME}/" "${NOTES_FILE}"

echo "=== mig test (1.3.0) ==="
${MIG} test
echo "=== mig release 1.3.0 ==="
${MIG} release 1.3.0
keep_release 1.3.0

# ── 2. Rolling upgrades on, with the one release that exists ──────────────────────────────────
echo "=== mig ha enable ==="
${MIG} ha enable --name bookshop --relevant 1.3.0 --yes

# ── 3. 1.4.0: two snippets ───────────────────────────────────────────────────────────────────
# (a) the data work, made FIRST because it must run FIRST. The snippets of a release run in the
#     order of their names and `mig make` names them by the minute it ran in (snippets.md: "They run
#     in the order of their names, so the time stamp decides"). The rows of a shop that grew old may
#     carry an order_item with no price — the seed writes one every 997th row, "a few free items"
#     (seed.mjs) — and the check of (b) refuses such a row. So the fill has to run before the check,
#     and it is therefore the earlier snippet by the minute it was made in.
echo "=== mig make --empty (1.4.0, first snippet: the data work) ==="
${MIG} make fill-order-item-price --empty
OI_FILE="$(ls -t migrations/*fill-order-item-price.migql.yaml | head -1)"
cat > "${OI_FILE}" << 'OIEOF'
# yaml-language-server: $schema=../.migace/schemas/migql.schema.json
migration: fill-order-item-price
uid: 01MB1EGJNP7YQZK4M2V8X3R6T9
doc: Gives every item that exists the price of the book it names

parts:
  - fill-price-cents:
      doc: Writes order_item.price_cents for the items that exist from the price of the book they name, 5000 items at a time, each portion committed on its own. A check of a later snippet refuses a row that has no price, and the rows of a shop that grew old may have some. After a failure the next run continues with the items that are left.
      do: |
        update order_item i
        set price_cents = (select b.price_cents from book b where b.id = i.book_id)
        where i.price_cents is null or i.price_cents <= 0
      batch: 5000 by id
      verify-after:
        - all: order_item.price_cents is not null

testdata:
  - table: order_item
    fill: all
    row: { price_cents: 500 }
OIEOF
NAME="$(basename "${OI_FILE}" .migql.yaml)"
sed -i "s/^migration: fill-order-item-price$/migration: ${NAME}/" "${OI_FILE}"

# (b) the schema change: a check on a table that already holds rows — order_item, a million rows on
#     the grown variant. The check is written in schema/, as a rule of the table, and `mig make`
#     turns it into the action `constraint-add-check`, which checks the rows that are there without
#     a lock that stops the readers and the writers. This is the constraint the correction asked
#     for: one that has to check the rows that already exist.
cat >> schema/102-indexes.sql << 'CKEOF'

-- A row of order_item that has a price of zero or less is a row the shop cannot sell.
alter table order_item add constraint ck_order_item_price check (price_cents > 0);
CKEOF

echo "=== mig make (1.4.0, second snippet: the check on the million rows) ==="
${MIG} make --batch --no-llm
# The tool did NOT write `phase: finish` for the check it generated, although the docs say it does
# (zero-downtime.md: "mig make writes this line itself when it generates such a part"). Without the
# line the part is of the phase start, and the walk fails: an instance of the release before does
# not know the new check and a write of it may break. Add the line by hand. This is a finding.
OI_SNIPPET="$(ls -t migrations/*order-item.migql.yaml | head -1)"
grep -q "phase: finish" "${OI_SNIPPET}" || sed -i "/constraint-add-check:/i\\      phase: finish" "${OI_SNIPPET}"
# The release 1.3.0 may write a price of zero until the phase finish, so the rows are converted once more there, before the
# check. The proof asks for it since January 2027, and it is right.
python3 - "${OI_SNIPPET}" << 'PYEOF'
import sys
path = sys.argv[1]; text = open(path).read()
part = """  - price-once-more:
      doc: Gives the items a price that an instance of the older release wrote without one during the phase start.
      phase: finish
      do: |
        update order_item i
        set price_cents = (select b.price_cents from book b where b.id = i.book_id)
        where i.price_cents is null or i.price_cents <= 0

"""
open(path, 'w').write(text.replace("parts:\n", "parts:\n" + part, 1))
PYEOF

# Both files are in migrations/, and `mig make` gave the fill a minute one before the minute of the
# check, so the fill runs first and the check finds the rows right.
echo "  snippet order:"
ls migrations/*.migql.yaml | sed 's|.*/|    |'

echo "=== mig test (1.4.0) ==="
${MIG} test
echo "=== mig release 1.4.0 --ha-relevant ==="
${MIG} release 1.4.0 --ha-relevant
keep_release 1.4.0

# ── 4. 1.5.0: two snippets ───────────────────────────────────────────────────────────────────
# (a) a column with a default, so the old version can still insert rows, and an index on it.
sed -i "s/ship_by     date,/ship_by     date,\n  currency    varchar(3)  not null default 'EUR',/" schema/101-generated.sql
echo "create index ix_orders_currency on orders (currency);" >> schema/102-indexes.sql

echo "=== mig make (1.5.0, first snippet) ==="
${MIG} make --batch --no-llm

# (b) the second snippet: the part that takes longer than five seconds on the grown variant.
#     What the language accepts (statement-language.md): update … set … where …, no `from` join,
#     scalar subqueries over one table. What the grown database shows:
#       - a sum per order with a correlated subquery reads the million items for each of the
#         250 000 orders and does not finish in hours (the first version of this file had it;
#         Claude ended it after 48 minutes);
#       - an unconditional per-row update is one pass: a million rows in 6 s with the trigger of
#         the bookshop off (the seed leaves it on; with it on, every row write fires a 3 ms
#         trigger and a million rows would take an hour — the trigger is disabled for the run, as
#         in play 3, and the played line says so).
#     So the >5 s work is a per-row pass over the million items, in portions of 5000, each
#     committed on its own. Both parts are idempotent: a failed run does the same work again.
echo "=== mig make --empty (1.5.0, second snippet) ==="
${MIG} make recompute-order-totals --empty
TOT_FILE="$(ls -t migrations/*recompute-order-totals.migql.yaml | head -1)"
cat > "${TOT_FILE}" << 'TOTEOF'
# yaml-language-server: $schema=../.migace/schemas/migql.schema.json
migration: recompute-order-totals
uid: 01MB1EM435ZBBXVW2SYJKG26AK
doc: Writes the price of every item of the shop from the book it names, in portions

parts:
  - fill-cents:
      doc: Writes order_item.price_cents for every item that exists, from the price of the book the item names, 5000 items at a time, each portion committed on its own. The write is unconditional, so every row of the table is written; on the grown variant this is a pass over a million rows and takes longer than five seconds. After a failure the next run continues with the items that are left.
      do: |
        update order_item i
        set price_cents = (select b.price_cents from book b where b.id = i.book_id)
        where i.id > 0
      batch: 5000 by id
      verify-after:
        - all: order_item.price_cents is not null

testdata:
  - table: order_item
    fill: all
    row: { price_cents: 500 }
  - table: order_item
    fill: required
    row: { price_cents: 100 }
TOTEOF
NAME="$(basename "${TOT_FILE}" .migql.yaml)"
sed -i "s/^migration: recompute-order-totals$/migration: ${NAME}/" "${TOT_FILE}"

echo "=== mig test (1.5.0) ==="
${MIG} test
echo "=== mig release 1.5.0 --ha-relevant ==="
${MIG} release 1.5.0 --ha-relevant
keep_release 1.5.0

# ── The release files again ────────────────────────────────────────────────────────────────────
# `mig ha enable` and the later `mig release --ha-relevant` changed the release files after the
# first copies, so copy the release FILES again; the scripts and the fingerprints do not change,
# and each release keeps the script that was compiled for it.
echo "Copying the release files again (ha-relevant, digests)..."
for version in "${VERSIONS[@]}"; do
  cp "releases/${version}.yaml" "${RELEASES_DIR}/${version}/"
done

echo "=== releases2.sh done ==="
echo "Artifacts in:"
for version in "${VERSIONS[@]}"; do
  echo "${RELEASES_DIR}/${version}/: $(ls "${RELEASES_DIR}/${version}/" "${RELEASES_DIR}/${version}/migace/" 2>/dev/null | tr '\n' ' ')"
done