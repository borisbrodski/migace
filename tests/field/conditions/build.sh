#!/usr/bin/env bash
# build.sh — two releases of the bookshop whose parts have conditions, for decided-once.mjs (M7.28, AC-08 to AC-10).
#
#   build.sh <folder>       writes <folder>/plain/{1.2.1,9.0.0,9.1.0} and <folder>/ha/{8.0.0,9.0.0,9.1.0}
set -euo pipefail
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"; TO="$1"; mkdir -p "$TO"; TO="$(cd "$TO" && pwd)"
mig() { node "${MIG:-$REPO/cli/bin/mig.mjs}" "$@"; }
keep() { mkdir -p "$TO/$KIND/$1"; mig compile --output "$TO/$KIND/$1/migration-script-pg.sql" >/dev/null; }
for KIND in plain ha; do
    work="$TO/project-$KIND"; [ ! -e "$work" ] || { echo "$work exists already" >&2; exit 2; }
    cp -r "$REPO/examples/bookshop" "$work"; cd "$work"; relevant=(); finish=''
    if [ $KIND = ha ]; then
        sed -i -E 's/^(fingerprint: .*)$/\1\nha-relevant: false/' releases/*
        printf 'dialects: [postgresql]\nname: bookshop\nha:\n  enabled: true\n' > migace.yaml; relevant=(--ha-relevant); finish=$'\n      phase: finish'
        mig release 8.0.0 --ha-relevant >/dev/null; printf 'dialects: [postgresql]\nname: bookshop\nha:\n  enabled: true\n  baseline: 8.0.0\n' > migace.yaml; keep 8.0.0
    else keep 1.2.1; fi
    cat > migrations/20270111-0900-late-repair.migql.yaml <<Y
migration: 20270111-0900-late-repair
uid: 01KE0000000000000000000001
doc: Repairs the stock of books where it is below zero

parts:
  - raise:
      doc: Sets a stock below zero to zero. Runs only where there is one.
      when: exists (select 1 from book where stock < 0)
      do: update book set stock = 0 where stock < 0
  - tell:
      doc: Marks the first book where the part raise ran.
      when: ran late-repair.raise
      do: update book set author = 'repaired' where id = 1
  - close:
      doc: Gives a book without a price one. Runs only where there is one.$finish
      when: exists (select 1 from book where price_cents = 0)
      do: update book set price_cents = 1 where price_cents = 0
Y
    mig release 9.0.0 "${relevant[@]}" >/dev/null; keep 9.0.0
    cat > migrations/20270118-0900-next.migql.yaml <<'Y'
migration: 20270118-0900-next
uid: 01KE0000000000000000000002
doc: A part of the next release

parts:
  - nothing:
      doc: Changes no value.
      do: update book set title = title where id = 1
Y
    mig release 9.1.0 "${relevant[@]}" >/dev/null; keep 9.1.0
done
ls "$TO"/*/
