---
type: journal
date: 2026-12-23
milestones: [M7.13]
---

# M7.13 Switching rolling upgrades on and off: the trial

The trial of [M7.13](../specs/m7-13-switching-rolling-upgrades-on-and-off.md), by hand, with the commands that existed after M7.15, before any correction. Three projects, each switched on, proven, released with a rename, and upgraded in two phases on a real PostgreSQL (14, started for the trial and removed after it) with the Java runner. The busy project was switched off again, twice.

After the trial: the two corrections of AC-03, eight corrected messages, the script that makes the projects, and the manual with its test. The commands `mig ha enable` and `mig ha disable` are **not built**: the list for the owner is at the end.

## The three projects

| Project | What it is | How it is made |
|---|---|---|
| empty | The `schema/` of the bookshop, an empty `migrations/`, no baseline, no release | copy of `schema/`, a `migace.yaml` |
| busy | The bookshop with its baseline moved to 1.1.0, two snippets in `archive/2026/`, eight active snippets, and the releases 1.1.1, 1.2.0, 1.2.1 and 1.3.0 after the baseline | `mig baseline 1.1.0 --release 1.1.0`, `mig archive`, `mig release 1.3.0` |
| bookshop | The bookshop as it is | a copy |

The release 1.3.0 of the busy project is made by the trial, before rolling upgrades are switched on, and a real database is installed with its script. So that database holds the fingerprint that the release file records, as a database of a team does. The release files of the bookshop itself are written by a generator, and their fingerprints are not those of scripts that anybody could run: see finding 5.

## Switching on

### The empty project

| Step | Command | What happened |
|---|---|---|
| 1 | `mig test`, before anything | "the folder migrations/ of the setting migrations does not exist." Finding 1 |
| 2 | `mkdir migrations`, `mig test`, `mig compile`; the script installs a real database; rows | "Proven with 0 baselines." |
| 3 | `ha: enabled: true` into `migace.yaml`; `mig test` | passes, with the warning for the trigger of `schema/`. No walk. Findings 2 and 3 |
| 4 | `mig ha-baseline` | "HA baseline: none. No release has ha-relevant: true yet. mig release <version> --ha-relevant writes one." Helps |
| 5 | `mig release 1.0.0` | "with ha.enabled a release says whether its instances can be running … Give --ha-relevant or --not-ha-relevant." Helps |
| 6 | `mig release 1.0.0 --ha-relevant` | written; "note: the project has no HA baseline yet. Set it with: mig ha-baseline 1.0.0". Helps |
| 7 | `mig compile`, `mig test` | both stop: "ha.baseline is not set … Set it with: mig ha-baseline <release>. The releases with ha-relevant: true: 1.0.0." Helps |
| 8 | `mig ha-baseline 1.0.0` | "a rolling upgrade is proven from: 1.0.0". Finding 4 |
| 9 | `mig test` | "Proven with 0 baselines." No walk, and no word why. Finding 3 |
| 10 | `mig baseline 1.0.0 --no-llm`, `mig test` | one walk; "Proven with 1 baseline and 1 walk of a rolling upgrade." |
| 11 | a snippet with `column-rename` (book.author to written_by), `schema/` changed; `mig test`; `mig release 1.1.0 --ha-relevant`; `mig compile` | proven and released |
| 12 | the runner with `--phase start` on the real database | refused: "The database is finished at s1:365a…". Finding 5 |
| 13 | the runner without a phase, the application stopped | the rename ran; the database is finished at 1.1.0. Finding 8 |
| 14 | a second rename (review.review_text to body), `mig release 1.2.0 --ha-relevant`, the runner with `--phase start` | "Done: 9 steps ran." Both columns are there |
| 15 | writes as the older version and as the new one, an update of the old column | both columns hold the same in every row |
| 16 | `--phase start` again | "The database is up to date: s1:8d56…". Finding 6 |
| 17 | `--phase finish` | "Nobody checks whether older instances of the application still run: this run is not in a cluster." … "Done: 1 steps ran." Finding 7 |

