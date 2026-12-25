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
FAILED: The upgrade of this database to another release failed and was not repaired: 20261201-0900-book-copies, part fill-copies failed on 2026-12-25 17:58 UTC, in a run of the script 1.5.0 (s1:1c55c53e…). A rolling upgrade does not start from what that run left. The instances of the application that run now are not touched and go on. To upgrade this database, stop the application and run this script without a phase. Or, if what stopped that run is gone, finish the upgrade to that release with its own script first.
```

How the rule was chosen (choice 4 of the spec says: known by its ledger):

- **A run that was only refused does not count.** It tried no part, so it has no row of a part. Otherwise the refusal itself would be the failed run of this script at the next try, and the database would look repaired.
- **A failed run of this same script does not count.** A second try of the same phase goes on where the first stopped, as before.
- **A run that ended well since ends it:** the full run of the repair, or the script of the release with the mistake after an administrator repaired the rows. The rule looks at runs, not at single parts, so a part that the repair retired or renamed needs no special case.
- **A run whose session was lost** counts like a failed one; the message then says "did not end, begun on".
- **The release of the failed run** is named with its fingerprint where the script knows the name, as everywhere since M7.17.

A full run is not asked: it is the way out. The start check of an application is not changed, so the instances that serve pass it, which every scenario checks while the phase is refused.

After this, all 55 checks of the nine scenarios pass on PostgreSQL 14 of the computer of the session. `npm run test:server` plays them from now on (`npm run test:mistakes:server`).

## AC-07: the line of a part that was edited

A part that ran with its old text is not run again. The script said so before, with the two checksums. Where the snippet says why it changed, the line now ends with the reason:

```text
20261201-0900-book-copies, part fill-copies: already done, in another version than this script has (ran v1:2060bd1b…, now v1:a362900f…), and not run again. Changed: A book with the price 0 stopped the part.
```

The reasons stand in the script as one value, by the `uid` of the snippet. A project without a `changed` has the script it had. The script of a release that had such a snippet has another fingerprint now: of the bookshop that is the release 1.2.1, whose release file is written again. The script of the bookshop of today has no such snippet, because the one of 1.2.1 is in the archive, so the committed fingerprint of `tools/fingerprint/` is as it was.

## AC-08: the proof plays the broken installation

`mig test` makes one more upgrade for each part at which an installation may be broken that the working tree repairs (`proveBrokenInstallations` in `cli/src/release-proof.ts`). For the newest release and each baseline whose own upgrade passed:

1. The state of the release is built from the release files on the baseline, as for the upgrade "at <release>", with one change: the part fails at its first statement, whatever the rows are. So the parts before it ran with the text of the release, and the ledger holds the failed try as a real run leaves it.
2. The script of the working tree runs on it in full, as on an installation whose application was stopped.
3. The result is compared with `schema/`, and the script runs a second time.

The report, for the scenario `divide-by-zero`:

```text
broken     broken at 20261201-0900-book-copies, part fill-… ok
  broken at 20261201-0900-book-copies, part fill-copies: the release 1.5.0 on baseline 1.0.0
