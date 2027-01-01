#!/usr/bin/env bash
# proof.sh — The proof loop, section by section: the three failures, rows that a baseline cannot make, the newest release as a start, a release that failed, the signs of a baseline that is not settled. MIG=<mig.mjs>
set -u; P=$(mktemp -d "${TMPDIR:-/tmp}/proof-XXXXXX"); trap 'rm -rf "$P"' EXIT; cd "$P" || exit 1; n=0
m() { echo "\$ mig $*"; node "$MIG" "$@" > "$P/out" 2>&1; local code=$?; grep -vE '^$|^warning: the schemas|An LLM could' "$P/out" | cut -c1-300 | { if [ -n "${ALL:-}" ]; then cat; else grep -v ' ok$'; fi; } | head -"${N:-9}"; echo "  = $code"; }
new() { echo; echo "### $*"; n=$((n + 1)); mkdir -p "$P/$n/migrations" "$P/$n/schema"; cd "$P/$n" || exit 1; printf 'dialects: [ postgresql ]\nname: bookshop\n' > migace.yaml; }; U=01MB7XFQKTTZD3EZ1C9XAPVC5
snippet() { printf 'migration: %s\nuid: %s\ndoc: A\n\n%s\n' "$1" "$U$2" "$3" > "migrations/$1.migql.yaml"; }; rows() { printf '\ntestdata:\n'; for t in "$@"; do printf '  - table: %s\n    fill: all\n  - table: %s\n    fill: required\n' "$t" "$t"; done; }
B='create table book (id bigint primary key, title varchar(100)'; base() { echo "$1" > schema/101.sql; N=2 m baseline 1.0.0 --no-llm > /dev/null; node "$MIG" release 1.0.0 > /dev/null 2>&1; }
new "a statement fails on data"; base "$B);"; echo "$B, level varchar(10) not null);" > schema/101.sql; snippet 20270102-0900-a A "parts:
  - add:
      do: alter table book add column level varchar(10)
  - make-mandatory:
      do: alter table book alter column level set not null
$(rows book)"; m test
new "the result differs"; base "$B);"; echo "$B, level varchar(20));" > schema/101.sql; snippet 20270102-0900-a A "parts:
  - add:
      do: alter table book add column level varchar(10)
$(rows book)"; m test
new "something is missing"; base "$B);"; echo "$B, isbn varchar(17));" > schema/101.sql; m test
new "rows that a baseline cannot make"; echo "create table room (id bigint primary key, code varchar(20) not null constraint room_code_check check (code = upper(code)), place varchar(10) not null check (place in ('HALL','CELLAR')), stars int not null check (stars between 3 and 5)); create table seat (id bigint primary key, room_id bigint not null references room (id), nr int);" > schema/101.sql; m baseline 1.0.0 --no-llm
printf "testdata:\n  - table: room\n    as: hall\n    fill: all\n    row: { code: 'HALL' }\n" > rows.yaml; m baseline 1.0.0 --replace --rows rows.yaml --no-llm; printf "testdata:\n  - table: room\n    fill: all\n    row: { code: 'hall' }\n" > rows.yaml; m baseline 1.0.0 --replace --rows rows.yaml --no-llm
new "the newest release is a start too: a view that the baseline does not know"; base "$B, cents int);"; printf '%s, cents int);\ncreate function total() returns bigint language sql begin atomic select sum(cents) from book; end;\n' "$B" > schema/101.sql; m test; N=1 m release 1.1.0; printf '%s, cents bigint);\ncreate function total() returns bigint language sql begin atomic select sum(cents) from book; end;\n' "$B" > schema/101.sql; snippet 20270102-0900-a A "parts:
  - widen:
      do: alter table book alter column cents type bigint
$(rows book)"; ALL=1 N=30 m test
new "a release that failed on rows the proof did not know"; base "$B);"; echo "$B, copies int not null);" > schema/101.sql; snippet 20270102-0900-a A "parts:
  - add:
      do: alter table book add column copies int
  - fill-copies:
      do: update book set copies = 1 where title is not null
  - mandatory:
      do: alter table book alter column copies set not null
$(rows book)"; m test; N=1 m release 1.1.0; sed -i "s/^doc: A/doc: A\nchanged: Books without a title too/; s/ where title is not null/ where copies is null/" migrations/20270102-0900-a.migql.yaml; ALL=1 N=40 m test
new "not settled: a condition that was false, a repair behind the baseline, a changed part"; base "$B);"; snippet 20270102-0900-a A "parts:
  - maybe:
      when: exists (select 1 from book where id = 4711)
      do: update book set title = '-' where id = 4711
  - always:
      do: update book set title = 'x' where title is null
$(rows book)"; m test; N=1 m release 1.1.0; m baseline 1.1.0 --release 1.1.0; m baseline 1.1.0 --release 1.1.0 --accept-unsettled
snippet 20270103-0900-b B "parts:
  - again:
      when: ran a.always from 1.1.0
      do: update book set title = 'y' where title = 'x'
$(rows book)"; m test; N=1 m release 1.2.0; m archive --dry-run; m archive
new "--dump and --from"; base "$B);"; m test --dump dumps; ls dumps; m test --from 2.0.0; m baseline 1.0.0 --no-llm
