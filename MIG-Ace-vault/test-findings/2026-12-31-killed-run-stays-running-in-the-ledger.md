---
type: finding
date: 2026-12-31
commit: a15e481 (product as of c53057b)
spec: T8
severity: rough
status: in a spec
---

# A killed run with nothing to do stays `running` in the ledger until the next release

## What I did

The search of T8 found it; the smallest scenario is this, on PostgreSQL 16:

1. A database is finished at 1.4.0.
2. An administrator runs the script of 1.4.0 again with `psql`, and the session ends in the middle (`pg_terminate_backend` as soon as `mig_run` has the row).
3. `migace-runner migrate` with 1.4.0, then `migace-runner status`.
4. `migace-runner migrate` with 1.5.0.

The search came to it without `psql`: five runners call `finish` at once, one is killed. It had waited for the lock behind the runner that did the work, began its run, and died before it could write that there was nothing to do.

## What I expected, and why

The next run of anybody writes `interrupted` at the run that ended without a word, as it does when there is work left. Whoever reads `mig_run` to see whether a migration goes on gets the truth.

## What I saw

```text
after step 3    1|done|1.3.0   2|done|1.4.0   3|running|1.4.0
                The database is up to date: s1:cc4226846…
                status: Nothing is left to run.
after step 4    1|done|1.3.0   2|done|1.4.0   3|interrupted|1.4.0   4|done|1.5.0
```

Row 3 says `running` for as long as the installation stays at this release, which can be months. `status` and `check` both end with 0 and do not mention it. No data and no schema is touched, and the start check of the application is right, because it asks for the lock.

## How often

9 of 9 when the session ended while the run was open (in a tenth try the run was over before). In the search: 3 of 30 and 2 of 34 repeats of the same scenario.

## What I think the cause is

The run that comes after sees the fingerprint of its own script and sends nothing, so the statement that marks older open runs as `interrupted` never runs.

## The scenario as data

`tests/field/search/corpus/killed-run-stays-running.json`, property P14b (`node tests/field/search/search.mjs again <file> 40`; it needs several tries).
