---
type: finding
date: 2026-12-31
commit: d3cff79 (product as of c53057b)
spec: T7
severity: misleads
status: in a spec
---

# A longer `varchar` in a rolling upgrade: `start` sends the part to `finish`, `finish` sends it back to `start`

## What I did

`review.review_text` from `varchar(2000)` to `varchar(4000)` in `schema/`, in a copy of the bookshop with rolling upgrades. `mig make --batch --no-llm`, `mig test`, then what the message says, and `mig test` again.

## What I expected, and why

`zero-downtime.md`, below the table of the changes that are not safe in `start`, which has "Change the type or the length of a column": "**A change with no is still possible. It belongs in the finish phase**, when the old version is gone."

## What I saw

The part as `mig make` writes it, in `start`:

```text
  ✗ 20260202-0900-review, part review-widen-review-text: an application of the release 1.0.0 no longer works after this part
      type-changed: The column review.review_text has the type character varying(4000). It had the type character varying(2000).
    … A part that takes from them what they use belongs in the phase finish: add "phase: finish" to it.
```

With `phase: finish`:

```text
ha 1.0.0   start: the new version does not work yet         FAILED
  ✗ schema/ does not fit the database after the phase start, in the walk from the release 1.0.0
      type-changed, column review.review_text: The column review.review_text has the type character varying(2000). In schema/ it has the type character varying(4000).
    … What schema/ has must be there after start: a part that brings it is of the phase start.
```

Neither message says that the change is not possible in this way, nor what else to do. The answer stands further down on the page, in the section on renaming a column: "A change of a type is not an action of its own yet. Add a column of the new type, fill it, and drop the old one in a later release".

For a `varchar` that gets longer this is a lot of work for nothing: PostgreSQL changes only the catalog, every value the old version writes still fits, and it can read what it reads today. It is also one of the most ordinary changes of an entity, `@Column(length = 4000)`.

## How often

Every time.

## What I think the cause is

- The rule `type-changed` knows equal and not equal. A longer `varchar`, `varchar` to `text` and a wider `numeric` with the same scale take nothing from the older release, except that it may read a longer value than its own column allowed.
- The second message does not look whether the part that brings the type is one that the first message sends away.

## The scenario as data

```json
{ "project": "examples/bookshop", "ha": true, "change": "review.review_text varchar(2000) -> varchar(4000)", "then": ["mig make --batch --no-llm", "mig test", "phase: finish", "mig test"] }
```

**Met again on 8a5d3ab, 2027-01-02, in the year with Keycloak (T14):** `bigint` to `timestamptz`. In `start` the message says "belongs in the phase finish: add `phase: finish` to it", and there the other one says "a part that brings it is of the phase start". Both are right, and neither names the way that *Zero downtime* has at its end: a new column of the new type beside the old one, which goes a release later. One sentence at `type-changed` would end the circle.
