---
type: finding
date: 2027-01-01
commit: a455563 (product as of a455563)
spec: T5
severity: rough
status: corrected
---

# `mig make` writes a snippet for a name with a double quote, which MigQL does not know

## What I did

`create table "a""b" (id bigint not null, primary key (id));` comes into `schema/`. `mig make`, `mig test`.

## What I expected, and why

That `mig make` says what MigQL says for a statement: "A double quote inside a name is not supported. Choose a name without it." Before it writes files, and best already at `mig baseline`.

## What I saw

`mig make` writes the files and ends well. `mig test` then finds 4 to 30 errors in them, and for a table without a foreign key only these, which lead elsewhere:

```text
migrations/20270101-0537-a-b.migql.yaml:17:3: error: A testdata entry needs "table": the table of the row.
migrations/20270101-0537-a-b.migql.yaml:17:12: error: YAML reads a value that starts with " differently. Use a literal block: write | after the key and the value on the lines below it.
```

The same happens for names with `{`, a comma and `#` together (`"{fk_book, #1}"` inside `{ name: … }`), where MigQL has no objection to the name. Nobody should have such names; the message is the point.

## How often

Every time.

## The scenario as data

`node tests/field/odd/odd.mjs 'double quote' 'with braces, a comma'`
