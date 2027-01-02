---
type: finding
date: 2027-01-02
commit: 72067b70 (product as of b5db15b)
spec: T9 (an idea of my own: rules as real tables have them)
severity: stops a developer
status: in a spec
---

# One table with a check on its text, and `mig make --batch` writes no snippet for any table

## What I did

Ten tables get a column each. One of them has a check, as many have:

```sql
create table customer (
  id bigint primary key,
  mail varchar(100) not null check (mail ~ '^[^@]+@[^@]+$'),
  phone varchar(20)                                -- new
);
```

`mig make --batch`, as a pipeline, a build without a console, or a coding agent runs it.

## What I expected, and why

*Commands* on `--batch`: "Ask no questions. Open decisions become `todo` entries." *Generated snippets*: "In a script, in CI, or with `--batch`, there is no one to ask. MIG-Ace then writes the snippet with a `todo` and tells you." So: ten snippets, and a `todo` at the test row of `customer`.

## What I saw

Code 2, and no file for any of the ten tables:

```text
mig make: a test row of customer (fill: all) does not pass the check customer_mail_check, ((mail)::text ~ '^[^@]+@[^@]+$'::text), and there is no value for mail. No file was written. Run mig make in a terminal to give the value.
```

The change itself, `add column phone`, is clear. What is open is one value of a made-up row.

- With `--rows` the baseline has a customer with a right address. `mig make` has the row before it and does not take the value from there.
- In a terminal it asks for the value, twice for this table, and goes on.

## How often

Every time a changed table has a check that the generated values do not pass. Of the rules of real tables that I tried, these are: a pattern, `like`, `upper(x) = x`, `a < b` over two dates, an array that is not empty, a state that belongs to a date, a hash by a pattern. `mig make` gets through by itself with a list of values, a range of numbers and `jsonb_typeof`.

With the snippet written by hand, and values in the test rows, each of them is proven. So there is a way, for one who knows the form of a snippet.

## What I think the cause is

The check of the test rows throws, where the other open decisions write a `todo`. A `todo` at the entry would do: "Give `mail` a value that passes customer_mail_check", with `row: { mail: ? }`. A value of a row of the baseline that passes would need no question at all.

## The scenario as data

`MIG= node tests/field/make/make-in-a-pipeline.mjs`, and `MIG= node tests/field/make/rules-of-real-tables.mjs` for 27 rules.
