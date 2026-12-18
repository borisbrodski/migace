---
type: spec
status: open
milestone: M6.5
---

# M6.5 Corrections after the review of M5.5 to M6.4

## Goal

The four findings of the [review of 18 December](../journal/2026-12-18-review-of-m5-5-to-m6-4.md) are corrected:

- The lists of the functions that come with PostgreSQL come from the packages of the PostgreSQL project, one list for each version from 15 to 18.
- The command package has a mutation score.
- A developer's test run takes minutes again, and the workflow runs no test twice.
- A series of deliberate breaks never touches the working copy.

The spec needs no answer of the owner. It comes before M7.1.

## Non-goals

- Fewer round-trip cases. Every case stays.
- A list of functions for PostgreSQL 19. It comes when MIG-Ace's PGlite brings 19.

## Builds on

- [Answers after M4.7](../decisions/answers-after-m4-7.md), fifth round: native SQL is checked against the functions of the lowest version that the project runs on; "two lists for now". **[decided]**
- [M4.8](m4-8-corrections.md), AC-11: the committed lists and their server test.
- [Stable state and release](../engineering/stable-state-and-release.md) and [Coding rules](../engineering/coding-rules.md).
- [Test concept](../testing/test-concept.md): no test needs Docker; the workflow runs on Linux, Windows and macOS.

## Acceptance criteria

### The lists of built-in functions

- **M6.5-AC-01** `migql/generators/postgresql/built-in-functions.ts` has a list for each of PostgreSQL 15, 16, 17 and 18. Each is written by `tools/postgresql-functions.mjs` from a server of the packages of the PostgreSQL project (the PGDG apt repository), not from the packages of a distributor. The journal names the exact version of each server.
- **M6.5-AC-02** The name `binary_upgrade_set_next_attribute_versions` is in no list. The journal says where the list of 15 came from and which other names left with it.
- **M6.5-AC-03** A job of the workflow, on Linux, installs 15, 16, 17 and 18 from the PGDG repository, writes the lists again, and fails when the file changes. It runs with the nightly run and by hand, not on every push.
- **M6.5-AC-04** The server test of the lists runs in that job for all four versions. On a server whose list has names that the server lacks, the test still fails, and its message says that the server may be a build of a distributor and names its `version()`.
- **M6.5-AC-05** A project is checked against the list of its `postgresql.version`. A version below 15 is an error of the setting; a version above the highest list takes the highest list. The message of a refused call names the version of the project: `which PostgreSQL 16 does not have`.
- **M6.5-AC-06** A test for each version: a function that is new in it is accepted from it on and refused below (for example `any_value` from 16 and `uuidv7` from 18, and one that is new in 17). The journal names the functions chosen.
- **M6.5-AC-07** The list of 18 is still exactly the list of the PGlite of MIG-Ace; the test of M4.8 stays.

### Mutation testing of the command package

- **M6.5-AC-08** `npm run test:mutation:full` includes `cli/`, and one full run of it is done. The journal has the score, the time it took, and the survivors by file.
- **M6.5-AC-09** The page How MIG-Ace is tested and the README show the score of the command package with its date, next to the four others.
- **M6.5-AC-10** Survivors that show a missing test get the test. Survivors that are equal to the original are listed in the journal with the reason. The score that is published is the one after these tests.
- **M6.5-AC-11** The journal of a full mutation run names the commit, the packages and the date, so that a later reader can tell what a score on the website covers. [Stable state and release](../engineering/stable-state-and-release.md) asks for this note.

### The time of the tests

- **M6.5-AC-12** The tests are in two stages. `npm test` is the fast stage: everything that runs today, without the round-trip cases of `mig make` and without the tests that run the whole command on the bookshop more than once. `npm run test:slow` is the rest. `npm run test:all` runs both.
- **M6.5-AC-13** `npm test` takes at most three minutes on the Linux runner of the workflow. The journal has the times of both stages on the three systems, before and after.
- **M6.5-AC-14** No test is removed and no case of the round-trip test is dropped. A test of `tools/` counts the tests of both stages and fails when a test file belongs to neither or to both.
- **M6.5-AC-15** `npm run test:coverage` runs both stages in one run, with the limits of today. The workflow runs the coverage run and no longer `npm test` before it: no test runs twice in a job.
- **M6.5-AC-16** The round-trip harness reuses what does not change between its cases and variants, for example the parsed services of MigQL and the installed schema *before* of a case, where that makes a case faster without making two cases depend on each other. The journal says what was reused and what it saved.
- **M6.5-AC-17** [Coding rules](../engineering/coding-rules.md) and `CLAUDE.md` say when each stage runs: the fast stage in every TDD cycle and before every commit; the slow stage before every push, and always after a change of `cli/src/make/`, of the model, of the reader or of the generators.
- **M6.5-AC-18** The workflow on a push takes at most 25 minutes on its slowest system. If that is not reached, the journal says what takes the time.

### Deliberate breaks

- **M6.5-AC-19** [Coding rules](../engineering/coding-rules.md) has the rule: a series of deliberate breaks runs in a copy of the repository, never in the working copy; a session ends with a clean `git status` or says in its last note what is not committed and why.
- **M6.5-AC-20** A tool in `tools/` runs a series for any package: it takes a file of breaks (a name, a file, a text, its replacement) and a test command, copies the repository, applies one break at a time, runs the command, and lists the breaks that no test noticed. `tools/break-the-script.mjs` uses it. The tool refuses a text that occurs more than once or not at all.
- **M6.5-AC-21** The breaks of M6.3 and M6.4 that the journal describes are committed as files of that tool, so that they can run again.
- **M6.5-AC-22** A pre-commit hook in `tools/git-hooks` refuses a commit while a marker file of a running series exists in the working copy; the tool never writes one there, the hook guards the work by hand.

### The `doc` of a generated part

- **M6.5-AC-23** The machine setting `make.doc` has the values `short`, the default, and `full`. It has the sources of M5.1: an option `--doc`, `MIGACE_MAKE_DOC`, the local file, `migace.yaml`, the user file. `mig config` shows it. See [Answers after M6.4](../decisions/answers-after-m6-4.md).
- **M6.5-AC-24** With `short`, the `doc` of a generated part is the sentence of the change alone. With `full`, it is as today. A `doc` of an LLM (M6.2) is not changed by the setting.
- **M6.5-AC-25** The script writes, in the comment of every part whose statement is a construct or an action of MigQL, the text for administrators of the construct after the `doc`, unless the `doc` already contains that text. The notice of a failed part has it too. No checksum changes, and the format of the script stays 1.
- **M6.5-AC-26** The bookshop's parts keep the sentence written for their case and lose the copied text of the construct. The expected script changes only in comments and in the description argument of `migace_begin`.

## Open points

- Flexible configuration as a whole waits for a talk with the owner.
