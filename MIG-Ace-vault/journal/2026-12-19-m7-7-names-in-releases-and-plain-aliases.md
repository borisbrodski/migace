---
type: journal
date: 2026-12-19
milestones: [M7.7]
---

# M7.7 Names in release files, plain aliases, and a baseline at a release

The spec [M7.7](../specs/m7-7-names-in-releases-and-plain-aliases.md) is built: the owner's answers to question 98. A release file records the name of every snippet, and a released snippet with another name is a finding of the guard. An alias of a function counts for a checksum as it is written. `mig make` writes the spelling that the project uses most. A baseline stands at a release.

## Where the code is

| Part | Place |
|---|---|
| The name in a release file | `ReleasedSnippet`, `writeReleaseFile` and `readReleaseFile` in `migql/src/releases/release-file.ts` |
| The finding for another name, the name in every record, the messages | `guard`, `ReleaseSet` and `messageOf` in `migql/src/releases/guard.ts` |
| Two files with one `uid` are left to their own error | `guardedOf` in `migql/src/releases/project-guard.ts` |
| The function that an alias generates | `generatedFunction` in `migql/generators/postgresql/expressions.ts` |
| The spelling that a project uses most | `chosenSpellings` and `inSpelling` in `migql/generators/postgresql/spellings.ts`; used in `cli/src/make/parts.ts` and `cli/src/make-command.ts` |
| A revision at a release | `atRelease` and `notAtRelease` in `cli/src/settled.ts`; used in `cli/src/baseline-command.ts` |
| The releases that a baseline has reached, for sign 3 | the parameter `reached` of `unsettledSigns` in `migql/src/settled.ts` |
| Snippets that the archive leaves | `cli/src/archive-command.ts` |

## How it works

- **The release file.** An entry is `<uid>: { name: …, parts: { … } }`, on one line; under `changed` the name stands with the parts and the reason. A file without the name of a snippet is an error with its place, like every other problem of a release file. The comment with the slug of M7.5 is gone.
- **The finding.** The guard compares the name of a released snippet with the names of its newest records. If no newest record has the name, the finding `renamed` carries the released names and their releases. It stands at the first line of the snippet, has the code of the guard, and so has its two levels and its quick fix without more code. With `changed: <reason>` it is excused, and `mig release` lists the snippet under `changed` with its new name, also when no part differs.
- **The messages** name a snippet as `20260518-1000-order-status (01JG1D5R8Y3B6F9J2L4N7Q0T3W)`. A snippet that is gone has the name of its newest record.
- **Aliases.** The addition to rule `v1` of the checksum is removed; the code is as before M7.5. The generator asks `generatedFunction`: `substr` and `char_length` generate themselves on PostgreSQL, every other alias the function of its main name.
- **The spelling.** While the snippets are read for `mig make`, the calls of every function are counted by their written name, in lower case, the archive included. For each function the spellings between which the choice is free are its main name and the aliases that generate the same function. The most used of them wins; a tie and no use leave the main name. A check that `mig make` reads from the database is rewritten in that spelling before it is tried as MigQL.
- **A baseline at a release.** In a project with release files, `mig baseline --at` first reads the release files and the snippets of the project at the revision. It stops when the revision has no release file, or has a snippet that no release file of the revision lists. After the proof, sign 3 takes the release files of the revision as the releases that the baseline has reached. The report says `which is the release 1.2.1`.
- **The archive.** In a project with release files, a snippet that the baseline has run and that no release lists stays in `migrations/`, and the report names it under `left … and no release lists`.

## Choices made while building

- **A name that differs is a finding when no newest record has it.** After a merge of two release lines there can be two newest records. A name that one of them has passes, as a checksum does.
- **The whole name is compared, not the time stamp alone.** The spec says "a name that changed". A snippet whose slug changed without `former-names` has an error of its own already; with `former-names` it is still another name than the released one, and the finding stands.
- **Two files with one `uid`.** With names in the guard, the second file got the finding of another name. Both have an error already, and which of them is the released snippet is not known, so the guard now says nothing about such a `uid`.
- **Where the spelling is applied.** Only in the MigQL form of a check, which is the one place where `mig make` writes a call of a function that it read from the database. A default is written as a literal or as native SQL. A table with the name of a function is never touched: the rewriting happens before the check is put into a statement.
- **Which choice is free (AC-13).** `length` or `len`, `coalesce`, `nvl` or `ifnull`, `upper` or `ucase`, `lower` or `lcase`. Never `substring` or `substr`, and never `length` or `char_length`: they are different functions of PostgreSQL, and the text of the call stays as the database has it, so that the comparison finds the same function again.
- **"In a project that has release files" is the working tree.** The check of a baseline at a release is made when the working tree has a release file. The revision may have none; then the command stops and says so.
- **The release that a revision stands at** is every release of the revision that no other release of it builds on. After a merge of a release line there can be two; the report names both.
- **The history of the tests** became realistic. The bookshop with a history had every release file in every commit. Now the commit of 1.2.0 has the files of 1.1.0 and 1.2.0, the commit of 1.2.1 adds those of 1.1.1 and 1.2.1, and the tag 1.3.0 is the bookshop as it is, with the snippet `customer-email` that is not released: the test of AC-15 uses it.
- **The acceptance test of the archive** releases the bookshop first; without that, the unreleased snippet would stay behind, as the rule now says.
- **Tests and breaks that went with their code:** the tests of the equal checksum of an alias, of the check for a generated part and of the slug comment are replaced; the breaks of that code are taken out of the files of M7.5, and three breaks of M7.1 follow the new form of a record.

## Proof of the tests

Written before their code and seen to fail: the tests of the checksum and of the generated function, of the spelling, of the parts of `mig make`, of the release file, of the guard, of the commands, and of the baseline at a release. Written together with their code or after it: the test of the reached releases for sign 3, the test of the editor for another name, and the tests of the archive in its new form. The deliberate breaks are in `tools/break-series/breaks/m7-7-names-and-aliases.json` (33) and `m7-7-baseline-at-a-release.json` (6, slow tests).

The first run noticed 37 of the 39 breaks. Not noticed: counting a spelling with the case of its letters, and a move of the baseline that does not give the reached releases to sign 3. Each got a test: a project that writes `NVL` and `Nvl`, and a move to a release that only changes a snippet, where the rule of the snippets alone would see a sign. With them, all 39 are noticed.

## Not done

- A setting that switches the support of releases off as a whole is listed in [After the prototype](../after-the-prototype.md), as the spec says.
- The coverage run with its limits and the tests on a real PostgreSQL server did not run on the computer of this session; the workflow runs them. The first push failed there: the statements were covered to 98.98 %, under the limit of 99 %, because M7.7 removed tested code and so every untested line weighed more. Two paths of `mig archive` had no test: a file that stands already where a snippet would go, and a baseline that cannot be loaded. Both have one now.
