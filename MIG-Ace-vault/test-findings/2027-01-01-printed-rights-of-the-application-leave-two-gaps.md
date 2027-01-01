---
type: finding
date: 2027-01-01
commit: 6687ce2 (product as of c956427)
spec: T12
severity: rough
status: in a spec
---

# The rights for a second user: the printed statements miss the tables that are there, and give too much on the ledger

## What I did

*The rights that MIG-Ace needs*, "One user or two", with a user who migrates and a user of the application, on PostgreSQL 18.

## What I expected, and why

> So the user of the application needs its rights on every new table. Give them once, as default privileges of the user that migrates

## What I saw

- **Given after the first install, they do nothing for the tables that exist.** That is how PostgreSQL's default privileges work, and the page does not say it. The application gets `permission denied for table book`, and its check `permission denied for table mig_meta`. Given before the install they work, also for the tables and columns of the next release.
- **They cover the tables of MIG-Ace too.** The table above them says that the application needs "to read `mig_meta`". With the printed statements it may change and delete every row of the ledger: `update mig_meta set value = …` goes through.

For the first, one sentence and `grant … on all tables in schema public` would do. For the second, a `revoke insert, update, delete` on the seven tables after the install, or a word that it is so.

## How often

Always.

## What I think the cause is

The page thinks of the moment before the first install, and does not say so.

## The scenario as data

The two statements of the page, once before and once after `migrate --install`.

Everything else that I played of *The first install*, *An upgrade with the application stopped* and *The rights that MIG-Ace needs* is so. An extension in `public` (`pg_trgm`, `hstore`, `pg_stat_statements`) does not keep a schema from being empty, and a sequence, a type or a function of somebody does, each by its name. A user who may create in the schema and does not own it can install and upgrade. The user who only looks gets the dry run, and `permission denied` from a run.
