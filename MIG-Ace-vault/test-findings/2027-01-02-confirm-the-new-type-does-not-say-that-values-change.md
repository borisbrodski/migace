---
type: finding
date: 2027-01-02
commit: e11cb490 (product as of 9ff06c15)
spec: T10 (types)
severity: misleads
status: in a spec
---

# "Confirm the new type" says the same whether nothing happens or every value changes, and the page advises to delete it "if every value converts"

## What I did

28 changes of a type that look like a wider one, or like the same in another dress, each with `mig make`, the `todo` confirmed, `mig test`, and the upgrade of a row on PostgreSQL 18.

## What I saw

`mig make` asks in all 28. Nothing changes without a question, and that is the important half. But the question is one and the same:

```text
Confirm the new type of book.v, integer to numeric, or give the conversion behind the type, as "using <expression>"
Confirm the new type of book.v, real to numeric, or give the conversion behind the type, as "using <expression>"
```

The first changes nothing. The second changes nearly every value, and is proven:

| From, to | Before | After |
|---|---|---|
| `real` to `numeric` | 0.12345679 | 0.123457 |
| `double precision` to `numeric` | 0.12345678901234568 | 0.123456789012346 |
| `real` to `double precision` | 0.1 | 0.10000000149011612 |
| `bigint` to `double precision` | 9007199254740993 | 9007199254740992 |
| `integer` to `real` | 16777217 | 16777216 |
| `numeric(20,4)` to `double precision` | 1234567890123456.7891 | 1234567890123456.8 |
| `json` to `jsonb` | {"b": 1, "a": 1, "a": 2} | {"a": 2, "b": 1} |
| `time with time zone` to `time` | 12:00:00+05 | 12:00:00 |
| `inet` to `cidr` | 10.0.0.1/24 | 10.0.0.0/24 |
| `timestamp(6)` to `timestamp(3)` | 03:04:05.123456 | 03:04:05.123 |

The same holds for the types that hold less (`numeric(12,4)` to `numeric(12,2)` and others, `smaller-types.mjs`).

The page of the generated snippets says to this `todo`: "**Delete the `todo` line if every value converts**, or write the conversion behind the type first". Every value above converts. Who follows the page loses the digits.

## What I expected, and why

Half a sentence more where PostgreSQL rounds or drops something: "PostgreSQL keeps 6 digits of a `real` here". From `real` or `double precision` to `numeric` is the change of a team that wants to end its trouble with fractions of money, and it takes the digits away that it wanted to keep. And on the page: "if every value converts **and stays the same**".

## How often

Every time, for the pairs of the table. `mig make --batch` writes the question too, so nothing goes past it.

## The way out

Over the text every digit stays. Proven and right on the server, in MigQL and as native SQL, for the first three of the table:

```yaml
do: alter table book alter column v type numeric using cast(cast(v as text) as numeric)
```

The `todo` for these pairs could carry this line.

## The scenario as data

`MIG= RUNNER= node tests/field/values/wider-and-still-other.mjs`
