---
type: finding
date: 2026-12-31
commit: 2c6ae52 (product as of e4461cf, with part two of M7.28)
spec: T2
severity: misleads
status: in a spec
---

# The log of a view that was taken away does not bring back all of it: triggers, rules, `with grant option`

## What I did

A database at 1.1.0 with a view of an administrator on `book.author`, and a copy of it. Then `migrate` to 2.0.0, which renames the column and takes the view away. On the copy I dropped the view by hand and ran the statements that the run had left in `mig_log`, in the order of the page. Then I compared the view with what it was.

## What I expected, and why

`host/command-line.md`: "The run keeps what brings each one back in its log: the view or the function itself, its options, its owner, its comment and its permissions, each as a statement that you can run." `views-functions-triggers.md`: "what brings it back **as it was**". And the run ends with "the log keeps what brings each back".

## What I saw

| The view has | Back? |
|---|---|
| nothing more; names that need quotes; a view on a view | yes |
| an owner, a comment, `security_barrier`, `security_invoker`, `with cascaded check option` | yes |
| a function `begin atomic` with settings, cost, `security definer`, rights and a comment | yes |
| a trigger `instead of insert` | **no**: the view comes back and takes no insert any more |
| a rule | **no** |
| `grant select … with grant option` | **in part**: the right is back, the option is not |
| a right that another role passed on | **in part**: the right is back, given by the owner |
| `revoke all … from` its own owner | **no**: the owner has all rights again |
| rights and comments on single columns, a default of a column | **no** |

Nothing says that something is missing. The function of the trigger stays in the database, so the view looks whole until somebody writes through it.

The journal note "what a host is not told" of M7.28 leaves out rights and comments on single columns on purpose, "say so if they matter". The others I did not find mentioned anywhere.

What works: `status` and the dry run named the view with the right part before the upgrade, before `start` and between the phases, and a materialized view as "would stop".

## How often

Each case on PostgreSQL 18 and on 15, the same both times.

## What I think the cause is

The text for the log is put together from the definition, `reloptions`, the owner, the comment and the grants; `pg_trigger`, `pg_rewrite` and the grant option are not read. If that is meant to stay so, one sentence in the log and on the page would do: what else hung on the view, by name.

## The scenario as data

`tests/field/t2/brought-back.mjs`. The smallest: `create view own as select id, author from book; create trigger own_t instead of insert on own …`, then the upgrade to 2.0.0.
