---
type: journal
date: 2026-12-25
milestones: [M7.18]
---

# M7.18 A release with a mistake

[M7.18](../specs/m7-18-a-release-with-a-mistake.md) is in work. The spec says: first the scenarios, run against the tool as it is, and the table of what passes; then the corrections, one scenario at a time. This note starts with the design of a scenario and gets the table next.

## The form of a scenario

A scenario is one file, `tests/mistakes/scenarios/<name>/scenario.yaml`. One runner plays every folder; a new scenario needs no code.

The project of every scenario is made from the bookshop by the same steps, with the built `mig`:

| Release | What it is |
|---|---|
| O, 1.3.0 | The bookshop as it is, released. With `ha: true`, rolling upgrades are switched on before it, and O is the HA baseline |
| P, 1.4.0 | One harmless snippet more. The release before the mistake |
| R, 1.5.0 | The files of `mistake` |
| M, 1.6.0 | Only with `between`: a release that does not know of the mistake |
| F, the next | The files of `repair` |

The script and the fingerprint file of each release are kept as the build wrote them. The proof of R must pass: the team did not see the mistake.

What a scenario says:

- `about`, and the three words that place it in the lists of the spec: `kind` (the kind of mistake, AC-02), `place` (AC-03), `repair-kind` (AC-04).
- `ha`: whether the project has rolling upgrades.
- `mistake`: files to write and lines to change, and `fails`: the snippet, the part and a piece of the message of the database.
- `rows`: the statements that give an installation the rows, or the configuration, on which the part fails.
- `by-hand`: what an administrator does on a broken installation before running the script of R again.
- `between` and `repair`: files to write and lines to change.
- `installations`: one entry for each of the five (AC-05): `never-there`, `lucky`, `broken`, `repaired-by-hand`, `skips`. An entry says what is expected, or `not-played: <reason>`. A scenario that leaves one out fails.

How an installation is played on a real PostgreSQL, with the Java runner as a host calls it:

| Installation | How it comes about |
|---|---|
| never there | the baseline, the script of O, the script of P |
| lucky | the same, then the script of R, which passes |
| broken | the same with the `rows`, then the script of R, which must fail at the part of `fails` |
| repaired by hand | broken, then `by-hand`, then the script of R again, which passes |
| skips | the baseline and the script of O, with the `rows` |

Then, for each (AC-06): with rolling upgrades the phase `start` of F, which the scenario expects to run or to be refused; while it is refused, the start check of an instance of P must pass; then the phase `finish`, or after a refusal a full run; at the end the schema is compared with a database that F installed, and the queries of the scenario are asked. Without rolling upgrades the upgrade is the full run.

Three things were added to the form while the scenarios were written: `mistake.options` (options of the runner for the run of R, such as a short limit for a lock), `holds` (statements of a session that stays open while R runs where it fails), and `says` on an installation (texts that the upgrade to the repair must print). A fifth kind of repair, `next-release`, stands for "nothing is wrong with the snippet": after a lock that was in the way, the next release simply comes.

The code: `tests/mistakes/scenario.ts` reads a scenario and refuses one that leaves something open (tests in `tools/mistakes/`), `project.ts` makes the project with the built `mig`, and `server.test.ts` plays the installations. What was typed and printed goes to `build/mistakes-report/<scenario>.txt`.

## The nine scenarios

| Scenario | Kind of mistake | The part | Rolling upgrades | Repair |
|---|---|---|---|---|
| `divide-by-zero` | a data part divides by the price of a book, and a book costs 0 | second of two, phase `start` | yes | the part is edited |
| `mandatory-price-class` | a `case` without `else` fills a column that then becomes mandatory | third of three, phase `finish` | yes | a new snippet repairs the rows first, under `when`, and the part is edited |
| `unique-email` | a unique constraint, and two customers have one address | first of two, phase `finish` | yes | the part is retired, new parts clear the address and add the constraint |
| `check-stock` | a check that no stock is negative, and one is | phase `finish` | yes | two releases later, with a release in between; a new part in the snippet |
| `foreign-key-language` | a foreign key to a new list, and a book has a language that is not on it | third of three | no | the part is retired, new parts add the language and the key |
| `type-stock-smallint` | a stock of 40000 does not fit a smallint | first of two | no | the part is edited |
| `expect-rows-cancel` | `expect-rows` allows two rows, and the installation has four | phase `start` | yes | the bound is edited |
| `configuration-index-gone` | the part drops an index that an administrator of this installation dropped long ago | second of two, phase `start` | yes | the part gets a `when` |
| `lock-held` | a long report holds a lock on the table, and the limit of the part is short | phase `start` | yes | none: the next release comes |

Every list of the spec is covered: the nine kinds of mistake (AC-02), the places first, middle, `start`, `finish` and without phases (AC-03), the four kinds of repair (AC-04), and the five installations (AC-05); `skips` is not played in two scenarios, each with its reason.

What the scenarios taught about writing a scenario, before any of them ran through:

