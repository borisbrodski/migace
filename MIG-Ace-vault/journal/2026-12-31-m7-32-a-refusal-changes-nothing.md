---
type: journal
date: 2026-12-31
---

# M7.32 A refusal changes nothing

By the coder. Spec: [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md). **AC-01 is built, and of AC-02 the list and the plays of fifteen refusals on a server.** Six refusals still wait for their play. This note grows with the spec.

## AC-01 A run that is refused because the database is too old

A script refuses a database in two places. Before the row of its run exists it ends with an error, and leaves nothing: an older script, a replica, an empty schema without `install`, a parameter that it does not know. Behind that row it could only do what a failed part does: set the mark of a failure. So a refusal there was recorded as a failed run, and the end of the run wrote `failed` under the key `run` of the meta table, which the start check of the installed application reads. Two refusals are of this second kind: **a database that is too old for the script**, because a snippet that it would need is archived, and **a phase that is not allowed** on this database.

- **A refusal has a function of its own,** `migace_refuse` in `databases/postgresql/src/script.ts`: it stops the run as a failure does, writes the event `refused` into the log, and marks the run as refused.
- **The run has the outcome `refused`** (`REFUSED_OUTCOME`), and its end writes nothing into the meta table: the keys `run`, `phase` and `fingerprint` are what the run before left. The last lines are as before, `FAILED: …` and `Stopped. No part was run.`, and a runner ends with the same error.
- **Both refusals use it.** The spec names the database that is too old; a phase that is not allowed was the same defect, and AC-02 asks for every refusal anyway.
- **Not changed:** a snippet whose part cannot be placed, because the ledger has a part that the script does not know. That stop can come behind parts of other snippets that ran in the same run, so it is not a refusal in this sense; it is on the list for AC-02 to decide.

### Tests

- `migql/test/script/archive.test.ts`: a database at a release, the script of a later release that has archived a snippet which the database never ran. After the refusal the meta table is what it was, the run is `refused`, no run is `failed`, the script of the installed release still finds nothing to do, and a script that fits runs.
- `migql/test/script/phases.test.ts`: the test of a phase behind a refused run holds the same for a refused phase.
- Deliberate breaks: `tools/break-series/breaks/m7-32-a-refusal-changes-nothing.json`, six, all noticed. Four entries of older lists had lost their text and are repaired.

Run here: the fast stage, the scenarios of a release with a mistake in both stages, and the whole server stage as a dry run on PostgreSQL 14 (152 and 68 tests).

## AC-02, the first half: the list

`REFUSALS` in `databases/postgresql/src/script.ts` names every way in which a script ends without trying a part or an object, twenty-one of them, each with a sentence. The script has the line `-- refusal: <name>` before the statement of each. Two tests in `migql/test/script/archive.test.ts` hold the two together:

- every name in a script is one of the list, and every name of the list is in a script, with and without phases;
- a statement that ends a run and has no name is a failure of a part or of an object, and the test has these as a fixed list of sixteen. **A refusal that somebody adds without a name changes that list, and the test fails.**

What the list found by being written:

- **Four of the twenty-one are ends of a dry run,** not refusals of a run: a run is going on, the user may not make temporary objects, the ledger has an older format, the schema is empty and the run would install. They end the script before a part, so they are on the list, and the test on a server has to hold for them what it holds for the others.
- **A part that cannot be placed** (the ledger has a part of a snippet that the script does not know) still ends as a failed run. It can come behind parts of other snippets of the same run, so its run is not always one that changed nothing. It is on the list so that the test on a server decides it with a play.
- **The three refusals behind the start of a run** (too old, a phase that is not allowed, an upgrade that failed and was not repaired) are the ones that AC-01 changed. All others end before the row of the run exists.

Three more deliberate breaks, for the list, are in the file of AC-01; all noticed. The lines with the names split seven older break entries in two, which are repaired.

## AC-02, the second half: the plays on a server

`migql/test/server/refusals-on-server.test.ts`. A database at release 1.4.0, in a project without phases and in one with, and the script of 1.5.0. Each play makes a refusal by the reference runner and by `psql` and holds four things: the columns, the views and every table of the ledger but the runs and the log are what they were, row for row; no run is `failed`; the start check of the installed version passes, asked with the Java runner and `--check`; and the next step goes through, the phase `start` of 1.5.0 or its full run.

