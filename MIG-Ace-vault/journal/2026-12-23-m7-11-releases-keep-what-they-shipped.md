---
type: journal
date: 2026-12-23
milestones: [M7.11]
---

# M7.11 Releases keep what they shipped

The spec [M7.11](../specs/m7-11-releases-keep-what-they-shipped.md) is built. A release file holds the snippets of its release and the views, functions, procedures and triggers of its `schema/`; the guard, the proof of rolling upgrades, `mig test --path` and `mig baseline --release` read them from there, and none of them asks git.

## Where the code is

| Part | Place |
|---|---|
| The form of the file, its writer and its reader | `migql/src/releases/release-file.ts` |
| The check of the copies against the checksums | `migql/src/releases/releases.ts`, `migql/src/checksum/of-text.ts` |
| What a database at a release has run; the comparison of a released part with its file | `ReleaseSet.at`, `ReleaseSet.upTo` and `comparisonOf` in `migql/src/releases/guard.ts`; `ReleaseGuard.comparisonOf` in `project-guard.ts` |
| Snippets that are given as texts, as one project | `loadSnippetTexts` in `migql/src/project.ts` |
| The objects of a release, to and from the file; the plan of a release | `migql/generators/postgresql/released-objects.ts`, `released-plan.ts` |
| The JSON Schema of a release file | `migql/src/schema/release-schema.ts`, `migql/schema/release.schema.json`; in the npm package as `schemas/release.schema.json` |
| The state of a release for the commands | `cli/src/released.ts` |
| The walks, the path, the moved baseline, the completed file | `cli/src/ha-proof.ts`, `stepAtRelease` in `cli/src/path.ts`, `movedToRelease` in `cli/src/baseline-command.ts`, `completed` in `cli/src/release-command.ts` |

## How it works

- **The form** (AC-01). `format: 2` is the first key. The checksums moved from `snippets` to `checksums`; `changed` and `definitions` are as before; `objects` is a list of `kind`, `name` and `statement`, the statement as a block of text; `snippets` is the last key and a list. A release without a snippet has `snippets: []`.
- **An entry is the text of the snippet file, moved in** (AC-02). The first line gets `  - ` in front, every other line four spaces, an empty line stays empty. Read back, the text is the file again, with three things evened out: the line ends are those of every system, a byte order mark is gone, and empty lines before the first and after the last line are gone. So a release written on Windows is the same file as on Linux. The line `changed: <reason>` is not in the copy: `mig release` removes it from the snippet file in the same run, and the copy is the file as it is afterwards.
- **The list is read as text, not as YAML.** The part of the file before the line `snippets:` is read with the YAML reader; the entries are split by their indentation, and MigQL reads each with its own reader. A snippet that MigQL accepts and a strict YAML reader would refuse can so never make a release file unreadable. For every snippet that is valid YAML the whole file is one YAML document, and a test reads the bookshop's files with a plain YAML reader and the JSON Schema.
- **The checksums guard the copy** (AC-04). Whenever the release files of a folder are read, every copy is run through the lexer and its part checksums are compared with the recorded ones. Four findings: a copy with another name, with another checksum of a part or without the part, with a part that is not recorded; a record without a copy; a copy without a record. Each is a problem of the release file with its line, the file is not among the files that are used, and every command stops: those that compile through the problems of the project, `mig ha-baseline`, `mig test --path` and `mig baseline --release` through `releasesOf`. A comment or a space that somebody changes in a copy is not noticed: the checksum of a part does not count them, by its rule.
- **What a database at a release has run** is `ReleaseSet.at(release)`: every snippet of the release and of the releases it builds on, each with its newest record on that way. After a merge the record of a release wins over the records of the releases it builds on, whichever line `based-on` names first.
- **The plan of a release** is compiled from these texts with the same compiler, with the phases of the project, and with the objects of the release as its `schema/`. It installs no table. A snippet whose text is missing is needed only when the database has not run it; such a snippet is left out of the script as an archived one is.
- **A walk** (AC-06) loads the baseline, reads its ledger, builds the plan of its release for that ledger and runs it. The rest of the walk is as in M7.9. The key by which a walk is not made twice now has the checksums of the parts, since two releases can have the same snippets with another text.
- **A path** (AC-07). A name that is a release of the release files is a step from the release files; every other name is a git revision as in M7.2. Git is asked only for the names that are no release, so a path of releases runs in a folder that is no repository.
- **A moved baseline** (AC-08) is one such step, the second run that must do nothing, the check for a settled state with the releases that the release builds on as "reached", and the dump.
- **`mig release <version> --at <revision>`** (AC-09) compiles the project at the revision, and compares for every snippet that the file records the name and the checksums, and for every digest of `definitions` the object of the revision. Only when all agree is the file written again, with the same keys and the texts and objects of the revision. With `--dry-run` nothing is written.
- **The guard** (AC-05) adds to the message of an edited part the lines that only the release has, with `-`, and those that only the file has, with `+`, without the indentation that all lines share. At most twelve lines, then `… N more lines`. A part that got another name is compared with the part of its former name. A release file of the form before gives no comparison.