### The busy project

| Step | Command | What happened |
|---|---|---|
| 1 | `name: bookshop` and `ha: enabled: true` into `migace.yaml`; `mig test` | stops with one line for each of the five release files: "releases/1.1.0.yaml does not say whether instances of the release can be running when the next upgrade starts. Set it with: mig release 1.1.0 --ha-relevant, or: mig release 1.1.0 --not-ha-relevant." Helps; five commands follow. Finding 10 |
| 2 | `mig release <r> --not-ha-relevant` for 1.1.0 and 1.1.1, `--ha-relevant` for 1.2.0, 1.2.1 and 1.3.0 | "changed releases/1.1.0.yaml / ha-relevant: false" |
| 3 | `mig test` | "ha.baseline is not set … The releases with ha-relevant: true: 1.2.0, 1.2.1, 1.3.0." Helps |
| 4 | `mig ha-baseline 1.2.0` | "a rolling upgrade is proven from: 1.2.0, 1.2.1, 1.3.0". Finding 4 |
| 5 | `mig test` | three walks; "Proven with 1 baseline and 3 walks of rolling upgrades." The widening of the order total, of 1.2.0, is a warning: the HA baseline has it |
| 6 | a snippet with `column-rename` (book.author to written_by); `mig test`; `mig release 1.4.0 --ha-relevant`; `mig compile` | proven and released. Finding 17 |
| 7 | the runner with `--phase start` on the real database, which was installed without rolling upgrades at 1.3.0 | "Done: 9 steps ran." The fingerprint of the database is the one of the release file of 1.3.0 |
| 8 | an insert with the old column, an insert with the new one | both columns hold the same |
| 9 | the runner with `--phase finish` (after the detour of "Switching off", second case) | the old column is gone; "finished s1:4bba…" |

### The bookshop as it is

| Step | Command | What happened |
|---|---|---|
| 1 | a real database with the script of the project as it was at 1.2.1; `name` and `ha.enabled`; all four releases `--ha-relevant` | |
| 2 | `mig ha-baseline 1.1.0` | "a rolling upgrade is proven from: 1.1.0, 1.1.1, 1.2.0, 1.2.1". Finding 4 |
| 3 | `mig test` | stops at the build: "migrations/20260615-0900-order-total-bigint.migql.yaml:6:5: error: the views v_order_totals, v_top_customers go for a time … move the HA baseline behind it: mig ha-baseline <release>." Finding 12. Before M7.15 this was a walk that failed with "1.1.0 no longer works" |
| 4 | `mig ha-baseline 1.2.0`, `mig test` | two walks, proven. 1.1.0 and 1.1.1 still say `ha-relevant: true`. Finding 11 |
| 5 | `mig release 1.3.0 --ha-relevant` (the rename of the bookshop), the runner with `--phase start` | refused: "The database is finished at s1:a58f…". Finding 5 |
| 6 | the runner without a phase | the rename ran; finished at 1.3.0 |

## Switching off, in the busy project

| Case | Step | What happened |
|---|---|---|
| A database that is started and not finished | `enabled: false`; `mig compile` | builds, without a word about the keys that stay |
| | the runner with the script without phases | "20261201-0900-book-written-by, part rename-author: already done / Left alone, not installed by MIG-Ace: function mig_sync_book_author(), trigger mig_sync_book_author on book / Nothing to do." The database keeps both columns and the trigger, and holds the fingerprint of the script: the check at the start of the application passes. Finding 14 |
| | `enabled: true` again, `--phase finish` | finishes: the old column and the trigger go |
| Every database finished | `enabled: false`; `mig compile`; the runner | "Nothing to do."; the database holds the new fingerprint; `mig test` proves without walks |
| | a part with `phase: finish` | "error: phase: finish needs ha.enabled: true in migace.yaml. Without it a run does everything at once, and the phase of a part has no meaning." Finding 15 |

