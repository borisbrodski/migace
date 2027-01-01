---
type: finding
date: 2026-12-31
commit: da76377 (product as of e4461cf)
spec: T5
severity: misleads
status: corrected
---

# `mig baseline` stops at every column with a list of allowed values, so a Hibernate project with an enum cannot begin

## What I did

A copy of the Spring sample with one more entity, which has an enum as entities have them: `@Enumerated(EnumType.STRING) @Column(name = "place", nullable = false, length = 10)`. Hibernate of the sample (`./gradlew generateSchema`) wrote:

```sql
create table shelf (
    id bigint not null,
    place varchar(10) not null check ((place in ('HALL','CELLAR'))),
    primary key (id)
);
```

Then a new project with this `schema/`, an empty `migrations/` and no baseline: `mig baseline 1.0.0`.

## What I expected, and why

`proof-loop.md`: "The first baseline of a project is made by `mig baseline <name>`: an install of the schema of now, with rows."

## What I saw

```text
mig baseline: a row of shelf cannot be inserted: new row for relation "shelf" violates check constraint "shelf_place_check"
The check constraint shelf_place_check refused the generated value of place: give this column a value in the entry.
```

Exit code 1, no baseline. **There is no entry:** the project has no snippet yet, and `mig baseline` has no option for a value. And `mig make` goes on only with a baseline: "there is no baseline. … mig baseline will make one."

Without the entity `shelf` the same project gets its baseline.

## How often

Every time, on the PostgreSQL in memory. Which checks stop it, each in a project of one table:

| Check | `mig baseline` |
|---|---|
| `kind in ('home', 'work')`, mandatory | stops |
| the same, the column may be empty | stops, at the row with every column |
| `code = upper(code)` | stops |
| `customer_id <> friend_id`, two references to one table | stops, without the second line |
| `stars between 1 and 5`; `no between 1 and 9` | goes through |

The last row goes through because a generated number is 1. With `unique (no)` beside it, `no between 1 and 9` was refused too.

## What I think the cause is

It is known in part: `after-the-prototype.md` says that `mig make` reads simple checks and `mig baseline` does not, "a generated value that a check refuses is an error with a hint". What the note does not weigh: the hint cannot be followed here, the case is as common as an enum, and it comes at the first command of a new project. `mig make` has the reading of the checks already.

None of the severities fits well: nothing is broken in a database, but a new user does not get past this place. A dump of an installed database, put into `baselines/` by hand, may be a way round; I did not try it, and no message names it.

## The scenario as data

`schema/101.sql`: `create table address (id bigint not null, kind varchar(10) not null, primary key (id), constraint ck_kind check (kind in ('home', 'work')));`, `migace.yaml`: `dialects: [postgresql]`, an empty folder `migrations/`; `mig baseline 1.0.0`.

**Tried again on 1be5f25, 2027-01-01:** corrected. All shapes of the table above give a baseline that is proven, and around them: an optional list, a list or a range with `unique`, a list of one value with `unique`, `k = 'A' or k = 'B'`, `t < 0`, a date after 2030, `char_length(c) = 5`, a regular expression, `code = upper(code)`. For `x1 < x2` no row can be made, the baseline is written without one, and the message says how to give it.
