---
type: finding
date: 2027-01-01
commit: 22c694d
spec: T10, pairs of changes
severity: misleads
status: corrected
---

# A field gets another name and a new field takes the old one: every value ends up under the wrong field, and that is proven

## What I did

`Customer.note`, which the staff writes, becomes `internalNote`. A new field `note` comes in the same commit, for a text that the customer sees.

```sql
-- 1.0.0
create table customer (id bigint primary key, name varchar(255) not null, note varchar(255));
-- 1.1.0
create table customer (id bigint primary key, name varchar(255) not null, internal_note varchar(255), note varchar(255));
```

## What I expected, and why

I did not expect that `mig make` guesses it: in the schema only a column was added, and nothing tells the two cases apart. I expected that a page says so, next to the sentence that a field with another name is asked about.

## What I saw

One part, `add column internal_note`, no `todo`, "Proven". In the application:

```text
Customer.internalNote, written by the old version: 211 times, such as "it's4" is read as null
```

No value is lost. They are all in `note`, which the new version takes for the text that the customer sees.

## How often

Every time. The same holds for two fields of one type that change their names with each other: the schema is the same then, and `mig make` finds nothing at all. I did not play that one; it follows from there being no difference.

## What I think the cause is

`mig make` compares two schemas, and the meaning of a column is not in them. So this is a limit and no mistake. *Generated snippets* lists what is asked about, and a reader may take from it that every renamed field is. One sentence would do: where a new field takes the old name in the same release, write the rename by hand, or do it in two releases.

## The scenario as data

`WAY=plain node tests/field/first-hour/year.mjs pair-renamed-and-name-used-again`
