---
type: finding
date: 2027-01-01
commit: c956427
spec: T5
severity: stops a developer
status: corrected
---

# The comment on a new materialized view is not written, and `mig make` calls it its own defect

## What I did

While I retried [[2027-01-01-comment-on-a-column-of-a-view-stops-the-install]], a new materialized view with a comment came into `schema/`:

```sql
create table a (id bigint primary key);
-- next release
create materialized view mv as select id from a;
comment on materialized view mv is 'x';
```

## What I expected, and why

A release that is proven, as for a new view with `comment on view`.

## What I saw

```text
check      the new snippets reach schema/                   FAILED
  ✗ the new snippets leave 1 difference; this is a defect of MIG-Ace. Please report it. The files stay.
    different   materialized view mv: comment: expected x, actual nothing
```

and `mig test`: "Not proven".

## How often

Always for the comment on the materialized view itself, when the view is new. Proven are: a comment on one of its columns; the same view with its comment in the first baseline.

## What I think the cause is

Not looked at. `mig make` sees the comment, since its own check misses it afterwards.

## The scenario as data

The three statements above.

**Tried again on a3dfa99, 2027-01-01:** corrected (a44eed7). The comment has its part, the check of `mig make` is content, and the upgraded database has it. My sentence "Proven are: a comment on one of its columns" was wrong: the proof is green there, and the comment is missing after the upgrade. That is [[2027-01-01-comments-get-lost-in-an-upgrade-and-are-proven]].
