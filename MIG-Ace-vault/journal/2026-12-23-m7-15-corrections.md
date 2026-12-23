---
type: journal
date: 2026-12-23
milestones: [M7.15]
---

# M7.15 Corrections after the review of M7.11

The spec [M7.15](../specs/m7-15-corrections.md) is built, after M7.12: the review of M7.11 came when M7.12 was done. All seven criteria have code and tests. Four things differ from the words of the spec; they are below, and in the questions 133 to 136.

**The script of every project changed.** The functions of the script that take objects away are new, so every project gets a new fingerprint with this version of MIG-Ace, and an application with the start check waits for the new script to run once. The committed fingerprint of the bookshop in `tools/fingerprint/` is the new one. This belongs in the notes of the next release.

## Where the code is

| Part | Place |
|---|---|
| What uses a column: views and routines, and what is built on them | `migace_using` in `databases/postgresql/src/script.ts` |
| They go before the part and come back | `migace_clear_views`, `migace_routine_label`, `migace_routine_grants`; the setting `migace.routines` |
| What the build reports | `viewsGoneFor`, `routinesGoneFor` in `migql/generators/postgresql/schema-uses.ts`; `compileSnippet` in `plan.ts` |
| A script without objects still drops | `Plan.shippedObjects`; `ReleaseSet.shippedObjects()`; `objectSections`, `goneObjectSections` in `script.ts` |
| The digests of the texts of a release file | `textDigest`, `sameDigest` in `migql/src/releases/release-file.ts`; the check in `copyProblems` of `releases.ts` |
| The digests of definitions from the objects | `definitionsOf` in `migql/generators/postgresql/released-objects.ts` |
| The upgrade from the newest release | `cli/src/release-proof.ts`; `Proof.released` in `test-command.ts` |
| What a phase of a walk took away | `takenAway` in `databases/postgresql/src/proof.ts`; `nothingTakenAway` in `cli/src/ha-proof.ts` |
| The snippets that no rolling upgrade runs | `ranBeforeRolling` in `cli/src/ha.ts`; `CompileOptions.ranBeforeRolling` |

## Objects that use a column (AC-01)

Before a step that drops a column or changes its type, the run now takes away the functions and procedures whose body PostgreSQL knows, together with the views. PostgreSQL records what a body uses that is written with `begin atomic` or `return`; a body that is a text between `$$` is nothing to it, and such a routine stays.

- **One list for views and routines.** A view can call such a function, and such a function can read a view. `migace_using` follows both, from the column on, and the run drops what it found without `cascade`, in rounds: what nothing else of the list is built on goes first.
- **Nothing else goes with them.** When something outside the list is built on a routine, such as a default of a column, PostgreSQL refuses the drop, the part stops with that message, and nothing has gone. Before, the views went with `cascade`.
- **A routine of `schema/` comes back** at the end of the run, from its definition, with the permissions it had: a grant to a role, and also `execute` that was taken from `public`.
- **Another routine does not come back.** Its definition is written into the log with its permissions (event `routine dropped`), and a notice names it, as for a view.
- **A drop that finds nothing** at the end of the run writes no "does not exist, skipping" any more: what went before a part is only taken out of the ledger.

The test of the server stage is the probe of the review: an older release with a procedure on a column, a newer one that changes the type; and a column that is dropped under a procedure that is gone. The upgrade runs, and the result equals an installed database. Run here as a dry run on PostgreSQL 14.

### What else PostgreSQL ties to a column

Tried on PostgreSQL 14, with one table and one object of each kind:

| What uses the column | A change of its type | A drop of the column | The run |
|---|---|---|---|
| A view | refused | refused | takes it away and brings it back |
| A function or procedure with `begin atomic` or `return` | refused | refused | takes it away and brings it back (new) |
| A view or such a routine that is built on one of these | refused through it | refused | goes and comes back with it |
| A function whose body is a text | allowed | allowed | nothing; a body that no longer fits fails when it is called |
| A rule of another table | refused | refused | nothing: PostgreSQL names it |
| A policy | refused | refused | nothing: PostgreSQL names it |
| A trigger with `when`, or with `update of` the column | refused | refused | nothing: PostgreSQL names it |
| A generated column | refused | goes with the column, without a word | nothing |
| An index on an expression | allowed, the index is built again | goes with the column | nothing |
| A default or a check constraint that calls such a routine | does not use the column itself | | stops the run when the routine has to go |

The four kinds that the run leaves are question 133. A trigger of `schema/` is the one that MIG-Ace could handle, since it installs triggers: but between the part and the end of the run a row would be written without it.

A body can name a column in a way that the build does not see and PostgreSQL does: `(o).total` on a row. Then the run takes the routine away all the same; only the warning of the build is missing.

## The proof starts at the newest release (AC-02)

`mig test` makes one more upgrade for every baseline: the baseline is brought to the newest release with the snippets and the objects of the release files, the script of the working tree runs there, and the result is compared with `schema/`. In the report it has the label `at <release>`. For the bookshop it adds five lines.

The probe of the review is a test: a procedure of the release on a column, and a snippet that changes the type. It passes; with the routines of `migace_using` taken out (a deliberate break) it fails, and only in this upgrade.

Chosen, since the spec leaves it open:

- **Only from a baseline whose own upgrade passed.** What fails from the baseline fails from the release too, and would be reported twice.
- **Not from a release at which a walk of a rolling upgrade starts.** That walk is this upgrade, in two phases.
- **Each newest release**, where two release lines have one each. A baseline that has run more than such a release is beyond it, and is left out.
- **A release file of the form before** lacks the snippets or the objects. Then a note says that the upgrade from the release is not proven, and how to add what is missing. It is no failure.
- **A missing test row on the way to the release** is no finding here: that way is the past.

