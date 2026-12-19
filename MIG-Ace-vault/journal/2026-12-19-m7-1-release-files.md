---
type: journal
date: 2026-12-19
milestones: [M7.1]
---

# M7.1 Release files and the guard of released snippets

The spec [M7.1](../specs/m7-1-release-files.md) is built: `mig release <version>` with `--dry-run`, the release files, the guard of released snippets in the commands and in the language server, `changed: <reason>`, and the release files of the bookshop. The owner's decisions are in [Answers after M6.4](../decisions/answers-after-m6-4.md).

## Where the code is

| Part | Place |
|---|---|
| The release file: its text, reading it with places, the form of a version | `migql/src/releases/release-file.ts` |
| The release files of a folder and their problems | `migql/src/releases/releases.ts` |
| The guard: the newest records of a snippet, the findings, their messages, and what a new release lists | `migql/src/releases/guard.ts` |
| The guard for the documents of a workspace, the folder of the releases, the removal of `changed:` | `migql/src/releases/project-guard.ts` |
| The check of a snippet and the quick fix | `migql/src/validation/migql-validator.ts`, `migql/src/lsp/migql-code-action-provider.ts` |
| `mig release`, the setting `releases`, the two levels of the guard | `cli/src/release-command.ts`, `cli/src/settings.ts`, `cli/src/compile-command.ts` |
| The release files of the bookshop | `examples/bookshop/releases/` |

The guard lives in `migql`, because the language server and the commands both need it. `core/` got nothing.

## How the guard decides

- **A released snippet** is one whose `uid` stands in a release file, under `snippets` or `changed`.
- **An edited part:** no release file has the checksum of the part under its name or one of its former names. This is the decided rule: a part must match its checksum in at least one release file. So the version of an older release passes too.
- **An added part:** no release file has the part at all.
- **A missing part:** every newest record of the snippet has the part, and the snippet has no part with this name or former name. The newest records are those of the releases that no other release builds on; a release that does not list the snippet passes the question on to the releases it builds on.
- **A snippet that is gone:** a release lists the `uid`, and no file has it.
- **`changed: <reason>`** passes the edited, added and missing parts of its snippet. `changed:` alone does not, and the message asks for the reason.

## Choices made while building

Each is a choice of the implementation, not of the owner. Say so if one should be different.

| Topic | Choice | Why |
|---|---|---|
| `changed:` without a text | The grammar now takes `changed:` alone; before it was a syntax error. The YAML schema for editors allows the empty value. | The decided quick fix writes the key without a text, and that state must be a warning, not an error. |
| The form of a version | Besides the limits of the spec, a version may not end with a dot or a space, nor start with a space. | Windows drops a dot or a space at the end of a file name, so `1.0.` and `1.0` would be one file. |
| "Many parts differ at once" (AC-16) | Edited released parts in 5 or more snippets, not counting snippets with `changed`. | The spec names no number. Five snippets edited by hand at once are rare; a changed rule changes them all. |
| A snippet listed again | A released snippet is listed in the next release when a part got another name with `former-names`, or the parts another order. It stands under `snippets`, because there is no reason. | "Recorded in the same way" (AC-03) is taken by the letter: the same names, checksums and order. |
| The date | The day on the calendar of the computer that runs `mig release`. | |
| The folder of the releases in the language server | The setting `releases` of the nearest `migace.yaml` above the snippet, read by `migql` itself; without a project file nothing is guarded. A command names the folder. | The language server has no settings of a command. |
| `yaml` | Now a dependency of `migql` at run time; it was one for its tests, and is one of `cli/` already. | The release file is YAML. No new package comes into the project. |
| The output of `mig release` | `wrote releases/1.2.1.yaml`, what it builds on, the new and the changed snippets with the number of their parts, the reason, and the files that lost `changed:`. The dry run prints the same with `would write` and `would remove`, and `Nothing was written.` | |

## What is not as the spec says

- **The cursor of the quick fix (AC-18).** A language server cannot move the cursor with an edit. The quick fix adds `changed: ` and carries the command `migql.cursorTo` with the file and the place behind the key. An editor extension has to run it; the repository has none yet.
- **A snippet that is gone, in the language server (AC-13).** The finding stands at the release file, which is no document of the language server. The commands report it; the language server does not.

Both are written into the open questions as question 95.

## The bookshop

The release files of the bookshop are made by `mig release`. A test replays the history and compares the files byte for byte (`cli/test/release-bookshop.test.ts`; `GENERATOR_TEST=generate` writes them again):

| Release | Builds on | Content |
|---|---|---|
| 1.1.0 | nothing | `customer-loyalty`, `review-table` |
| 1.1.1 | 1.1.0 | `orders-customer-index`, the hotfix on the 1.1 line |
| 1.2.0 | 1.1.0 | the same index, `order-status` with the mistake, `orders-ship-by`, `book-price-check`, `book-title-search`, `order-total-bigint` |
| 1.2.1 | 1.1.1 and 1.2.0 | `repair-order-status`; `order-status` under `changed` with its reason |

`customer-email` is not released. Release 1.0.0 has no file: it is the baseline, from before the snippets.

## Proof of the tests

The tests were written before the code. Tests of behaviour that existed before (AC-21, AC-23) and the tests of the guard in `mig test`, `mig make` and `mig baseline` were written after it; the series of breaks proves them.

`tools/break-series/breaks/m7-1-release-files.json` has 59 breaks of the guard, the release file, the folder of releases, the quick fix and the command. All 59 are noticed.

The first run had 62 breaks, and 6 were not noticed:

| Break | What followed |
|---|---|
| A ring of releases below a release that nothing builds on is followed for ever | A test was missing. Added. |
| A part counts as missing although one of two newest records has it not | A test was missing. Added. |
| A build keeps the release files that the build before read | A test was missing: a project that is read again reads the release files again. Added. |
| The files of the folder are not sorted | Equal on Linux, where the folder is read in order. The sort stays for the other systems; the break left the file. |
| A missing part stands at the first part | The condition was not needed: a missing part is never found among the parts. The condition left the code. |
| `mig compile` does not name the folder of the releases | Equal: without the name, the folder is found from the project file, which has the same setting. The break left the file. |

## Found by the workflow on Windows

The first push of M7.1 failed on Windows, in four tests of a project whose folder of releases is found from the project file. There a path has two spellings: the path of a document has its drive letter in lower case, the path of the folder of the snippets has it in upper case. The guard took them for two projects, so every released snippet was "gone". The guard now brings a path to one spelling before it looks for the project file. Linux and macOS cannot show this; the tests on Windows are its proof.

## Not part of M7.1

The order of snippets by release line, a release on a branch that was never merged, conditions that name a release (`ran … from 1.2.0`), `mig archive`, and the move of the single baseline (question 91).
