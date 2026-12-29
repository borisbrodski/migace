#!/usr/bin/env bash
# releases.sh — T1 item 3: builds releases 1.3.0, 1.4.0 and 1.5.0 of the bookshop line, one at a
# time, so every release carries its own snippets and its own fingerprint.
#
# The order follows the docs (releases-and-branches.md, switching-rolling-upgrades.md):
#   1. the snippets of 1.3.0 + schema/, then   mig release 1.3.0
#   2. mig ha enable --name bookshop --relevant 1.3.0 --yes   (only the releases that exist)
#   3. the snippets of 1.4.0 + schema/, then   mig release 1.4.0 --ha-relevant
#   4. the snippets of 1.5.0 + schema/, then   mig release 1.5.0 --ha-relevant
# `mig release` takes --ha-relevant only once ha.enabled is set, and `mig ha enable` reads the
# release files — so 1.3.0 comes first, and each later release is written after its own snippets
# are in. Each `mig release` also runs the proof (mig test), which compares schema/ to the script;
# that is why schema/ grows with the snippets, in the same step.
#
# Artifacts: <version>.yaml plus the build/migace/ of that release — copied right after each
# release is built, because build/migace is overwritten by the next one — to
# /workspace/releases/bookshop/<version>/.
# Run from anywhere: bash tests/field/ground/releases.sh   (about a minute; the mig commands need
# no PostgreSQL server — the proof runs in PGlite).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
SCRATCH_DIR="/workspace/scratch/bookshop-line"
RELEASES_DIR="/workspace/releases/bookshop"
MIG="node ${REPO_ROOT}/cli/bin/mig.mjs"
VERSIONS=(1.3.0 1.4.0 1.5.0)

echo "=== releases.sh start ==="

# The bookshop line in a scratch folder, without the build of the repository.
echo "Copying bookshop to ${SCRATCH_DIR} (without build/)..."
mkdir -p "$(dirname "${SCRATCH_DIR}")"
rm -rf "${SCRATCH_DIR}"
cp -a "${REPO_ROOT}/examples/bookshop" "${SCRATCH_DIR}"
rm -rf "${SCRATCH_DIR}/build"
cd "${SCRATCH_DIR}"

# ── 1.3.0 ─────────────────────────────────────────────────────────────────────────────────────
# A nullable column and an index on it: two snippets, two uids.
cat > migrations/20261201-1000-customer-notes.migql.yaml << 'EOF'
migration: 20261201-1000-customer-notes
uid: 01JN3K5P7R9T1V3X5Z7B9D2F4H
doc: Every customer gets a notes column, nullable

parts:
  - add-notes:
      doc: Adds the column notes to customer, nullable.
      do: alter table customer add column notes varchar(500)

  - notes-index:
      doc: Index on notes for lookup.
      do: create index ix_customer_notes on customer (notes)

testdata:
  - table: customer
    fill: all
    row: { notes: 'A test note' }
EOF

sed -i 's/  loyalty_level varchar(10)   not null,/  loyalty_level varchar(10)   not null,\n  notes          varchar(500),/' schema/101-generated.sql
echo "create index ix_customer_notes on customer (notes);" >> schema/102-indexes.sql

# ── The artifacts of a release ────────────────────────────────────────────────────────────────
# `mig release` writes the release file but builds no script; `mig compile` does that, into
# build/migace/, which the next release overwrites. So each release is compiled and kept right
# after it is written. The release file is copied again at the end: `mig ha enable` and
# `mig release --ha-relevant` write into it after the first copy.
#
# The release file carries `date:` (the day `mig release` ran) and no option to fix it
# (`mig release --help` has none, and `cli/src/release-command.ts` takes the day from
# `sources.now()`), so two runs on different days differ in that line alone. Compare the
# scripts and the fingerprints, not the dates.
keep_release() {
  ${MIG} compile > /dev/null
  mkdir -p "${RELEASES_DIR}/$1"
  cp "releases/$1.yaml" "${RELEASES_DIR}/$1/"
  cp -r build/migace "${RELEASES_DIR}/$1/"
}

