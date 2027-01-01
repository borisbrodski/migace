#!/usr/bin/env bash
# one-of-two.sh — a table has a check that forbids a row with every optional column empty ("email or phone"), and a later release changes the table. Is there a way through the proof?   MIG=<mig.mjs>
set -u; T="$(mktemp -d)"; trap 'rm -r "$T"' EXIT; n=0
project() { # name of the case, the check, the other columns
    n=$((n + 1)); mkdir -p "$T/$n/schema" "$T/$n/migrations"; cd "$T/$n" || exit 1; printf 'dialects: [ postgresql ]\nname: bookshop\n' > migace.yaml; local table="create table customer (id bigint primary key, email varchar(40), phone varchar(20), constraint ck_c check ($2));"
    echo "$table" > schema/101.sql; node "$MIG" baseline 1.0.0 --no-llm > out 2>&1 || cat out; node "$MIG" release 1.0.0 > /dev/null; echo "${table/, constraint/, note varchar(9), constraint}" > schema/101.sql; echo; echo "### $1"; }
snippet() { printf 'migration: 20270102-090%s-s%s\nuid: 01MB7XFQKTTZD3EZ1C9XAPVC5%s\ndoc: A change\n\nparts:\n%s\n\n' "$1" "$1" "$2" "$3" > "migrations/20270102-090$1-s$1.migql.yaml"; [ -n "${4:-}" ] && printf 'testdata:\n%s\n' "$4" >> "migrations/20270102-090$1-s$1.migql.yaml"; }
rows() { local each; for each in "$@"; do printf '  - table: customer\n    fill: %s\n' "${each%% *}"; case "$each" in *' '*) printf '    row: { %s }\n' "${each#* }" ;; esac; done; }
proof() { node "$MIG" test | grep -E '✗|never|Proven|Not proven|ERROR|error:' | cut -c1-260; }
add='  - add-note:
      do: alter table customer add column note varchar(9)'; or='email is not null or phone is not null'; xor='num_nonnulls(email, phone) = 1'
project 'email or phone, a row without phone' "$or"; snippet 0 B "$add" "$(rows all "required email: 'x'")"; proof
project 'email or phone, one row without phone and one without email' "$or"; snippet 0 B "$add" "$(rows all "required email: 'x'" "required phone: '1'")"; proof
project 'either email or phone, never both' "$xor"; snippet 0 B "$add" "$(rows 'all phone: null' 'all email: null' "required email: 'x'" "required phone: '1'")"; proof
for check in "$or" "$xor"; do project "mig make --batch, $check" "$check"; node "$MIG" make --batch --no-llm 2>&1 | tail -1 | cut -c1-300; done
project "mig make at a terminal, the question is answered with 'x'" "$or"; (sleep 8; printf "'x'\r"; sleep 4; printf "'y'\r"; sleep 10) | timeout 60 script -qec "node $MIG make --no-llm" /dev/null 2>&1 | sed 's/\x1b\[[0-9]*[A-Z]//g' | tail -4 | cut -c1-260; sed -n '/^testdata/,$p' migrations/*.yaml; proof
project 'the detour: without the check in one snippet, the rows cleared and the check again in a second one' "$or"; snippet 0 B "  - drop-check:
      do: alter table customer drop constraint ck_c

$add" "$(rows all required)"; snippet 1 C "  - clear:
      do: update customer set email = '-' where email is null and phone is null

  - check-again:
      constraint-add-check:
        name: ck_c
        table: customer
        check: $or"; proof
