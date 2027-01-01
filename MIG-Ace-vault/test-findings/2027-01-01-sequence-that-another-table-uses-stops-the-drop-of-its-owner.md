---
type: finding
date: 2027-01-01
commit: 90394fb (product as of b8e28a2)
spec: tricky shapes around a bigserial that goes
severity: rough
status: corrected
---

# A table cannot go when another table takes its numbers from its bigserial

## What I did

`create table a (id bigserial primary key)` and `create table b (id bigint default nextval('a_id_seq') primary key)`. In the next release `a` is gone, and `schema/` has `create sequence a_id_seq` for `b`.

## What I expected, and why

That `mig make` keeps the sequence, as `schema/` says, or asks.

## What I saw

`mig make` writes `drop table a`, and its own check is red: `ERROR: cannot drop table a because other objects depend on it`. Which object, it does not say. With one part before it, `alter sequence a_id_seq owned by none`, everything is proven, and `b` goes on with the next number.

## How often

Every time. The shape is rare: two tables that share their numbers, which began as one.

## What I think the cause is

The model knows now who owns a sequence, since b8e28a2. That the sequence stays and its owner goes is the case in which it has to be let go first.

## The scenario as data

`node tests/field/make/hanging-views.mjs 'two tables take numbers'`

**Tried again on acdd7ed, 2027-01-02:** right. `a-id-seq-sequence-of-its-own` comes in front of `a-drop-table`; the other table goes on taking its numbers, in an upgraded database as in a new one.
