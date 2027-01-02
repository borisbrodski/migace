---
type: finding
date: 2027-01-01
commit: cfd59a1 (product as of 417b7e4)
spec: T14, Mastodon 3.5.19
severity: stops a developer
status: in a spec
---

# A default that calls a function of the project stops the first `mig baseline`, and the way around is not told

## What I did

T14 with Mastodon, the first hour. Its ids are made by a function of its own, which puts the time into the number:

```sql
create table statuses (id bigint default timestamp_id('statuses'::text) not null, …);
```

So do `accounts` and `media_attachments`, the tables around which everything else is built. Four of 84 tables in 3.5, seven of 125 in 5.0. I put the schema into `schema/` and ran `mig baseline`.

## What I expected, and why

A baseline. [The desired schema](https://migace.openbrod.org/docs/desired-schema/): "Because MIG-Ace reads the schema from a real PostgreSQL database, everything PostgreSQL can do is allowed in these files."

## What I saw

```text
schema/101-schema.sql:229:1: warning: the table accounts uses the function timestamp_id of schema/. This version cannot create it: the install runs it before the functions, and a snippet cannot use them (question 68).
mig baseline: the install failed: install, part 101-schema.sql: function timestamp_id(text) does not exist
```

The warning is good, it names the table, the function and the reason. But the sentence of the manual is wrong for this case, "question 68" is a number that nobody outside can look up, and there is no word about what to do. Without a way a project like Mastodon ends here, before it has begun.

**There is a way.** The body of a function that uses only what PostgreSQL brings can stand as the default itself, here an expression of 300 characters with `md5`, `nextval` and `now()`, and the sequence before its table. I compared 1,000 numbers of both in one transaction: all equal. It is not pretty. The schema is no longer that of Mastodon to the letter, and the next change of the function has to be made in seven places.

## How often

Every time. Numbers with the time in them are common in larger systems (the "snowflake" ids of Twitter, Discord, Instagram and Mastodon; `uuid_generate_v7()` before PostgreSQL 18), and a check or a generated column with a function of the project meets the same wall.

## What I think the cause is

The order is fixed, tables first and functions behind them, because functions may name tables. What a default, a check, a generated column or an index needs has to come before: a function whose text names no table could be created first. Until then, one sentence in the message, "write the body as the expression", and the limit on the page.

## The scenario as data

`schema/101.sql`: `create function next_nr(t text) returns bigint language sql as 'select 1'; create table book (id bigint default next_nr('book') primary key);`. Mastodon: `tests/field/ports/mastodon/states.mjs`, then `replay.mjs` with `STATES=` its folder; `ready.mjs` writes the expression, and `CHECK=1` compares the numbers.

**Met again on 752000f1, 2027-01-02,** and played for what was a guess above: a check, an index, a computed column and a default with a function of `schema/` all meet the same wall, 20 stories of 20 (`tests/field/make/own-function-in-a-table.mjs`). In a project that exists already, where such a use comes with a release, `mig make` ends with code 3: "the written snippets do not compile; this is a defect of MIG-Ace. Please report it." It is the known limit, and the snippet that it wrote stays in `migrations/`, so `mig test` and `mig release` stop as well until the developer finds the reason and removes it. The sentence of the warning, "a snippet cannot use them", with the way around, would be the right end, and no snippet.
