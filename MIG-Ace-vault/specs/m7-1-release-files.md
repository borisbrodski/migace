---
type: spec
status: open
milestone: M7.1
---

# M7.1 Release files and the guard of released snippets

Drafted by the implementation session, changed by the review after the owner's answers of 18 December, see [Answers after M6.4](../decisions/answers-after-m6-4.md). Only question 89 is left; the spec is built the same way under each of its answers.

## Goal

- `mig release <version>` writes one file that says which snippets the release ships, with the checksums of their parts.
- An edit of a released snippet is noticed: a warning while the author works, an error in `mig test` and `mig release`. An intended edit gives its reason.
- A release that lost a snippet of an older release fails.

## Non-goals

- The phases `start` and `finish`, and `compatible-with`. They are the next part of M7.
- The order of the snippets by release line. The order stays by the time stamp in the file name **[decided]**: an author changes the time stamp to move a snippet, and the `uid` inside, which never changes, keeps it the same snippet. A wider solution is listed in [After the prototype](../after-the-prototype.md).
- A baseline for the release. See question 89.
- The chains of the [upgrade-path simulation](../testing/upgrade-path-simulation.md). `mig test` proves every baseline, as today.
- `mig archive`.

## Builds on

- [One release file per release](../decisions/one-release-file-per-release.md). **[decided]**
- [Ordering, changes and releases](../architecture/ordering-and-releases.md): the guard, `changed: <reason>`, the form of the file.
- [Execution and ledger](../architecture/execution-and-ledger.md): the checksum of a part and its rule `v1`. **[decided]**
- [M4.5](m4-5-former-names.md): `former-names`. [M5.1](m5-1-mig-command-and-project-file.md): the project file and the commands.
- The website pages Releases and branches, Fixing mistakes, and Commands.

## Choices of this spec

1, 2, 3, 4 and 5 are **[decided]** by the owner on 18 December 2026, 3 to 5 in the form written here.

1. **A checksum stands in the file as the ledger has it, shortened to 12 digits:** `v1:9f3e21ab77c0`. The website shows six digits without the rule. Without the rule, a later rule `v2` could not be told apart.
2. **`based-on` is found, not asked:** the releases in the tree that no other release in the tree builds on. After a merge of the 1.1 line into the main branch these can be two.
3. **A version is any name.** MIG-Ace does not read it and does not compare two versions; which release came before which is in `based-on`. The only limit is that of a file name: not empty, no `/`, no `\`, no control character, not `.` or `..`, and no character that Windows refuses in a file name (`< > : " | ? *`).
4. **`mig release` compiles, it does not prove.** It refuses a project with an error or a `todo`. The proof is `mig test`, which the release build runs before. `mig release <version> --dry-run` does every check and writes nothing, so that a pipeline can run it first and no release stops half way.
5. **The guard warns while the author works and stops the proof and the release.** `mig compile`, `mig make`, `mig baseline` and the language server report an edit of a released part as a warning. `mig test` and `mig release` report the same finding as an error. The editor offers a quick fix that adds `changed:` without a text; a `changed` without a text is still the warning, and still the error in `mig test` and `mig release`.

## Acceptance criteria

### The release file

- **M7.1-AC-01** `mig release 1.1.0` writes `releases/1.1.0.yaml` with `release`, `date`, `based-on`, and `snippets`: the `uid` of every snippet that is new, with its parts and their checksums.
- **M7.1-AC-02** The folder is the setting `releases`, default `releases/`.
- **M7.1-AC-03** A snippet is listed when its checksums are not recorded in the same way by a release that the new one builds on. **[direction]**
- **M7.1-AC-04** Where two releases that the new one builds on disagree about a snippet, the snippet is listed. **[direction]**
- **M7.1-AC-05** `based-on` is found as in choice 2. The first release has an empty list.
- **M7.1-AC-06** The same project gives the same file on every system, apart from the date. The snippets stand in the order of their time stamps, the parts in their order.
- **M7.1-AC-07** A version that has a file already, and a version that cannot be a file name (choice 3), are usage errors. No file is written. Versions such as `1.10.0`, `2024-Q3`, `r47b` and `Frühjahr` are accepted; a test shows them. Two versions that differ only in upper and lower case are refused, because some file systems cannot hold both.
- **M7.1-AC-08** A project with an error or a `todo` is refused with exit code 1. No file is written.
- **M7.1-AC-09** A release without a new or changed snippet writes a file with an empty list, and says so.

