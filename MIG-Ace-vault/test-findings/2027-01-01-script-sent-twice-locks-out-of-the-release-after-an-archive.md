---
type: finding
date: 2027-01-01
commit: 23414e6
spec: T12, T8
severity: breaks an upgrade
status: in a spec
---

# A script that is sent a second time takes back that a snippet is complete; after the next `mig archive` the database is "too old", and the way out that the message names leads nowhere

## What I did

Release 1.1.0 has a snippet with a part that its condition leaves out:

```yaml
parts:
  - add:
      do: alter table book add column isbn varchar(17)
  - odd-titles:
      when: exists (select 1 from book where title = 'odd')
      do: update book set title = 'even' where title = 'odd'
```

1.2.0 follows. The baseline moves to 1.2.0 and `mig archive` takes the two snippets out of the script, both with `--accept-unsettled`, because a part is left out. Release 2.0.0 adds a column.

A database without an odd title gets the script of 1.2.0, then **the same script once more**, then the one of 2.0.0.

## What I expected, and why

That 2.0.0 runs. *With psql* says: "Run the script as often as you like: a second run does what the first left, and nothing twice." And *Database too old* names one reason for its message: a database that has not run a step.

## What I saw

```text
$ migace-runner migrate --yes --always 1.2.0.sql
Nothing to do.
$ migace-runner migrate --yes 2.0.0.sql
ERROR: This database is older than the oldest version that this version of the application can upgrade: its ledger does not have the snippet 20250301-0900-isbn, which is archived. Install an older version of the application first, the release 1.2.0, and upgrade the database with it. Then install this version again.
```

The database is at 1.2.0. The state of the snippet in `mig_snippet`:

| After | `20250301-0900-isbn` |
|---|---|
| the first run of 1.2.0 | `skipped` |
| the second run of 1.2.0 | **`pending`** |
| the script of 1.2.0 once more, as the message says | with the runner nothing is sent, "The database is up to date"; with `--always` or `psql`: `pending` |
| `migrate --decide-again` with 1.2.0 | `skipped`, and 2.0.0 runs |

So the message sends the administrator in a circle. The one way out, `--decide-again`, is written nowhere for this case.

**Who sends a script twice?** Everyone who uses `psql`: there nothing asks the database first. I played it with `psql` too, with the same result. With the runner it takes `--always`.

**Who is safe?** A database that gets each release once, also in turn (1.1.0, 1.2.0, 2.0.0). And a second run is healed by the script of any other release in between that still has the snippet: it decides again.

**In the project itself** the proof is red, for a reason that nobody can see there. After the archive, `mig test` says

```text
at 1.2.0   migrated: stopped                                FAILED
  ✗ the script failed on a database of the release 1.2.0
    ERROR: This database is older than the oldest version … Install an older version of the application first, the release 1.2.0 …
Not proven: the upgrade from the release 1.2.0 failed.
```

The proof brings the baseline 1.2.0 "to the newest release", 1.2.0, and so sends the same script twice. That is how I found it. A developer cannot repair it: the archive was confirmed with `--accept-unsettled`, as the tool offers.

## How often

Every time, when a part is left out by its condition in a snippet that is archived later. PostgreSQL 17 with the runner and with `psql`, and in `mig test`.

## What I think the cause is

The second run of the same script does not ask the condition again ("decided on 2027-01-01"). It seems that the part then counts as neither done nor left out when the state of the snippet is written at its end.

## The scenario as data

`MIG=<mig.mjs> RUNNER=<migace-runner> tests/field/manual/too-old.sh`, the stories "1.2.0 sent twice …".