**Nine of the twenty-one refusals are played so, in 31 tests:** a parameter that is not known; a value that a parameter does not take; a setting that `migace.parameters` does not name, and a parameter without a value (both with `psql` alone: a runner names every parameter that it sets); a session that holds the lock of a run already; an older script; an extension that the database does not have; a database that is too old; a phase that is not allowed (with phases alone).

**The test found a second change that a refusal made.** A run that was refused behind its start still recorded the snippets of its script in the ledger: the new snippet as `pending`, and a new time at every snippet that was there. The rows of a script that was refused have no business in the ledger of a database. A refused run records no snippet now (`migace_snippet`); a test of the script holds it, and one more deliberate break.

**Six more are played with checks of their own,** because their database is not at a release or because they end a dry run: an empty schema without `install` and a dry run of an install (no table at all afterwards, not one of the ledger, and the install goes through); a schema with objects and no ledger; a ledger of a newer format; a script without phases in the middle of a rolling upgrade (the next step is the phase `finish`); a dry run while a run goes on. None of them changed anything. That makes **fifteen of twenty-one, in 53 tests.**

**Six wait,** and the last test of the file names each with its reason, so that none is forgotten: the list of the script and the three lists of the file must together be the same.

- *Another session* and *a replica* are played by older tests on a server, not with the checks of this file.
- *A dry run without the right for temporary objects* and *a dry run on a ledger of an older format.*
- *An upgrade that failed and was not repaired:* the run before failed for real, so the start check fails before and after.
- *A part that cannot be placed* still ends as a failed run. The test of M9.2-AC-02 holds exactly that, so it is question 178, with the recommendation to make it a refusal where no part ran before it.

These six are what is left of AC-02.

**Later on 31 December, two more:** *a dry run on a ledger of an older format* is played in the file, with the checks of the others, which makes sixteen, in 57 tests; and *a dry run without the right for temporary objects*, which needs a user of its own, is played in `dry-run-on-server.test.ts`, where the test now also holds that nothing is changed and that the dry run goes through once the right is given. **Four wait:** *another session* and *a replica*, which older tests play on a server without the four checks of this file; *an upgrade that failed and was not repaired*; and *a part that cannot be placed*, which is question 178.

## AC-03 The script of a release is the script of its commit

**Built.** The finding of the review is a test now and was seen: a released snippet is edited with `changed: <reason>`, `mig release` moves the reason into the release file, and `mig compile` a moment later gave a script with another fingerprint, because the snippet no longer has the reason and the script has it in its text.

- **A script takes the reason from the release files** where the snippet does not give one: `ReleaseSet.reasonOf` in `migql/src/releases/guard.ts`, the newest release that recorded an edit of the snippet, found on the same walk as the newest record of a snippet (`newest`, which `current` uses too now). A reason in the snippet, for an edit that no release has yet, wins.
- **`mig compile` right after `mig release` gives the script of the release:** the fingerprint of the release file, and the line `-- @migace release <version>`, which the command already writes for a script whose fingerprint a release file has.
- **The bookshop shows it.** Its release 1.2.1 records an edited snippet, `order-status`, with a reason. The script that the commands build for the bookshop has that reason in its text now, and another fingerprint: `tools/fingerprint/bookshop-migration-script-pg.json` and the expected script of the acceptance tests are written again. The release files of the bookshop did not change: each was made with the reason still in the snippet, so its fingerprint was the right one all along.

Tests: two in `cli/test/release-command.test.ts`. Deliberate breaks: `tools/break-series/breaks/m7-32-the-script-of-a-release.json`, three, all noticed. One entry of `m7-1-release-files.json` followed the shared walk.

## AC-04 `mig release` proves it before it ends

**The first half is built.** After it has written the release file and taken the reasons out of the snippets, `mig release` builds the script once more from the files as they are now (`fingerprintOfTheProject` in `cli/src/release-command.ts`). Another fingerprint than the one of the release: the release file is removed, the snippets get their text of before, and the command ends with the code 3 and both fingerprints, as a defect of MIG-Ace. A dry run writes nothing and proves nothing. A project that does not build after the release for a reason which the release itself names (rolling upgrades, the first relevant release, and no HA baseline yet) is not stopped: the next command says it.

**The proof found a defect on its first day.** In a project with rolling upgrades, a release without a change has the script of the release before it (M7.17-AC-01). Where such a release is *not* relevant, the build afterwards did not see that the working tree is at its release, because it looked only at the releases of the range, and it wrote a script with another fingerprint, which named the release before as one from which a rolling upgrade may start. `atItsRelease` in `cli/src/ha.ts` looks at every newest release now. A first repair went the wrong way, gave such a release a script of its own, and two tests of M7.17 said so.

