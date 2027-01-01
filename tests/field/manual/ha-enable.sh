#!/usr/bin/env bash
# ha-enable.sh — Switching rolling upgrades on with one command: the promises below the example. MIG=<mig.mjs>
set -u; P=$(mktemp -d "${TMPDIR:-/tmp}/ha-enable-XXXXXX"); trap 'rm -rf "$P"' EXIT; U=01MB7XFQKTTZD3EZ1C9XAPVC5
q() { node "$MIG" "$@" > "$P/q" 2>&1 || { echo "mig $*:"; tail -4 "$P/q"; }; }; sum() { find . -type f | sort | xargs sha256sum | sha256sum | cut -c1-12; }
m() { local before; before=$(sum); echo "\$ mig $*"; node "$MIG" "$@" < /dev/null > "$P/out" 2>&1; local code=$?; grep -vE ' ok$|^$' "$P/out" | cut -c1-330 | head -"${N:-16}"; echo "  = $code, files $([ "$before" = "$(sum)" ] && echo untouched || echo changed)"; }
snippet() { printf 'migration: %s\nuid: %s\ndoc: A\n\nparts:\n%s\n\ntestdata:\n  - table: book\n    fill: all\n  - table: book\n    fill: required\n' "$1" "$U$2" "$3" > "migrations/$1.migql.yaml"; }; cols() { printf 'create table book (id bigint primary key%s);\n%s\n' "$1" "${2:-}" > schema/101.sql; }
project() { mkdir -p "$P/$1/migrations" "$P/$1/schema"; cd "$P/$1" || exit 1; printf '# the shop\ndialects: [ postgresql ] # one\n' > migace.yaml; cols ', old int, title varchar(9)'; q baseline 1.0.0 --no-llm; q release 1.0.0; cols ', title varchar(9)'; snippet 20260101-0900-a A '  - a:
      native:
        postgresql: alter table book drop column old'; q release 1.1.0; cols ', title varchar(9), n int'; snippet 20260201-0900-b B '  - b:
      do: alter table book add column n int'; q release 1.2.0; }
echo "### the oldest release cannot be walked: a part takes a column from it in start"; project a; N=30 m ha enable --name shop --relevant 1.0.0,1.1.0,1.2.0 --dry-run; echo "### no terminal and no --yes"; N=4 m ha enable --name shop --relevant 1.1.0,1.2.0; echo "### a wrong release, a wrong name, no name"; m ha enable --name shop --relevant 9.9 --yes; m ha enable --name 'a b' --relevant none --yes; m ha enable --relevant 1.2.0 --yes; echo "### for real"; N=30 m ha enable --name shop --relevant 1.1.0,1.2.0 --yes; cat migace.yaml; echo "### again"; m ha enable --name shop --relevant 1.2.0 --yes
echo; echo "### none is running"; project b; N=24 m ha enable --name shop --relevant none --yes
echo; echo "### no baseline of the dumps"; project c; mv baselines "$P/away"; m ha enable --name shop --relevant 1.2.0 --yes
echo; echo "### a release file of the older form"; project d; sed -i '/^objects:/,$d; /^digests:/,/^[a-z]*:/d' releases/1.1.0.yaml; m ha enable --name shop --relevant 1.1.0,1.2.0 --yes
echo; echo "### the working tree is not proven"; project e; cols ', title varchar(9), n int, m int'; m ha enable --name shop --relevant 1.2.0 --yes
