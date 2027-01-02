---
type: finding
date: 2027-01-01
commit: eab04e0
spec: T14, retry of 2027-01-01-schema-file-of-pg-dump-stops-at-restrict
severity: rough
status: in a spec
---

# The line `\restrict` is left out inside a text as well, and the value is another one, without a word

## What I did

`schema/` has a row whose text has a line that begins with `\restrict`, such as a page of help about loading a dump:

```sql
insert into t values (1, 'How to load a dump:
\restrict abc
then the rows');
```

## What I expected, and why

The text as it stands. `pg_dump` writes the two commands outside of every statement.

## What I saw

In the baseline, and so in every new installation:

```text
How to load a dump:

then the rows
```

`mig baseline` and `mig test` say nothing. In the body of a function it is the same. Another line with a backslash, `\other line`, stays.

## How often

Every time; and such a text will be rare. I report it because it changes a value silently. The commands of `pg_dump` have the same long word behind them in both lines, and the first stands before the first statement.
