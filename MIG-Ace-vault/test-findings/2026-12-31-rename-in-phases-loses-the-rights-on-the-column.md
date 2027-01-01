---
type: finding
date: 2026-12-31
commit: feb0f8b (product as of c0b5d4a, with part one of M7.28)
spec: T2
severity: disturbs a running application
status: corrected
---

# A rename in two phases loses the rights that were given on the column

## What I did

A database at 1.1.0. A role may read two columns of a table and not the rest: `grant select (id, author) on book to reporting`. Then `migace-runner start` and `finish` of 2.0.0, which renames `book.author` to `written_by`.

## What I expected, and why

The role reads `written_by` afterwards. PostgreSQL's own `alter table book rename column` keeps such a right. The manual promises that a view and a function come back "with the permissions it had", and `rights.md` tells the host to give rights once, as default privileges. Those are for whole tables and do not reach a new column of a table that exists.

## What I saw

Both phases end with code 0, and neither they nor a dry run of them mentions the right. Afterwards:

```text
set role reporting; select written_by from book;
ERROR:  permission denied for table book
```

| Right on `book.author` | On `written_by` after `start` | After `finish` | After the rename of PostgreSQL |
|---|---|---|---|
| `select (id, author)` | no | no | yes |
| `update (author)` | no | no | yes |

The right is missing from `start` on. An application whose user has rights on single columns would meet this in its new version while the old one still works. I played it with a role for reports, not with such an application.

A right on the whole table is not touched by this.

## How often

Every time: PostgreSQL 18 and 15, both kinds of right.

## What I think the cause is

The new column is made with `add column`, and what the old one had in `pg_attribute.attacl` is not copied. A statistics target of the column (`set statistics`) is lost in the same way.

## What is not part of this finding

An index, a check or extended statistics of an administrator on the old column go with it at `finish`, also without a word. `docs/host/index.md`, "Changes of your own to the schema", says so for an index and advises against such changes. It does not speak of rights.

## The scenario as data

`tests/field/t2/hung-on-a-renamed-column.mjs`, the first two cases.

**Tried again on 46cdf25, 2027-01-01:** right. `select` and `update` on the column are there between the phases and at the end, and so is a statistics target. An index, a check and extended statistics that an administrator hung on the old column still go with it, in silence; a policy, a trigger and a generated column stop `finish` with their names.