It costs one more migration for every baseline.

## A view or function that goes for a time, with rolling upgrades (AC-03)

- **The build:** with `ha.enabled` the two findings ("the views … go for a time", "the functions and procedures … go for a time") are errors.
- **The walk:** after each phase, a walk reads from the ledger what the run took away, and fails with the part and the objects. This finds what the build cannot see: an object that only the release has.

Two things were found on the way.

**The error cannot hold for every snippet.** The bookshop widened the total of an order in its release 1.2.0, and two views use that column. With the error for every snippet, the bookshop could not switch rolling upgrades on at all, with any HA baseline: the first try stopped all fourteen slow tests of its walks. But a rolling upgrade never runs that snippet when it starts at 1.2.0 or later. So the error is for the snippets that a rolling upgrade can run: those that the HA baseline does not have. For the others it stays a warning. While no HA baseline is set, the released snippets count as run. The same holds for the state of a release that a walk builds: that way is the past. The message names the way out: move the HA baseline. Question 135.

**In the phase `finish`, a walk cannot get there.** A step takes objects away when it drops a column or changes a type. A change of a type fails the walk earlier, in either phase: `start` breaks the release, and with `phase: finish` the new version does not fit the database between the phases. A drop of a column in `finish` could only take away what is still in the database then, and what `schema/` no longer has is dropped before the finish parts (M7.12-AC-12), while what `schema/` has cannot use a column that `schema/` lacks. The check runs after `finish` as after `start`; the test shows it for `start`, where the finding stands next to "no longer works".

## Release files (AC-04 to AC-06)

- **`digests`** is a new key before `objects`: the digest of the copy of every snippet, by its `uid`, and of the statement of every object, by its kind and name. `t1:` and 12 digits of the SHA-256 of the text. A text that does not give its digest, a text without one, and a digest without a text each say "The release file was edited", with the place. The checksums of the parts are checked first, so an edited statement is still reported with its part.
- **The key is part of format 2**, without a new number: format 2 came with M7.11 and has reached no release of MIG-Ace. A release without snippets and objects has no key. Question 136.
- **The digest found a mistake of M7.11 at once:** the copy of a snippet lost the spaces at the end of its last line. The writer keeps them now.
- **`definitions` from `objects`** (AC-05): a walk takes the digests of a release that was made without `ha.enabled` from its objects. The note "not checked" is left for a file of the form before. The four release files of the bookshop are checked now.
- **The message for an unknown key** names the keys of format 2 (AC-06).
- The JSON Schema of a release file has the key.

Tests that edited a copy in a release file by hand, to get a state of a release without test rows, now write the file again with the tool: the edit is found otherwise.

## The last object leaves `schema/` (AC-07)

A script without objects drops what the ledger records when a release file of the project has objects, or digests of definitions; otherwise it says nothing of objects, as before. The plan of a release looks at the release and those before it. "Byte for byte what it was" holds for this change: the test compares the script of a project that never had an object with and without release files. The functions at the head of every script changed with AC-01.

## What differs from the spec, and what was chosen

1. AC-03: the build reports the error for the snippets that a rolling upgrade can run, not for every snippet. Question 135.
2. AC-03: the walk checks both phases; a test can only reach the phase `start`.
3. AC-04: one key `digests`, in format 2. Question 136.
4. AC-02: the choices above.
5. AC-01: views are now dropped without `cascade`, like the routines.
6. The replacement of a view at the end of a run still uses `cascade`, and takes a function with a body in SQL that reads the view with it. Not part of this spec; question 134.

## Tests

| Stage | What |
|---|---|
| Fast, `migql` | The routines that go and come back, on PGlite; what the build reports; the digests of a release file and every way to edit one; the digests of definitions; a script without objects; the plan of a release |
| Fast, `databases/postgresql` | What a run took away, from the ledger |
| Fast, `cli` | The upgrade from the newest release; the walk that takes objects away; the build with and without a snippet of the HA baseline |
| Slow, `cli` | The walks of the bookshop, with the digests from its objects; the bookshop from its first release stops at the build |
| Server | The probe of the review, as an upgrade and as a second run. Dry run on PostgreSQL 14; the workflow runs it on 18 |

Not run here: the Java and Gradle tests, and the tests on a cluster. Nothing of them changed.

## Deliberate breaks

The file is `tools/break-series/breaks/m7-15-corrections.json`, 76 breaks: 18 in the script for the routines, 6 in what the build reports, 7 for rolling upgrades in the build and the commands, 7 for a script without objects, 21 in the release files and the digests of definitions, 12 in the upgrade from the newest release, 5 in the walk and in what a run took away. One of them runs the test of the server stage, on the PostgreSQL 14 of this computer. The series noticed 74 at first. The other two:

| Break | What it showed | What was done |
|---|---|---|
| Without an HA baseline, every snippet can run in a rolling upgrade | No test had a project with `ha.enabled` and no HA baseline yet | The test of switching on compiles in that state too |
| The state of the release is built without the test rows of its snippets | No test looked at the rows of that database | The test counts the orders in its dump |

After these two tests all 76 are noticed. The files `m7-4`, `m7-9`, `m7-11` and `m7-12` name lines that this milestone changed; their texts were brought up to date.

## Corrected with M7.13

- The workflow of this commit failed at the coverage limit (lines 98.98 %, limit 99 %); the session had not run `npm run test:coverage` before the push. Corrected with the commit of M7.13; see its journal.
- One choice of AC-02 changed there: a newest release that cannot be reached from the baseline, because it shipped a part that fails on the rows of the baseline, is a note and no failure. Otherwise the repair of a released mistake could not be proven while it is in the working tree.

## Questions

Questions 133 to 136 in [Open questions](../questions/open-questions.md).
