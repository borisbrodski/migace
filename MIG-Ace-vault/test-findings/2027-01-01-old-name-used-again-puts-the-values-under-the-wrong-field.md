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

Every time. The same holds for two fields of one type that change their names with each other: the schema is the same then, so `mig make` has nothing to find. I did not play that with Hibernate.

**Written by hand it is right with the application stopped,** played with the runner on PostgreSQL 18: `column-rename` from `note` to `internal_note` and then the new column `note`; and for two exchanged names three renames over a third name. In a rolling upgrade `mig test` and the build refuse both, with a message: `column "note" of relation "customer" already exists`, because the old column stays until `finish`.

## What I think the cause is

`mig make` compares two schemas, and the meaning of a column is not in them. So this is a limit and no mistake. *Generated snippets* lists what is asked about, and a reader may take from it that every renamed field is. One sentence would do: where a new field takes the old name in the same release, write the rename by hand.

## The scenario as data

`WAY=plain node tests/field/first-hour/year.mjs pair-renamed-and-name-used-again`; by hand `node tests/field/stories/old-name-again.mjs`

**Read again on ca5d9bf, 2027-01-01:** right. *Generated snippets* says it, with both ways. The rename by hand is proven and right with the application stopped; I have not played the two releases.

**In two releases, on ac82f09, 2027-01-01** (`tests/field/stories/old-name-later.mjs`, `old-name-way-out.mjs`): 1.1.0 renames `note`, and 1.2.0, or 1.3.0 with a release between, has a new column `note`. With the application stopped right in one jump and one by one. In a project with rolling upgrades `mig test` is red for the jump over both, in its walk from 1.0.0, which is right, because the old column is still there until `finish`. No value came under the wrong field. With `mig ha-baseline 1.1.0` it is proven, one by one is right, and `start` of 1.2.0 on a database at 1.0.0 is refused, with the message of [[2026-12-31-next-release-before-finish-is-refused-with-a-wrong-cause]].
