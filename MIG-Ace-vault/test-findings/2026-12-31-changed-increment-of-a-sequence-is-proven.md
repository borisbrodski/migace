---
type: finding
date: 2026-12-31
commit: a79fb45 (product as of 5874435)
spec: T7
severity: disturbs a running application
status: in a spec
---

# Another `allocationSize`: the walk is proven, and the old version gets duplicate keys

## What I did

A project with rolling upgrades and one entity. Release 1.1.0 changes one number in it, from 50, the default of Hibernate, to 1:

```java
@SequenceGenerator(name = "inv", sequenceName = "invoice_no", allocationSize = 1)
```

`mig make` writes, without a phase and without a `todo`:

```yaml
- invoice-no-change-sequence:
    native:
      postgresql: alter sequence invoice_no as bigint increment by 1 minvalue 1 maxvalue 9223372036854775807 cache 1 no cycle
```

`mig test`, release, then PostgreSQL 18 with real applications (Hibernate 7.4.18): one instance of 1.0.0 writes 300 rows, one every 60 ms, from five seconds before `start` until behind the first writes of 1.1.0. One instance of 1.1.0 writes 150 rows after `start`.

## What I expected, and why

That the walk stops: `mig test` proves that "every release that can be running" still works after `start`. Or a word on the page: its table "Which changes are safe" has the removal of a sequence and not its change.

## What I saw

`Proven with 1 baseline and 1 walk of a rolling upgrade.` Then, in the instance of 1.0.0 that was running all the time:

```text
ERROR: duplicate key value violates unique constraint "invoice_pkey"
```

Hibernate with an `allocationSize` of 50 takes one number `n` from the sequence and gives out `n-49 … n`. After `start` the sequence goes on by 1, so the next number is a little higher than the last, and most of the fifty keys are taken already. **No row is overwritten**: the insert fails, and so does the request.

A new instance of the old version, after a restart or because the cluster scales, does not come up any more:

```text
MappingException: The increment size of the [invoice_no] sequence is set to [50] in the entity mapping but the mapped database sequence increment size is [1]
```

| Change | The instance of 1.0.0 that runs | A new instance of 1.0.0 |
|---|---|---|
| 50 to 1 | duplicate keys | does not start |
| 1 to 20 | 300 of 300 rows written | does not start with `ddl-auto=validate`; starts without it |

Without rolling upgrades both changes are fine.

## How often

Every time: 2 of 2 for each change, on PostgreSQL 15 and 18.

## What I think the cause is

`stillWorks` compares tables, columns and constraints, and of a sequence only that it is there. The increment is in the model: `mig test` reports it as a difference between A and B.

In which phase it belongs has no good answer. In `finish` it is the new version that does not start. So the way is a new sequence under a new name, started above the old one, while the old one stays until `finish`. The old version then goes on by itself, and the keys of the two must not meet, which needs a gap or a start far above.

## The scenario as data

`HA=1 node tests/field/first-hour/first-hour.mjs SequenceDown Sequence`
