---
type: finding
date: 2026-12-30
commit: ad36b5a
spec: T2
severity: misleads
status: corrected
---

# The runner and psql disagree on a `when`-skipped part that has since become runnable

## What I did

On a fresh database (`bookshop_a1`, small variant, 1.5.0 installed and seeded) I ran
release 1.7.4, which carries a part whose `when` condition names a table that does not
exist yet:

```yaml
- part: add-when-false-column
  when: table nonexistent_table exists
  sql: alter table customer add column when_false_flag boolean default false
```

The run skipped the part and the ledger recorded it `skipped`. Then I made the condition
true — `create table nonexistent_table (id int)` — and asked the same database three ways
with the **same script** (same fingerprint `s1:bf850f39…`):

1. the runner's `status`,
2. the runner's `migrate --dry-run`,
3. the runner's `migrate --yes`.

## What I expected, and why

`M4.1-AC-30` (`specs/m4-1-plan-and-script.md`): "A part whose `when` is false is recorded
as skipped. It is decided again on the next run and runs then if the condition has become
true." And `website/src/pages/docs/conditions.md`: "A part that was skipped is different:
MIG-Ace evaluates its condition again on the next run." So I expected every way of asking
to agree, and the part to run.

## What I saw

The three ways of asking the runner do **not** agree:

```text
status:      A full run has 1 part to run:
               20261230-0005-test-when-false, part add-when-false-column
dry-run:    20261230-0005-test-when-false, part add-when-false-column: would run
            Dry run: 1 part would run.
migrate:    The database is up to date: s1:bf850f39…      (does nothing)
```

`status` and `dry-run` both say the part would run. `migrate` says the database is up to
date and changes nothing; the ledger keeps the part `skipped` and the column is not
created. So the runner's own commands give two different answers on the same database.

The **same script with psql** does what the rule promises: it runs the part.

```text
psql -f migration-script-pg.sql:
  NOTICE: 20261230-0005-test-when-false, part add-when-false-column: done
  NOTICE: Done: 1 step ran.
ledger:   add-when-false-column | skipped   (the old row)
          add-when-false-column | done      (a new row)
column when_false_flag: exists
```

So the runner and psql do different things with the same script on the same database:
psql re-decides the skipped condition and runs the part; the runner's `migrate` does not.
The rule `M4.1-AC-30` is broken by the runner's `migrate`. `M4.4-AC-25` ("a run in which
every part is done or skipped has nothing pending and stores the expected fingerprint")
may be why: the runner treats a skipped part as settled and stops at the fingerprint.

The condition **is** re-examined when the next run carries a **newer script** (new
fingerprint): on release 1.7.6 the previously skipped part ran and was recorded `done`.
So "the next run" in the docs means "the next run of a newer script", not "the next
invocation", and even then the runner's `migrate` on the *same* script never re-runs it.

## How bad

**Misleads and breaks an upgrade.** A developer who runs `status` or a dry run, sees the
part "would run", and then runs `migrate`, is told the database is up to date and the part
never runs. The repair the manual describes never happens through the runner's `migrate`.
Only psql, or a newer script, gets the part to run.

## How often

Every time a part is skipped by a `when` condition that later becomes true and the
developer asks the runner's `migrate` with the same script. Reproduced twice
(`bookshop_a1`, `bookshop_a1b`).

## The scenario as data

- Databases: `bookshop_a1`, `bookshop_a1b` (small variant, 1.5.0, seeded).
- Release: 1.7.4 (`/workspace/releases/bookshop2/1.7.4/migace/migration-script-pg.sql`),
  fingerprint `s1:bf850f39…`.
- Part: `20261230-0005-test-when-false`, `when: table nonexistent_table exists`.
- Logs: `/workspace/logs/a1-disagreement.log`, `/workspace/logs/a1-psql-run.log`.
- The play script is `tests/field/t2/when-skipped-runner-vs-psql.sh`.

## Tried again

Tried again on 2026-12-30, commit `3e3b4e4`, Node 22.22.2, PostgreSQL 17.12. Fresh
database `bookshop_f1_replay` at 1.5.0 (seeded small); release 1.7.4 recompiled with the mig
of this commit into `/workspace/scratch/1.7.4-recompiled` (fingerprint
`s1:80de8540…`). The part `add-when-false-column` skipped; after the developer created the
table `nonexistent_table`, **still there:** status names the part, dry-run says "would run",
but migrate says "the database is up to date" and changes nothing. The same script with psql
runs the part.

```text
status: A full run has 2 parts to run: add-when-false-column
dry-run: 20261230-0005-test-when-false, part add-when-false-column: would run
migrate: The database is up to date: s1:80de8540…
psql:  NOTICE: 20261230-0005-test-when-false, part add-when-false-column: done
```

Log: `/workspace/logs/replay-f1.log`.

## Tried again on 31 December 2026

Commit `bd93ee9`, product as of `5874435`, Node 22.22.2, PostgreSQL 18 in Podman. **Corrected.** `status`, both dry runs, the runner, `psql` and the library say the same, and the word `--decide-again` runs the part: `tests/field/conditions/decided-once.mjs`, [the table](t9-played.md). One case is left, a run with that word that fails in a project with phases: [a finding of its own](2026-12-31-runner-sends-nothing-after-a-failed-run-with-phases.md).