## Findings

| | What | Kind |
|---|---|---|
| 1 | A project without a snippet needs an empty folder `migrations/`. The message says that the folder does not exist, not what to do | message |
| 2 | No message names the setting `name`. It matters in a cluster only, where the application proves its setup | to know |
| 3 | With `ha.enabled` and no baseline of the dumps, `mig test` makes no walk and does not say so: "Proven with 0 baselines" | message |
| 4 | `mig ha-baseline <release>` says "a rolling upgrade is proven from: …" before anything is proven. In the bookshop it said so for 1.1.0, and the next command did not even build | message |
| 5 | The first rolling upgrade is refused when the database does not hold the fingerprint of a release of the range. The message names two fingerprints and no release. It happened twice: the database ran a script from before the first release with rolling upgrades (empty project), and the release files do not carry the fingerprints of the scripts that ran (bookshop, whose release files a generator writes). The way out of the message works: one upgrade with the application stopped | message, to know |
| 6 | `--phase start` on a database that is started says "The database is up to date". It is not: `finish` is still to run | message |
| 7 | "Done: 1 steps ran." | message |
| 8 | After a refused `start` and a whole run, the key `phase-run` of the meta table still says `failed`. Nothing reads it; it is the state of the last run of one phase | left |
| 9 | After `mig archive` the script of a project is another one, so its fingerprint is not that of the newest release file. No database is touched by that: each keeps the fingerprint of the script that it ran | to know |
| 10 | The status of every release is one command for each release file | for a command |
| 11 | A release with `ha-relevant: true` that the HA baseline leaves behind, or that stands on another release line, gets no walk, and nothing says so | message |
| 12 | The error for a snippet that takes views away says "move the HA baseline behind it" and does not name the release that has the snippet | message |
| 13 | After switching off, `ha.baseline`, `name` and the keys `ha-relevant` stay. They mean nothing then, and no command says so | to know |
| 14 | The script without phases runs on a database that is started and not finished, does nothing, and stores its fingerprint. The database keeps the old column and the trigger of MIG-Ace for good | to correct, AC-03 |
| 15 | `phase: finish` without `ha.enabled` is an error | to correct, AC-03 |
| 16 | `mig ha-baseline` writes `migace.yaml` again in another spelling: `dialects: [ postgresql ]` | left |
| 17 | A rename that was released without rolling upgrades becomes a rename in two phases for a database that is older than it, once they are on. The walk from 1.2.0 proves it | to know |
| 18 | The warning for a trigger that is not on `ha.triggers.allowed` comes with every command, in full | left |

## What was corrected

Each with a test; the number is that of the finding.

| | Before | Now |
|---|---|---|
| 1 | "the folder migrations/ of the setting migrations does not exist." | "… does not exist. Create it: a project without a snippet has an empty folder." |
| 3 | `mig test` made no walk and said nothing | "note: no walk of a rolling upgrade was made: the project has no baseline of the dumps, and every walk starts at one. mig baseline <name> makes it."; `mig ha-baseline` has the same note |
| 4 | "a rolling upgrade is proven from: …" | "mig test makes a walk of a rolling upgrade from: …" |
| 5 | The refused `start` named two fingerprints | It names the releases too: "Compatible are the releases 1.2.0, 1.2.1 and 1.3.0; this database holds the fingerprint of none of them. It has run another script: one that was built before a release, or one that no release file records." The names come from the release files into the script |
| 6 | `--phase start` on a started database: "The database is up to date" | "The phase start of this script has run on this database: s1:…. The phase finish is a run of its own." In the contract of the runners (case 60), in the reference runner and in the Java runner |
| 7 | "Done: 1 steps ran." | "Done: 1 step ran." |
| 11 | A relevant release outside the range got no word | `mig ha-baseline`: "no walk from 1.1.0, 1.1.1: they have ha-relevant: true and are older than the HA baseline, or on another release line. If no instance of them runs any more: mig release <release> --not-ha-relevant" |
| 12 | "move the HA baseline behind it: mig ha-baseline <release>" | "If no instance of a release before 1.2.0 runs any more, move the HA baseline there: mig ha-baseline 1.2.0." For a snippet that no release has, the sentence is left out: there is no such way |
| 14 | The script without phases ran on a started database and did nothing | It stops before it changes anything: "This database is in the middle of a rolling upgrade: it is started at s1:…, and the phase finish of that script has not run. This script has no phases, because the project has no ha.enabled, and it changes nothing here. Run the phase finish of that script first, which is the script of the project with ha.enabled; then run this one." The same for a database whose `finish` began and did not end |
| 15 | `phase: finish` without `ha.enabled` was an error | The part is built as a plain part. One warning for the whole build: "2 parts have "phase: finish", which means nothing here: the project has no ha.enabled, and a run does every part in the order of the snippets. The first is the part "q"." |

