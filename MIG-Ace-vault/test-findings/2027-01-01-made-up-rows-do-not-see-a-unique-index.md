---
type: finding
date: 2027-01-01
commit: cfd59a1 (product as of 417b7e4)
spec: T14, Mastodon 3.5.19 to 4.2.29
severity: stops a developer
status: in a spec
---

# The made-up rows of two releases are equal where a unique index stands in place of a unique constraint

## What I did

T14 with Mastodon. Ruby on Rails writes `create unique index` and never a unique constraint: Mastodon 5.0.4 has 94 unique indexes and no unique constraint.

The same in small: a table `book` with a unique `isbn`, and three releases that each add a column.

## What I expected, and why

"Proven", as with a constraint. PostgreSQL makes no difference between the two for a write, and [Test data](https://migace.openbrod.org/docs/test-data/) names none.

## What I saw

| `isbn` is unique by | 1.1.0 | 1.2.0 | 1.3.0 |
|---|---|---|---|
| `isbn varchar(20) unique`, also `varchar` and `text` | proven | proven | proven |
| `create unique index ix on book (isbn)` | **red** | | |
| `create unique index ix on book (isbn) where isbn is not null` | **red** | | |

```text
✗ 20270101-2206-instances, the test row at 20270101-2206-instances.migql.yaml:268 failed on baseline 3.5.19
  ERROR: duplicate key value violates unique constraint "index_users_on_confirmation_token"
```

The full row of the baseline and the full row of the first release have the same made-up text. The developer writes a value of their own into the entry, `row: { isbn: 'r1' }`, and does it again in each release that touches the table, and for each table that refers to it, because its row brings a row of the parent along.

**For a Rails project that is every release.** Together with [the constant default](2027-01-01-made-up-row-takes-the-constant-default-of-a-key.md), `null: false, default: ''` is the habit of Rails for a text, 39 columns of Mastodon needed a value from me. In the step to 4.0 that were 19 test rows, in the step to 4.3 another 22. I did it with expressions; a person does it by hand, one red run after the other, because each run names one row.

It is not Rails alone: `@Index(unique = true)` of JPA, `HasIndex(…).IsUnique()` of Entity Framework, and a partial or a case-insensitive rule, which a constraint cannot express, are all unique indexes.

## How often

Every time.

## What I think the cause is

What makes the values of two rows differ asks the model for the key and the unique constraints of a table, and not for its indexes with `unique`. An index over an expression, `lower(username)`, can count as its columns here.

## The scenario as data

`node tests/field/make/unique-index-rows.mjs`

**Tried again on acdd7ed, 2027-01-02:** right with M7.41-AC-16. All five, `varchar(20)`, `varchar` and `text` with a unique constraint, a unique index and a partial one, are proven through three releases as `mig make` writes them.
