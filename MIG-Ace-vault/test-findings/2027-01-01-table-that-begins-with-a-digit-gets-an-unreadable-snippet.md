---
type: finding
date: 2027-01-01
commit: a455563 (product as of a455563)
spec: T5
severity: stops a developer
status: corrected
---

# A table whose name begins with a digit gets a snippet that MigQL cannot read

## What I did

An entity with `@Table(name = "\"2fa_token\"")`, in `schema/`: `create table "2fa_token" (id bigint not null, primary key (id));`. Then `mig make` and `mig test`.

## What I expected, and why

"Then it writes snippets for every difference", and `mig make` says at its end: Run "mig test" to prove the new snippets with data. Names with spaces, apostrophes, dots, Cyrillic letters and SQL words in the same play all work.

## What I saw

```text
migrations/20270101-0537-2fa-token.migql.yaml:7:3: error: The part "undefined" has no operation. Add one of: do, insert, upsert, native, stop, or an action such as column-set-not-null.
migrations/20270101-0537-2fa-token.migql.yaml:7:4: error: Expected a name, but the block ends here.
migrations/20270101-0537-2fa-token.migql.yaml:7:5: error: Expected a key followed by a colon.
```

Line 7 is `- 2fa-token-create-table:`. The name of a part may not begin with a digit, `mig make` derives it from the table, and none of the three messages says that the digit is the matter. Who finds it out has to rename every part by hand, in every later snippet of this table too.

## How often

Every time.

## The scenario as data

`node tests/field/odd/odd.mjs 'begins with a digit'`

**Tried again on c956427, 2027-01-01:** corrected. A table `2fa_token` with a column `1st`, a foreign key and an index `9ix`, a sequence `3seq`, an enum `4kind`, a column `2nd` that becomes `3rd`: the parts are called `the-2fa-token-…`, all proven.
