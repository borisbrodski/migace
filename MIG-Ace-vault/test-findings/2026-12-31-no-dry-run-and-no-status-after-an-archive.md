---
type: finding
date: 2026-12-31
commit: ea94bb0 (product as of c0b5d4a, with part one of M7.28)
spec: T8
severity: misleads
status: corrected
---

# After the first `mig archive`, `status` says that the upgrade would stop, and every dry run ends with an error

## What I did

Release 3.4.0 of [the tree](t7-played.md) is the first after `mig archive`. On databases at 2.0.0, 3.3.0 and 3.4.0: `migace-runner status` with its script, `migace-runner start --dry-run`, and the script with `psql` and `dry_run`. Then the real run.

## What I expected, and why

`host/command-line.md`: `status` and `--dry-run` say what a run would do and change nothing.

## What I saw

```text
The database jdbc:postgresql://127.0.0.1:38227/d200, the schema of the session.
It is finished at 2.0.0 (s1:171b…).
The script migration-script-pg.sql is 3.4.0 (s1:a95c…).
A run of it would stop here, and so does its dry run: ERROR: cannot execute CREATE FUNCTION in a read-only transaction
  Where: SQL statement "create or replace function pg_temp.migace_archived(p_uids text[], p_names text[], p_first text) …
```

**A run of it does not stop there: it ends well.** A host who looks before an upgrade, as the pages advise, is told that this one fails.

| Database at | `status` | `--dry-run` | `psql`, `dry_run` | The real run |
|---|---|---|---|---|
| 2.0.0 | the text above, code 0 | code 1 | code 3 | ends well |
| 3.3.0 | the same | code 1 | code 3 | ends well |
| 3.4.0, nothing to do | the same | code 1 | code 3 | ends well |
| an empty schema | code 0, without the error | code 1 | code 3 | installs |

It is not a matter of one upgrade: the script of every later release has the archived snippets too, so a project loses both for good with its first archive.

## How often

Every time: the four databases on PostgreSQL 18 and on 15. The 3.3.0 of the same tree, without an archive, answers as it should.

## What I think the cause is

In `databases/postgresql/src/script.ts` the script makes its functions, and then sets `default_transaction_read_only` to `on` for a dry run, with the comment "The functions exist". `archivedSections` comes behind that and makes one more function, `migace_archived`. In the script of 3.4.0 these are the lines 1864 and 1879. The function came with M7.3, the read-only session with part five of M7.21.

`mig test` and the tests of the archive play no dry run of such a script, as far as I saw.

## The scenario as data

Any project after `mig archive`, `mig compile`; then `migace-runner status` with the script. It was found by `tests/field/search/same-ledger.mjs`, which plays every upgrade of a tree with a dry run before each run.

## Tried again

Tried again on 2026-12-31, commit `2c6ae52`, product as of `e4461cf`, with part two of M7.28 and with M7.30, on PostgreSQL 18: it still holds.

**Tried again on 23414e6, 2027-01-01:** right for a database that the script can upgrade: `status`, a dry run with the runner and the run agree. For one that is too old they do not see the refusal now: [[2027-01-01-dry-run-does-not-see-a-database-that-is-too-old]].