## What differs from the spec, and what was chosen

1. **A materialized view is not in `objects`.** Choice 3 names it. A materialized view is no replaceable object: a snippet changes it, and the script never creates it from `schema/` after the install. So the baseline and the released snippets give the materialized views of a release, and a copy in `objects` would be created a second time. Question 124.
2. **A release in a path is not compared with anything.** A git revision has its `schema/`, and the step is compared with it. A release file has no tables, so a step from release files reports the run and the test data, and no comparison. The last step, the working tree, is compared as always. Question 125.
3. **A name that is both a release and a tag is the release.** `--path 1.2.0` reads the release file. The same name from git is written `tags/1.2.0`. The tests of M7.2 use tags with a `v` for this reason.
4. **A release file of the form before fails a walk, it does not stop `mig test`.** The other walks and the install are still reported, and the proof ends as not proven. `mig test --path` and `mig baseline --release` fail at the step and write nothing.
5. **What a release file of the form before lacks is asked per need.** A snippet text only when the database has not run the snippet; the objects only for the release that a walk, a step or a baseline goes to. A project with old files before its baseline needs nothing for them.
6. **`definitions` stays** as M7.9 made it: only with `ha.enabled`, without the triggers. `objects` is in every release file, with the triggers.
7. **The option of the moved baseline is `--release`,** next to `--at`; both together are a wrong call.
8. **`format` has no reader for a later form.** Another number is refused with a message that names a newer MIG-Ace.

## What was found

1. **A view on a column that a snippet changes (AC-11) works, on a real PostgreSQL and in PGlite.** The script looks the views up in the catalog at run time, before the part (`migace_clear_views`), drops those that use the column and those built on them, creates the ones of `schema/` again at its end with the permissions they had, and writes the definition of one that does not come back into the log. This was built with M4.6. The test of the server stage has the type of a column changed under a view in a new form, a column dropped under a view that is gone, and a view built on both; the upgraded database equals an installed one. So nothing had to be corrected. In the chat of 23 December the session had told the owner that it expected PostgreSQL to refuse the part, because the generator has no code for it: that was wrong, the code is in the script.
2. **A script without any object leaves the objects of a database alone.** When the last view, function or trigger goes from `schema/`, the script has no part for objects at all, and what the ledger installed stays. The proof notices it ("unexpected view"), so nothing wrong is delivered, but the author cannot remove the last object. The comment in `script.ts` says that this is meant. Question 126.
3. **The test rows of a snippet that a baseline holds as included are inserted in every run.** A baseline that `mig baseline` made records its snippets as included, without a row of a part that ran. The proof takes a snippet as new when no part of it is done, so it inserts the test rows of such a snippet each time its place in the script is passed, also in every step of a path. The rows are valid and nothing fails; a path of several steps collects copies of them. Not changed here.
4. **A changed snippet and a walk.** A walk from the older release runs the released text. The working tree has the changed text, the ledger has the part as done, and the script skips it. Where the change alters the structure, the walk ends with a difference to `schema/`, which is right: such a change needs a repair snippet, as without phases.

