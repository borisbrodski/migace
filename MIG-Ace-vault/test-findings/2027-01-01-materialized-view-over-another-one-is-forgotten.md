---
type: finding
date: 2027-01-01
commit: 493834c (product as of 417b7e4)
spec: T14, Mastodon 4.2.29 to 4.3.23
severity: stops a developer
status: corrected
---

# A materialized view that is built on another one is dropped in the wrong order, or forgotten

## What I did

T14 with Mastodon. `global_follow_recommendations` reads from `account_summaries`, both are materialized. In 4.3 a type changes below them, and `mig make` drops and makes again what stands in the way.

The same in small: `book`, a materialized view over it, and a second one over the first. Once `book.title` gets longer, once the lower view itself changes.

## What I expected, and why

The upper one goes first and comes last. [Views, functions and triggers](https://migace.openbrod.org/docs/views-functions-triggers/) say that such an object "can be removed and created again at any time", and with two plain views everything is proven.

## What I saw

| | The title gets longer | The lower view changes |
|---|---|---|
| lower `a_long`, upper `b_best` | red: `a_long` is dropped first. `cannot drop materialized view a_long because other objects depend on it` | red, the same message: the upper one is in no part |
| lower `z_long`, upper `b_best` | red: dropped rightly, by the luck of the alphabet, and made again in the same order. `relation "z_long" does not exist` | red, the upper one is in no part |
| the same four with plain views | proven | proven |

`mig make` sees it in its own check and ends with code 1. What it does not say is which object depends. The way by hand: a part before all others that drops the upper view, the two others in the right order, and the upper view again at the end, with its indexes and its comment, copied from `schema/`. `drop … cascade` is refused in a native part.

## How often

Every time. No name makes both halves right, because the drops and the creates have the same order.

## What I think the cause is

The materialized views come out of the model in the order of their names, for the drop and for the create. PostgreSQL knows the dependency in `pg_depend`. The drop needs the reverse of the create, and a view over a view that goes has to go with it.

## The scenario as data

`node tests/field/make/view-over-view.mjs`

**Tried again on 90394fb, 2027-01-01:** right, all eight plays. And three levels, a change in the middle, the middle one goes, a diamond, a new one below an old one, and a lower one that becomes a table: indexes and comments come back, and the rows are there. `tests/field/make/hanging-views.mjs`. A plain view over a materialized one is a case of its own, [[2027-01-01-view-over-a-materialized-view-blocks-its-change]].