broken     migrated: 1 snippet, 1 part                      ok
broken     test data: no rows                               ok
broken     compared: A = B                                  ok
broken     run again: nothing left to do                    ok
```

A failed one ends the proof with "Not proven: the upgrade of a database that is broken at <snippet>, part <part> failed." A project without a repaired part starts no database for this.

**Which parts.** The spec says: every part that the working tree changed or retired. The scenarios showed three more, and the session added them. Each is a choice of the session, question 153:

- **A part whose `expect-rows`, `batch` or checks alone changed.** These are not in the checksum of a part, so the guard does not see such an edit. But an author edits how a released part runs because it failed somewhere (scenario `expect-rows-cancel`).
- **The released part that follows a part which the working tree added to the snippet.** The new part prepares what the next one failed on (scenario `check-stock`: a part that sets a negative stock to 0, before the check constraint).
- **Every part of the snippet behind one of these.** The part that fails is not always the part that was wrong (scenario `mandatory-price-class`: the part that fills the column was wrong, and the mandatory rule behind it is what failed).

**Limits, as built:**

- The part fails at its first statement. A part of several statements, such as a rename in two phases or a part with `batch`, can fail later in reality, with some of its statements done.
- The state is the one of a full run that failed. In a project with rolling upgrades, a phase `start` that failed has run no part of a later snippet either, but a phase `finish` that failed has run the `start` parts of every snippet. The second is not played by the proof; the scenarios play it on the server.
- The test rows of the snippet that ran in part are left out, as in every run with test data ("only some of its parts are done"). So rows that show the mistake reach this upgrade only where the part that failed is the first of its snippet, or where they are rows of a new snippet. The coverage rule is not asked in this upgrade: it was asked where every snippet ran whole.
- A baseline that has run the part gets no such upgrade: no installation of it failed there.

## AC-10: the state of a release cannot be built

A walk of a rolling upgrade starts at the state of its release, which is built from the release files on the baseline. When a part that the release shipped fails there:

- **The working tree repaired that part:** the walk is not made and not counted, and the proof goes on. A note says why, and that the steps "broken at <snippet>, part <part>" stand in for the walk.
- **The working tree has the part as it was shipped:** the walk fails, as before, and the message now says that the state cannot be built, that rows which show a mistake of a release belong to the test data of the changed part or of a new snippet and not to the baseline or an older snippet, and the way out for a release that no instance runs any more (`mig release <release> --not-ha-relevant`).

## What the proof of the repairs found in the scenarios

The part of a scenario that needs no server is `tests/mistakes/proof.slow.test.ts`, in the slow stage (`npm run test:mistakes:slow`, 87 seconds on the computer of the session, the scenarios side by side): the proof of the project with the mistake passes, the proof of the repair passes without a warning about the snippets of the scenario, and it holds the upgrade "broken at" the part of the mistake. `npm run test:server` plays the installations (46 checks, 81 seconds).

- **A `when` must be false again after the run.** The repair of `mandatory-price-class` had a new snippet under `when: column book.price_class exists`. On a database that was never at the release, the condition is false when the snippet comes, so the part is left out, and true in the next run, so the part runs then. The proof says "the second run did something". The condition that fits is `column book.price_class is nullable`: true only between the two parts of the mistake. This goes into the guide page.
- **An edit of `expect-rows` alone needs no `changed`,** and one that is given has no effect and gets a warning. The scenario `expect-rows-cancel` lost the line.

## AC-11: the two pages of the guide

- For developers: `website/src/pages/docs/shipped-a-mistake.md`, "A release shipped a mistake": the mistake, the three installations, the repair, what the proof does with it, what each installation prints, the kinds of repair, the rule for a `when`, and where the rows go.
- For hosts: `website/src/pages/docs/host/upgrade-failed.md`, "An upgrade failed": what they see, that the old version goes on, what to tell the developers, the two steps of the upgrade to the repair, and the case that they repaired the rows themselves.

Both show the scenario `divide-by-zero`. A block of code that the scenario stands behind has the comment `<!-- scenario divide-by-zero: <what> -->` before it. The slow test compares the two snippets word for word and finds the lines of the proof in what `mig test` printed; the server test finds the commands and the lines of the runner in the transcript of the installation, in their order. The connection of the runner, a time and the digits of a fingerprint or a checksum may differ (`tests/mistakes/pages.ts`, with tests in `tools/mistakes/`).

The repair of that scenario got a row of `testdata-before` with the price 0: the mistake as a test, as the page tells the developer to write it.

`tests/mistakes/README.md` says how to add a scenario in ten minutes, with the whole form.

## The workflow after the first push of M7.18

Two things failed there, and both are corrected:

- **A test of the tools imported a file of the website** (`website/src/lib/nav.ts`, the navigation, for M10.1). The website is a project with its own install, and its tsconfig names a package of that install, which a computer that runs the tests of the tools does not have. The test now turns the text of the file into JavaScript itself (`loadNav` in `tools/website/pages.ts`). Tried with the install of the website moved away.
- **On Windows the coverage of statements was 98.98 %,** below the limit of 99 %. Windows covers about four statements fewer than Linux. Ten tests were added for paths of the proof that had none: the list of repaired parts as a unit, a path that fails at its last step, a baseline that cannot be loaded for a path and for a walk.

## A lock or a lost session is a broken installation too

The scenario `lock-held` has no mistake in a snippet: a report held a lock, and the part gave up at its limit. By the rule of AC-09 this database is broken like the others, and the phase `start` of a later release is refused there. That follows the decision, and it keeps the rule simple: the script cannot know why a part failed.

But the way out that the message named, a run with the application stopped, is more than such a database needs. The other way is tested by the installation `repaired-by-hand` of every scenario: finish the upgrade to the release that failed, with its own script, and the next rolling upgrade is a normal one. The message now ends with that second way: "Or, if what stopped that run is gone, finish the upgrade to that release with its own script first." The page for hosts has a section for it. Question 154 asks whether the owner wants more than the sentence.

## The tests, proven by breaks

Forty deliberate breaks, in a copy of the repository, in four files of `tools/break-series/breaks/`: `m7-18-script.json` (the refusal and the line of an edited part, 11), `m7-18-parts.json` (the list of repaired parts and the reader of the pages, 15), `m7-18-proof.json` (the upgrade of a broken installation, 10) and `m7-18-walk.json` (a release whose state cannot be built, 4). The first run missed six. One was no break. The other five each showed a case without a test, and each got one:

- a part that the release had retired and that is retired still is no repair;
- a part with a condition that is false on the rows of the proof is played as failed all the same;
- the coverage rule is not asked in the upgrade of a broken installation: the first test for it could not fail, because another snippet of its project filled the table again;
- one failed upgrade is named as one in the last line;
- no such upgrade starts from a baseline whose own upgrade failed.

After that, all forty are noticed.

## The checks before the push

On the computer of the session, on 2026-12-25: lint clean; the coverage run with both stages of the packages, 4,444 tests, lines 99.15 %, statements 99.09 %, branches 94.63 %, functions 99.23 %; the tests of the tools 221, of the extension without VS Code 14, the acceptance tests 22 and 9; the proofs of the scenarios 32; the tests of the installed package 20; the scenarios on PostgreSQL 14, 52; the other tests on a real server, as a dry run on PostgreSQL 14, 86. Not run, because nothing of theirs changed: the Java runner, the Gradle plugin, the tests in VS Code, the samples and the tests with a cluster.

## What is not built, and what the owner may want to look at

- Questions 152, 153, 154 and 155.
- The proof plays a part that fails at its first statement, in the state of a full run. A part of several statements that fails later, and a phase `finish` that fails after the `start` parts of later snippets have run, are played by the scenarios on the server only (question 153).
- The message of a refused phase ends, in the runner, with "Stopped. Nothing after the failed part was run.", which is the line of the runner for every run that stops. On a refusal no part failed. The line is as it was.
- A second run of the runner on a database that is finished sends nothing, because the fingerprint says that the database is up to date. So the scenarios on the server cannot see a script that is not repeatable; the proof sees it, and did (the `when` of `mandatory-price-class`).