Left as they are: 8, 16 and 18. To know, and so in the manual: 2, 5, 9, 13 and 17.

### Found when the corrections were tried again

The corrected script was run on the database of the trial: the stop of finding 14 works on a real PostgreSQL. That run showed one more thing. The script without phases did not touch the key `phase` of the meta table, so after some upgrades with the application stopped the key still named the script of the last rolling upgrade. A project that switches on a second time would have met "The database is finished at" a release of long ago. Now the script without phases keeps the key in step where a database has it: the database is finished at this script. A database that never had a phase gets no such key.

### The script of every project changed again

The script without phases asks once whether a rolling upgrade is unfinished, and writes "1 step". So the fingerprint of every project changes with this version, as with M7.15. The criterion of M7.8 that such a script has no word of a phase is given up for M7.13-AC-03.

## The projects and the manual

- `node tests/switching/make.mjs <folder>` makes the three projects with the commands of the built `mig` (AC-01). They are not committed: each is made in seconds, and a committed copy would hold release files with fingerprints of a script of yesterday.
- The manual is the page [Switching rolling upgrades on and off](https://migace.openbrod.org/docs/switching-rolling-upgrades/) of the website: two parts, numbered steps. An acceptance test (`tests/acceptance/switching.test.ts`) makes the busy project, follows the page in its order (it writes the files that the page shows, and runs every command of `mig`), and compares what each command prints with the page. `ACCEPTANCE_UPDATE=yes` writes what the commands print into the page.
- The test runs the 14 commands of `mig`. It does not run the three commands of the runner and of `psql` that the page shows: the acceptance stage has no database server. What they print is taken from the trial.

## For the owner: what a command would take over

### `mig ha enable`

| Step of the manual | By hand | What a command would do | What it would ask |
|---|---|---|---|
| 1. The switch | three lines in `migace.yaml` | write them | the name of the setup, for a cluster |
| 1. The triggers | read each trigger, list it | list the triggers of `schema/` that are not accepted | nothing; a person has to read them |
| 2. The status of every release | one command for each release file: five in the busy project, four in the bookshop | one question for each file without a status; without a terminal `--relevant 1.2.0,1.2.1,1.3.0`, and every other release gets `false` | which releases still run |
| 3. The HA baseline | one command | propose the oldest release that is relevant; say which relevant releases it leaves behind (finding 11) | to confirm it |
| 4. The proof | `mig test`, and after a failure a new HA baseline and `mig test` again | try the build and the walks for the proposed HA baseline, and when a snippet stops them, propose the next release with which they pass (findings 4 and 12). This is where a command saves most: in the bookshop it was three commands and one message to read | nothing |
| A project without a baseline of the dumps | found by a missing walk | say so before anything else (finding 3) | nothing |

What no command of `mig` can do: know whether every database holds the fingerprint of a release (finding 5). `mig` has no connection to a database of the team. The script says it when the phase `start` is refused.

### `mig ha disable`

| Step of the manual | By hand | What a command would do |
|---|---|---|
| 1. Every database finished | a query for each database | nothing: no connection. The script stops on a database that is not finished, since this milestone |
| 2. The switch | one line | write it |
| 3. Build and prove | two commands | run them, and name the parts with `phase: finish` |

The command would save one line and say three sentences that the manual says.

### The view of the session

`mig ha enable` is worth a command: it replaces six to eight commands and takes the two places where a person had to read a message and try again. `mig ha disable` is not: the dangerous case is now caught where it happens, in the run. Nothing of either is built.

## What differs from the spec, and what was chosen

1. AC-01: the projects are made by the script and are not committed.
2. AC-01: the HA baseline of the busy project is 1.2.0, the second release after the baseline, as the spec says. The release 1.3.0 is added before the switch, so that a real database can hold the fingerprint of a release file: the release files of the bookshop carry fingerprints that no script has (finding 5).
3. AC-02: in the empty project and in the bookshop the first rolling upgrade was refused, and the trial took the way out of the message. The busy project went through without it.
4. AC-03: "one note for a run" is read as one warning of the build, for all such parts together. The script says nothing of it when it runs.
5. AC-03: the stop also holds for a database whose `finish` began and did not end.
6. AC-05: the test of the manual runs the commands of `mig`, not those of the runner.
7. The bookshop "whose older snippets fail a walk from its first releases" stops at the build since M7.15, with the HA baseline at 1.1.0; the walk is not reached.

## Tests

| Stage | What |
|---|---|
| Fast, `migql` | The script without phases on a started, a finishing, a finished and a plain database; the state of the phases kept in step; the names of the compatible releases in the refused start; `phase: finish` without rolling upgrades; the release in the error for views that go; "1 step" |
| Fast, `databases/postgresql`, and Java | The case 60 of the contract of the runners |
| Fast, `cli` | The messages of `mig ha-baseline`, of `mig test` without a baseline, of a missing folder of snippets |
| Acceptance | The manual, on the busy project |
| By hand | The three projects on PostgreSQL 14 with the Java runner, before and after the corrections |

## Deliberate breaks

The file is `tools/break-series/breaks/m7-13-switching.json`, 34 breaks: 13 in the script (the stop of a script without phases, the state of the phases, the names of the releases, "1 step"), 8 in the compiler, 11 in the commands, 2 in the reference runner. The series noticed all 34 at the first run. The files `m7-6`, `m7-8`, `m7-9`, `m7-12` and `m7-15` name lines that this milestone changed; their texts were brought up to date, and the break of M7.8 for "a finish part needs ha.enabled" became its opposite.

## Found by the workflow

The workflow of the commits of M7.12 and M7.15 failed. Three causes, all corrected with this milestone:

- **A test of the tools made its folder under `/tmp`** (M7.12), which Windows does not have. Corrected at once.
- **The coverage limit.** The lines of the packages were at 98.98 %, and the limit is 99 %. The session had run the fast and the slow stage before every push and not `npm run test:coverage`. Two branches of the last milestones could not be reached and are written without a branch now; three got tests: a release whose snippets cannot be compiled, a walk whose release cannot be reached from the baseline, and the same for the upgrade from the newest release.
- **That last test changed a choice of M7.15.** When the newest release shipped a part that fails on the rows of the baseline, its state cannot be built there. M7.15 made that a failure of the proof. But then the repair of a released mistake could never be proven while it is in the working tree: the proof from the baseline passes with the repaired snippet, and the upgrade from the release fails with the snippet as it was shipped. Now it is a note: "the upgrade from the release 1.1.0 is not proven: the release cannot be reached from the baseline 1.0.0, as the release files have it. …, part halve failed: division by zero". A walk of a rolling upgrade still fails in that case; question 137.
- **A test of the server stage failed once on macOS**: "lock_attempts 0 means no limit" waits a fixed time and counts the attempts, and the runner was slow. It waits longer now.