## What an old release file lacked in practice

Tried on the test projects and on the bookshop with its files turned into the form before:

- For a walk from a release: the objects of that release, always; the snippets of every release between the baseline of the dumps and that release.
- For the releases at or before the baseline: nothing, as long as no walk and no step goes to them.
- The step back is `mig release <version> --at <tag>` for each such release. It needs the tag, or any revision at which the snippets were as released. A revision after a later edit is refused with the snippet and the part, and one before the release with the snippet that is missing.
- The guard does not need the texts. Without them its message has no comparison.

## The release files of the bookshop

Written again by `cli/test/release-bookshop.test.ts` with `GENERATOR_TEST=generate`. The history of that test now also gives the releases 1.1.0 and 1.1.1 the views and functions of their time, which are those of the baseline 1.0.0: the totals of the orders without the day of the last order, no view of the best customers, and no procedure that cancels open orders, since the table of the statuses came with 1.2.0.

| File | Before | After |
|---|---|---|
| `1.1.0.yaml` | 557 bytes | 3,815 bytes |
| `1.1.1.yaml` | 305 bytes | 1,655 bytes |
| `1.2.0.yaml` | 1,103 bytes | 8,279 bytes |
| `1.2.1.yaml` | 709 bytes | 6,255 bytes |

Together 2.7 KB before and 20 KB after. The objects are in every file in full, 1.2 KB to 2.6 KB each; the snippets are in the file of the release that brought or changed them. The fingerprints of 1.1.0 and 1.1.1 changed, because their scripts now have the objects of their time.

## Tests

| Stage | What |
|---|---|
| Fast, `migql` | The form and its reader, the check of the copies, `at`, the comparison, texts as a project, objects to and from a file, the plan of a release, the JSON Schema, the files under `releases/` |
| Fast, `cli` | `cli/test/released.test.ts`: the path, the moved baseline, an edited file in nine commands, all commands without git, the view on a changed column; `release-command.test.ts`; `ha-proof.test.ts` for the walks |
| Slow, `cli` | `release-at.slow.test.ts`; in `revisions.slow.test.ts` a path that mixes releases and revisions, and the bookshop along both of its release lines from its release files |
| Server | `objects-on-server.test.ts`: the view on a changed column. Run here as a dry run on PostgreSQL 14; the workflow runs it on 18 |

## Deliberate breaks

The file is `tools/break-series/breaks/m7-11-releases.json`, 74 breaks: 50 in the reading and writing of the file, the check of the copies, the comparison and the plan of a release, 24 in the commands. The series noticed 69. The other five:

| Break | What it showed | What was done |
|---|---|---|
| The copy of a changed snippet keeps the line of its reason | Only the tests of the command looked at it, not those of `migql` | A test of what a new release lists |
| The comparison takes the lines to the end of the file | In every test the edited part was the last one, or the lines after it were the same | A test with two edited parts: each message has its own lines |
| A walk that was not made leaves a dump | No test asked for dumps where a walk is repeated | The test of the repeated walk asks for them |
| The key of a walk has no checksums of the parts | No test had two releases with the same snippets in another text | A test with a release that changed a snippet: three walks are made |
| A statement is not marked as a block of text | The mark was not needed: a text that ends with a line end is written as a block anyway | The line is gone; the break is now "without its last line end", which a test notices |

After these changes all 74 are noticed. The older break files `m7-1`, `m7-2`, `m7-5`, `m7-7` and `m7-9` name lines that this milestone moved or changed; their texts were brought up to date, and three breaks of `m7-9` on the state of a release, which was built from the files of today, were taken out: the state now comes from the release files and has its breaks here.

## For the owner

Questions 124 to 126 in [Open questions](../questions/open-questions.md).
