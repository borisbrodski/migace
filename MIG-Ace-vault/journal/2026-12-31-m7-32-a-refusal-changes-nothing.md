---
type: journal
date: 2026-12-31
---

# M7.32 A refusal changes nothing

By the coder. Spec: [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md). **AC-01 is built, and of AC-02 the list.** The test on a server that plays every refusal of the list is the next step. This note grows with the spec.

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

**Not built yet:** the test on a server that plays each refusal by the runner and by `psql`, on a database at a release with and without phases, and holds the dump, the meta table, the start check and the next allowed step.

