---
type: finding
date: 2027-01-01
commit: 136975e
spec: M7.41-AC-03
severity: stops a developer
status: in a spec
---

# A fill factor of an index makes the proof red now, and the manual says that storage settings are not compared

## What I did

An index with a storage setting comes into `schema/`. `mig make`, `mig test`.

```sql
create index i on t (n) with (fillfactor = 70);
```

## What I expected, and why

*The desired schema* has "Tablespaces and storage settings" in the column "Not compared", and below the table: "The right-hand column lists things an administrator may tune in production. Changing them does not make the schema 'wrong'." So as it was with 8cfdb90: proven, and the setting is missing in an upgraded database.

## What I saw

`mig make` writes `create index concurrently i on t (n)`, without the setting, and then:

```text
✗ A and B differ
  different   index t.i: definition: expected USING btree (…) WITH (fillfactor='70'), actual USING btree (…)
```

| In `schema/` | 8cfdb90 | 136975e |
|---|---|---|
| an index with `fillfactor`, new or changed | proven, and the setting is lost | **red** |
| `gin … with (fastupdate = off)` | proven, and lost | **red** |
| `brin … with (pages_per_range = 32)` | proven, and lost | **red** |
| a unique constraint with `fillfactor` | proven, and lost | proven, and lost |
| a table with `fillfactor`, or with settings of its autovacuum | proven, and lost | proven, and lost |

The way through is to write the statement with its `with (…)` as native SQL.

I do not know which of the two is meant. That the proof sees it is better than that the setting is lost without a word. Then the line in the table of the page is wrong for indexes, the constraint and the table should be seen too, and `mig make` should write what it has read, `pages_per_range` above all, which decides what a `brin` index is good for.

## How often

Every time; 3 of 3 kinds of index, new, changed, and changed beside a rename. Taken away it is right.

## The scenario as data

`MIG= RUNNER= node tests/field/make/options.mjs "fill factor"`