Tests: three more in `cli/test/release-command.test.ts`. Deliberate breaks: the same file of breaks, nine in all, all noticed. Two older entries followed the changed lines.

**The word of `mig compile` is built:** where the fingerprint of its script is that of a release file, the command ends with the line `This is the script of the release <version>.`; the page of switching rolling upgrades shows it. **The error is not built and is question 179:** a release file holds neither the tables of `schema/` nor the version of MIG-Ace, so the command cannot know that nothing differs, and every new version of MIG-Ace would make the error wrong at every tag.

## AC-05 The four cases, and the page

**Built.** One test of `cli/test/release-command.test.ts` plays the four: a new snippet and nothing special; another `doc` in a released snippet; an edited part with `changed`; a renamed snippet with `changed`. Each holds three fingerprints as one: what `mig compile` gives before the release, what the release file has, and what `mig compile` gives afterwards, with the name of the release. The third case fails without AC-03. The page of the commands has the sentence about which script is the one of a release.

**How the first sentence of AC-05 was read:** the committed fingerprint of `tools/fingerprint/` is that of the bookshop, and the bookshop has a release with a `changed` line, 1.2.1 with `order-status`. Since AC-03 the reason of that release is in the committed script, so a change of MIG-Ace that loses it fails the test of the fingerprint. No second file was added. If the review meant a fingerprint of the bookshop *at* its release 1.2.1, that is one more file and a small test.

## AC-24 The first query answers only for a database at rest

**The query is built, with M7.33-AC-09, which is the same query.** The query behind `-- @migace stored-fingerprint` is one for a script with phases and for one without (`storedFingerprint` in `databases/postgresql/src/script.ts`). It gives a fingerprint only where the last run that tried a part ended well, a whole run (key `run`) and a run of one phase (key `phase-run`) alike; in every other state a runner sends the script, and the script says what is to do. A script without phases reads the state of an upgrade too now: on a database on which a later release has started, it is sent, and gives the refusal of M7.31.

- Seen failing first, seven tests in `migql/test/script/phases.test.ts`: a database finished at the script whose last whole run failed, is running or gave up at a lock; a failed run of one phase, asked as `start`, as `finish` and without a phase; the script of a release without phases after a later release has started.
- The fingerprint of every script changed, because the line of the query is part of what the fingerprint is the digest of. The release files of the bookshop and of the Spring Boot sample, 1.1.0 to 1.2.1, have their new fingerprints, and nothing else changed in them.
- Deliberate breaks: `tools/break-series/breaks/m7-32-at-rest.json`, five, all noticed after one more test; seven older entries followed the new text.
- The whole server stage on the PostgreSQL of this computer: 205 pass. The scenarios of `tests/mistakes/` on a server: 68 pass. Slow stage and the tests of the Java runner pass.

**The test of the three that ask is built:** `migql/test/server/after-a-failed-run.test.ts`, on a server, with the Java runner as a host calls it. Five states, each with the last run failed at a part by a division by zero: without phases; with phases after a run without a phase, after a phase `start`, after a phase `finish`, and on a database that was finished when `--decide-again` reached a part that then failed, which is the case of the finding. In each, `status` names the part and the check does not let an application start; the row is repaired; and the same step is given again in three ways: as the command of the runner, with the packed script, and by `psql`. The part runs, the check passes, and a third call finds nothing left. Fifteen tests.

- **Two things to know.** The table of states is in the notes of the tester, which the coder does not read; the states are those that the criterion names. And "by the library" is played by the packed script: `--packed` sends the script through `MigAce.forSchema(…).migrateIfRequired()`, `migrateStart()` and `migrateFinish()`, which is what an application calls.
- **After a failed phase `finish` the check passes,** and the test holds that: the schema of the new version is whole then, and its instances serve. What is left is said by `status`.
- **The break of the finding is noticed by this test:** a first query that does not look at the last whole run. The break of the last run of one phase is not, because in these states the key of the phases already keeps the runner from its answer; that condition is for M7.33-AC-09, an older script after the failed `start` of a later release, and its test is in `migql/test/script/phases.test.ts`.

**Not built yet:** the play of M7.33-AC-09 with the three runners on a server.