echo "=== mig release 1.3.0 ==="
${MIG} release 1.3.0
keep_release 1.3.0

# ── 2. Rolling upgrades on, with the one release that exists ──────────────────────────────────
# Writes ha.enabled and the HA baseline; --relevant names the release of which instances can
# still be running. The proof runs in a copy of the project, with three walks it can make now.
echo "=== mig ha enable ==="
${MIG} ha enable --name bookshop --relevant 1.3.0 --yes

# ── 3. 1.4.0 ─────────────────────────────────────────────────────────────────────────────────
# A new table. The foreign keys carry Hibernate's spelling, which is what the proof expects.
cat > migrations/20261208-1000-wishlist-table.migql.yaml << 'EOF'
migration: 20261208-1000-wishlist-table
uid: 01JN4L6Q8S0U2W4Y6A8C0E2G4K
doc: Customers can save books to a wishlist

parts:
  - create-table:
      doc: Creates the wishlist table, with Hibernate's spelling of the foreign keys.
      do: |
        create table wishlist (
          id          bigint   not null,
          customer_id bigint   not null,
          book_id     bigint   not null,
          added_at    timestamp not null,
          primary key (id),
          constraint wishlist_customer_id_fkey foreign key (customer_id) references customer,
          constraint wishlist_book_id_fkey foreign key (book_id) references book
        )

testdata:
  - table: wishlist
    fill: all
    row: { added_at: '2026-12-08 10:00:00' }
EOF

cat >> schema/101-generated.sql << 'WISHLISTEOF'

create table wishlist (
  id          bigint        not null,
  customer_id bigint        not null,
  book_id     bigint        not null,
  added_at    timestamp     not null,
  primary key (id),
  constraint wishlist_customer_id_fkey foreign key (customer_id) references customer,
  constraint wishlist_book_id_fkey foreign key (book_id) references book
);
WISHLISTEOF

echo "=== mig release 1.4.0 --ha-relevant ==="
${MIG} release 1.4.0 --ha-relevant
keep_release 1.4.0

# ── 4. 1.5.0 ─────────────────────────────────────────────────────────────────────────────────
# A column with a default, so the old version can still insert rows, and an index on it.
cat > migrations/20261215-1000-orders-currency.migql.yaml << 'EOF'
migration: 20261215-1000-orders-currency
uid: 01JN5M7R9T1V3X5Z7B9D2F4H6J
doc: Orders carry the currency of their prices

parts:
  - add-currency:
      doc: Adds the column currency to orders, with a default, so the old version can still insert rows.
      do: alter table orders add column currency varchar(3) not null default 'EUR'

  - currency-index:
      doc: Index on currency for reporting by currency.
      do: create index ix_orders_currency on orders (currency)

testdata:
  - table: orders
    fill: required
EOF

sed -i "s/ship_by     date,/ship_by     date,\n  currency    varchar(3)  not null default 'EUR',/" schema/101-generated.sql
echo "create index ix_orders_currency on orders (currency);" >> schema/102-indexes.sql

echo "=== mig release 1.5.0 --ha-relevant ==="
${MIG} release 1.5.0 --ha-relevant
keep_release 1.5.0

# ── The release files again ────────────────────────────────────────────────────────────────────
# `mig ha enable` and the later `mig release --ha-relevant` changed the release files after the
# first copies, so copy them again; the scripts and fingerprints do not change.
echo "Copying the release files again (ha-relevant, digests)..."
for version in "${VERSIONS[@]}"; do
  cp "releases/${version}.yaml" "${RELEASES_DIR}/${version}/"
done

echo "=== releases.sh done ==="
echo "Artifacts in:"
for version in "${VERSIONS[@]}"; do
  echo "${RELEASES_DIR}/${version}/: $(ls "${RELEASES_DIR}/${version}/" "${RELEASES_DIR}/${version}/migace/" 2>/dev/null | tr '\n' ' ')"
done