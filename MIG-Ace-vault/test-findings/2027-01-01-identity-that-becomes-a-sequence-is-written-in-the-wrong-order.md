---
type: finding
date: 2027-01-01
commit: ac82f09
spec: T5
severity: stops a developer
status: in a spec
---

# A key that was an identity and becomes a sequence: `mig make` writes the two parts in the order that PostgreSQL refuses

## What I did

The key of `author` is an identity, and gets a sequence as its default: once one with a name of its own, once `bigserial`. `mig make`, `mig test`.

```sql
create sequence author_seq;
create table author (id bigint default nextval('author_seq') not null primary key, name varchar(100));
```

## What I expected, and why

*Generated snippets*, "A new sequence for rows that are there", names "a key that was an identity" as one of the ordinary changes that it takes care of.

## What I saw

```text
- author-seq-create-sequence
- author-seq-start-behind-the-rows
- author-set-default-id
- author-drop-identity-id

  ✗ part author-set-default-id failed on baseline 1.0.0
    alter table author alter column id set default nextval('author_seq'::regclass)
    ERROR: column "id" of relation "author" is an identity column
```

With the last two parts the other way round it is proven and right: 20 rows before the upgrade, and the inserts after it go on behind them.

**To `bigserial` the order does not help.** The new sequence has the name that the one of the identity has: `ERROR: relation "author_id_seq" already exists`, at the first part. There the identity has to go before the sequence is made.

**With rolling upgrades** I found no order that is proven: the identity goes, and "an application of the release 1.0.0 no longer works after this part". That is right as far as it goes, since the default comes only with the next part. I did not look for a form in one statement.

Hibernate does not meet this, because it writes no default: `key-identity-to-sequence` of T10 is right.

## How often

Every time, 2 of 2 kinds, with the application stopped and with rolling upgrades.

## The scenario as data

`MIG= RUNNER= node tests/field/make/identity.mjs "identity to"`, with `HA_ON=1` for rolling upgrades.