### The guard

- **M7.1-AC-10** A part of a released snippet whose checksum no release file records for it is a finding at the part: a warning in `mig compile`, `mig make`, `mig baseline` and the language server, an error with exit code 1 in `mig test` and `mig release`. The message names the snippet, the part and the release, and gives both ways out: undo the edit, or add `changed: <reason>`. **[decided]**
- **M7.1-AC-11** The same finding, with the same two levels, for a part that was added to a released snippet, and for one that is missing from it. A part that was renamed with `former-names` is the same part.
- **M7.1-AC-12** What does not count for the checksum can change freely: white space, comments, `doc`, `retired`, `batch`, `expect-rows`, `verify-before`, `verify-after`, and the test data.
- **M7.1-AC-13** A released snippet whose file is gone is the same finding at the release file, a warning or an error as in M7.1-AC-10. The message names the release that has it. `retired` is the way to stop it.
- **M7.1-AC-14** A snippet that no release file lists can be edited, renamed and deleted freely.
- **M7.1-AC-15** A release file that cannot be read, that names an unknown release in `based-on`, or whose `release` is not its file name is an error with its place.
- **M7.1-AC-16** When many released parts differ at once, the message says that this may be a defect of MIG-Ace, and names the rule of the checksums.

### An intended change

- **M7.1-AC-17** With `changed: <reason>` on the snippet, its edited parts pass the guard. **[decided]** A `changed` without a text, or with white space only, does not: the finding stays, and its message says that the reason is missing.
- **M7.1-AC-18** The language server offers a quick fix at the finding: `Add "changed:" to the snippet`. It adds the key without a text, at its place in the order of the keys, and puts the cursor behind it.
- **M7.1-AC-19** `mig release` writes such a snippet under `changed`, with all its parts and the reason, and removes the line `changed:` from the snippet file. Nothing else in the file changes, not even white space. **[decided]**
- **M7.1-AC-20** `changed` on a snippet that is not released, or that has no edited part, is a warning.
- **M7.1-AC-21** A database that ran the old version skips the part, as today. The ledger keeps the checksum of the version that ran.

### A snippet that moves

- **M7.1-AC-22** A released snippet whose file name got another time stamp or another name is the same snippet, by its `uid`, and is no finding of the guard: a test moves a released snippet before another and compiles without a finding. The rules of M4.5 for `former-names` hold as before.
- **M7.1-AC-23** A snippet without `uid`, and two snippets with the same `uid`, are errors, as today.

### `--dry-run`

- **M7.1-AC-24** `mig release <version> --dry-run` does every check of `mig release` and prints what it would write: the file, `based-on`, the snippets with the number of their parts, and the snippet files from which `changed:` would be removed. It writes and changes no file. Its exit code is that of `mig release`.
- **M7.1-AC-25** A test compares the folder of the project before and after a dry run, byte for byte, for a run that would pass and for one that would fail.

### Lost snippets

- **M7.1-AC-26** `mig release` fails when a snippet is missing that an older release shipped, and names the snippet and the release. It looks at the release files in the tree only **[decided]**. A release on a branch that was never merged is not found; that comes later, see [After the prototype](../after-the-prototype.md).

### The website

- **M7.1-AC-27** The pages Releases and branches, Commands, Configuration and status say what is built. The example files have the form of the tool.
- **M7.1-AC-28** The bookshop gets its release files. `mig test` passes with them, and an acceptance test edits a released snippet and sees the guard.

## Open points

The questions are in [Open questions](../questions/open-questions.md):

- **89** Does a release also make a baseline? Until it is answered, `mig release` ends with a hint when no baseline has the name of the release.
