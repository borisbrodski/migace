---
type: finding
date: 2026-12-31
commit: 0ae3e54 (product as of 5874435)
spec: T7
severity: disturbs a running application
status: in a spec
---

# A new mandatory column in a rolling upgrade: "the new version works", and it fails at every row that the old one writes

## What I did

The most ordinary change of an entity, in a project with rolling upgrades:

```java
@Column(nullable = false) boolean done;     // or: @Version long version;
```

`mig make` writes three parts: add the column, fill it, make it mandatory. The proof sends the last one to `finish`, and asks there for the rows that the old version has written since. So the snippet that is proven is:

```yaml
- ticket-add-column-done:       do: alter table ticket add column done boolean
- ticket-fill-done:             do: update ticket set done = false where done is null
- ticket-fill-done-again:       phase: finish    # the same statement
- ticket-set-not-null-done:     phase: finish    # column-set-not-null
```

Then on PostgreSQL 18 with real applications (Hibernate 7.4.18): an instance of 1.0.0 writes a row every 60 ms, from before `start` until behind the first writes of 1.1.0. An instance of 1.1.0 starts after `start`, writes, and reads the table.

## What I expected, and why

`mig test` says of this snippet, in its walk: `start: the new version works`, and `Proven with 1 baseline and 1 walk of a rolling upgrade`.

## What I saw

The new version, at its first query of the table:

```text
java.lang.NullPointerException: Cannot invoke "java.lang.Boolean.booleanValue()" because "<parameter2>[...]" is null
```

The old version does not know the column, so its rows have it empty. The new version was built for a column that is never empty. One such row is enough for every list that holds it, and as long as an old pod serves requests, new ones come. `finish` cures it.

| The new mandatory column | The new version between the phases |
|---|---|
| `boolean done`, `long version` with `@Version` | fails at each query that reads a row of the old version |
| `String name`, `Instant changed` | goes on, with `null` where its code expects none |
| with a default in the entity (`@ColumnDefault("0")`) | fine: the database fills the rows of the old version |

## How often

Every time: `done` on PostgreSQL 18, `version` on 15 and 18.

## What I think the cause is

The proof asks what a **write** of each version meets. That the old version may write an empty value it knows: this is why the mandatory rule is sent to `finish`. The other half of the same fact, that the new version then **reads** the empty value, is asked nowhere, and the page's second table, "After the start phase: new version works?", has no row for it. It can be seen in the schemas alone: a column that is mandatory in `schema/` and may be empty after `start`, in a table that the old version writes.

**A way that works,** proven by `mig test` and played with both applications, 300 and 150 rows, no failure:

```yaml
- ticket-add-column-done:
    do: alter table ticket add column done boolean default false not null
- ticket-drop-default-done:
    phase: finish
    do: alter table ticket alter column done drop default
```

PostgreSQL adds such a column without touching the rows, so there is nothing to fill, and it is shorter than what `mig make` writes. With `ha.enabled`, `mig make` could write this wherever the answer to its question is a constant. Together with M7.34-AC-07 the author would have nothing to move.

## The scenario as data

`HA=1 node tests/field/first-hour/first-hour.mjs NewMandatory NewVersion`; the way that works: `DefaultBetween`, `NewDefault`.
