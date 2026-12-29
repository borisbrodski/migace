#!/usr/bin/env bash
# releases.sh — T1 item 3: builds releases 1.3.0, 1.4.0 and 1.5.0 of a copy of the bookshop,
# one at a time, so every release carries its own snippets and its own fingerprint.
#
# The shape follows the docs (releases-and-branches.md, switching-rolling-upgrades.md) and the
# next-session note: every release gets two snippets that `mig make` writes after a change of
# schema/, each release is proven with `mig test`, and the release file is written with
# `mig release`. `mig make` is asked with --batch --no-llm: no terminal, no LLM endpoint, so the
# names come from the tool itself and nothing is asked of anyone.
#
# The order within one release:
#   1. change schema/ (a column, an index — the change a Hibernate entity would bring)
#   2. mig make --batch --no-llm     writes the snippet for the change
#   3. mig test                     proves it: baseline, release path, install on empty
#   4. mig release <version>        writes the release file and its fingerprint
#   5. mig compile                  writes the migration script (release does not prove)
# and the artifacts are kept right after, because build/migace is overwritten by the next
# release: <version>.yaml plus build/migace/ into /workspace/releases/bookshop/<version>/.
#
# Between releases: `mig ha enable --name bookshop --relevant 1.3.0 --yes` switches rolling
# upgrades on, after the first release exists and before the second one is written; every later
# release is then written with --ha-relevant, as the manual says (mig release takes the option
# only once ha.enabled is set, and mig ha enable reads the release files that exist).
#
# Two runs on the same day give the same snippets, the same scripts and the same parts; the
# fingerprint still differs, because `mig make` names the snippet after the minute it ran in and
# writes a new uid into it, and the fingerprint is over the snippets. Compare the migration
# scripts (build/migace/migration-script-pg.sql) and the parts, not the fingerprints, when you
# check that a re-run built the same thing.
#
# Run from anywhere: bash tests/field/ground/releases.sh   (a few minutes; every mig command runs
# in PGlite, no PostgreSQL server is needed — the proof starts no server.)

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

# ── The artifacts of a release ────────────────────────────────────────────────────────────────
# `mig release` writes the release file but builds no script; `mig compile` does that, into
# build/migace/, which the next release overwrites. So each release is compiled and kept right
# after it is proven and written. The release file is copied again at the end: `mig ha enable`
# and `mig release --ha-relevant` write into it after the first copy.
keep_release() {
  ${MIG} compile > /dev/null
  mkdir -p "${RELEASES_DIR}/$1"
  cp "releases/$1.yaml" "${RELEASES_DIR}/$1/"
  cp -r build/migace "${RELEASES_DIR}/$1/"
}

# ── 1.3.0 ─────────────────────────────────────────────────────────────────────────────────────
# A nullable column and an index on it: the change a new Hibernate field brings. mig make writes
# the snippet for it; the proof and the release follow.
sed -i 's/  loyalty_level varchar(10)   not null,/  loyalty_level varchar(10)   not null,\n  notes          varchar(500),/' schema/101-generated.sql
echo "create index ix_customer_notes on customer (notes);" >> schema/102-indexes.sql

echo "=== mig make (1.3.0) ==="
${MIG} make --batch --no-llm
echo "=== mig test (1.3.0) ==="
${MIG} test
echo "=== mig release 1.3.0 ==="
${MIG} release 1.3.0
keep_release 1.3.0

# ── 2. Rolling upgrades on, with the one release that exists ──────────────────────────────────
# Writes ha.enabled and the HA baseline; --relevant names the release of which instances can
# still be running. The proof runs in a copy of the project, with the walks it can make now.
echo "=== mig ha enable ==="
${MIG} ha enable --name bookshop --relevant 1.3.0 --yes

# ── 3. 1.4.0 ─────────────────────────────────────────────────────────────────────────────────
# A new table. The foreign keys carry Hibernate's spelling, which is what the proof expects.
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

echo "=== mig make (1.4.0) ==="
${MIG} make --batch --no-llm
echo "=== mig test (1.4.0) ==="
${MIG} test
echo "=== mig release 1.4.0 --ha-relevant ==="
${MIG} release 1.4.0 --ha-relevant
keep_release 1.4.0

# ── 4. 1.5.0 ─────────────────────────────────────────────────────────────────────────────────
# A column with a default, so the old version can still insert rows, and an index on it.
sed -i "s/ship_by     date,/ship_by     date,\n  currency    varchar(3)  not null default 'EUR',/" schema/101-generated.sql
echo "create index ix_orders_currency on orders (currency);" >> schema/102-indexes.sql

echo "=== mig make (1.5.0) ==="
${MIG} make --batch --no-llm
echo "=== mig test (1.5.0) ==="
${MIG} test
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