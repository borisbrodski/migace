---
type: finding
date: 2027-01-02
commit: f46bae9 (product as of c6eb588)
spec: T14 (a year with Keycloak), T3
severity: disturbs a running application
status: in a spec
---

# A unique constraint comes in `finish`, as the proof asks; until then each `insert … on conflict` of the new version fails, and the proof says that it works

## What I did

A hotfix in a project with rolling upgrades. Devices were written twice, so the table gets `unique (user_id, agent)`, and the program now writes a device with

```sql
insert into user_device (…) values (…)
on conflict (user_id, agent) do update set last_seen = excluded.last_seen
```

The constraint in `start` is refused, rightly: a write of the old version may break it, "add `phase: finish`". With that the proof is green:

```text
ha 26.9.0  start: the new version works; test data: user_d… ok
```

## What I saw

On PostgreSQL 18, with the new program running from `start` on, as it does in a rolling upgrade, every one of these statements failed until `finish` had run:

```text
ERROR:  there is no unique or exclusion constraint matching the ON CONFLICT specification
```

18 of 18 in the release that adds the constraint. In the next release, which renames the column, again each of 21 (32 on a host that skipped a release), because there the constraint on the new name had to come in `finish` as well, for those who come from before the hotfix.

With Hibernate nobody sees it, for it writes no `on conflict`. Spring Data JDBC, jOOQ and every program with SQL of its own do, and a unique constraint is often added *for* this statement.

## What I expected, and why

*Zero downtime* has the rule "What `schema/` has must be there after start", and the proof checks it for columns and types. For a unique rule that is still missing it says nothing, neither as an error, which would be a circle, nor as a note. Since every new unique constraint on an existing table has to come in `finish`, every project gets here once.

## How often

Every time, in two releases and on two hosts.

## What I think the cause is

After `start` the proof writes the test rows of the new version, and a row that is allowed without the rule is written well. A note would do, as there is one for a foreign key with `on delete no action`: "Until `finish` the table user_device has no unique rule on (user_id, agent). An `insert … on conflict (user_id, agent)` of the new version fails in that time. Use it from the next release on, or catch it." And a line in *Zero downtime* below the table, where the unique constraint has its "no".

**The way for a team:** the constraint in one release, the statement that needs it in the next.

## The scenario as data

`tests/field/ports/keycloak/year.mjs`. The smallest: a table, a release that adds a unique constraint with `phase: finish`, `start` on a server, and an `insert … on conflict` on its columns.

**Read again on 72067b70, 2027-01-02:** *Zero downtime* says it now, with the message of PostgreSQL and the way over two releases.