- **The proof is good at finding mistakes.** A mistake that the team did not see has to hide from two generated rows in every table: one with every column filled and one with only the mandatory columns, with the number 1, a text made of the name of the column in its full length, and the date 2000-01-01. A mandatory rule on a column with empty values, a narrower `varchar` and a division by a column that is 0 in the baseline are all found by `mig test`. The scenarios use values that these rows do not have: a price of 0, a price of 250000, a stock of -1 and of 40000, two equal addresses.
- **A unique or check constraint in the phase `start`** is refused by the walk ("A write of the application may break it"), so these two mistakes stand in the phase `finish`, where the team would have had to put them.
- **A type cannot change in a project with rolling upgrades** as far as the proof is concerned: in `finish` the walk says "the new version does not work yet", in `start` the older version breaks. The action for it is designed and not built. The scenario of a type is one without rolling upgrades.
- **The settings of a session are not a way to make one installation differ.** `DateStyle` set for the database has no effect, because the JDBC driver sets it at the start of every session. And with `standard_conforming_strings = off` for the database, the migration script itself does not run: PostgreSQL then reads the backslashes in its own texts as escapes. That is question 152.

## The first run, against the tool as it was

On 2026-12-25, on PostgreSQL 14 of the computer of the session, before anything of M7.18-AC-07 to AC-10 was built:

| Scenario | never there | lucky | broken | repaired by hand | skips |
|---|---|---|---|---|---|
| `divide-by-zero` | passes | passes | **the phase `start` of the repair runs; expected: refused** | passes | passes |
| `expect-rows-cancel` | passes | passes | **runs; expected: refused** | passes | passes |
| `configuration-index-gone` | passes | passes | **runs; expected: refused** | passes | passes |
| `lock-held` | passes | passes | **runs; expected: refused** | passes | not played |
| `mandatory-price-class` | passes | passes | passes: refused | passes | passes |
| `unique-email` | passes | passes | passes: refused | passes | passes |
| `check-stock` | passes | passes | passes: refused | passes | passes |
| `foreign-key-language` | passes | passes | passes | passes | not played |
| `type-stock-smallint` | passes | passes | passes | passes | passes |

"Passes" means all of it: the phase `start` runs or is refused as the scenario says, the instances that serve pass their start check while it is refused, the full run ends well, the schema equals that of a database which the repair installed, the rows are as named, and a second run finds nothing to do.

So, with the tool as it was:

- **Never there, lucky, repaired by hand and skips work in every scenario.** An edited part is not run again where it ran, a retired part does not run, a `when` keeps a repair away from where it is not needed.
- **A broken installation whose `finish` failed is refused already:** its database is marked as finishing at the release with the mistake, and the phase `start` of another script does not run on such a database. The message does not name the part that failed.
- **A broken installation whose `start` failed is not refused.** The database is still finished at the release before, which the script of the repair names as compatible, so its phase `start` runs: it goes on at the part that failed, with the text of the repair. In these four scenarios that even ends well. The decision of the owner is to refuse it all the same, so that no complex situation has to be reasoned about. That is M7.18-AC-09.
- **The full run of the repair brings every broken installation to the schema of the repair.**

## Found on the way, in the work of M7.17

The scenario `unique-email` failed in its proof before any mistake was played: "relation uq_customer_email already exists". The bookshop renames `customer.mail` to `email` in an older snippet. Since M7.17 a rename in two phases builds the unique constraints that `schema/` gives the new column, and `schema/` of the scenario has the new constraint on `email`; the later part that adds this constraint then found it there. A database that runs both in one go, such as the baseline of the proof, could not be upgraded. Corrected at the build: an index or a unique constraint that a part behind the rename creates by its name is left to that part (`indexesFor` in `migql/generators/postgresql/plan.ts`). A part before the rename created its index on the old column, so that one is still the rename's. A native part is not looked at.

The workflow of the last commit of M7.17 failed in one job: the tests of the Gradle plugin compare the text of the fingerprint file and still expected the format 2. `npm run test:gradle` is in no other local run; it is run before a push that touches that file from now on.

## AC-09: a broken installation is refused the rolling upgrade

Built in the script, in the function that decides at the start of a run of one phase whether that phase may run (`migace_phases`). Before it looks at the state of the upgrade, it asks the ledger:

- Is there a run before this one that **failed or never ended**, that was the run of **another script**, and that **tried a part**?
- And has **no run ended well** since?

Then the phase is refused before its first part. The message, here for the scenario `divide-by-zero`:

```text
FAILED: The upgrade of this database to another release failed and was not repaired: 20261201-0900-book-copies, part fill-copies failed on 2026-12-25 17:58 UTC, in a run of the script 1.5.0 (s1:1c55c53e…). A rolling upgrade does not start from what that run left. The instances of the application that run now are not touched and go on. To upgrade this database, stop the application and run this script without a phase.
```

How the rule was chosen (choice 4 of the spec says: known by its ledger):

- **A run that was only refused does not count.** It tried no part, so it has no row of a part. Otherwise the refusal itself would be the failed run of this script at the next try, and the database would look repaired.
- **A failed run of this same script does not count.** A second try of the same phase goes on where the first stopped, as before.
- **A run that ended well since ends it:** the full run of the repair, or the script of the release with the mistake after an administrator repaired the rows. The rule looks at runs, not at single parts, so a part that the repair retired or renamed needs no special case.
- **A run whose session was lost** counts like a failed one; the message then says "did not end, begun on".
- **The release of the failed run** is named with its fingerprint where the script knows the name, as everywhere since M7.17.

A full run is not asked: it is the way out. The start check of an application is not changed, so the instances that serve pass it, which every scenario checks while the phase is refused.

After this, all 55 checks of the nine scenarios pass on PostgreSQL 14 of the computer of the session. `npm run test:server` plays them from now on (`npm run test:mistakes:server`).

