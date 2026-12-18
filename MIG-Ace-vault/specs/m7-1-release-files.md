---
type: spec
status: draft
milestone: M7.1
---

# M7.1 Release files and the guard of released snippets

This is a draft. Question 87 is answered, see [Answers after M6.4](../decisions/answers-after-m6-4.md): the release files in the tree. It waits for the owner's answers to questions 88 and 89. Only what is marked **[decided]** is decided; everything else is a proposal.

## Goal

- `mig release <version>` writes one file that says which snippets the release ships, with the checksums of their parts.
- The build refuses an edit of a released snippet by accident. An intended edit gives its reason.
- A release that lost a snippet of an older release fails.

## Non-goals

- The phases `start` and `finish`, and `compatible-with`. They are the next part of M7.
- The order of the snippets by release line, see question 88. The order stays by time stamp.
- The chains of the [upgrade-path simulation](../testing/upgrade-path-simulation.md). `mig test` proves every baseline, as today.
- `mig archive`.

## Builds on

- [One release file per release](../decisions/one-release-file-per-release.md). **[decided]**
- [Ordering, changes and releases](../architecture/ordering-and-releases.md): the guard, `changed: <reason>`, the form of the file.
- [Execution and ledger](../architecture/execution-and-ledger.md): the checksum of a part and its rule `v1`. **[decided]**
- [M4.5](m4-5-former-names.md): `former-names`. [M5.1](m5-1-mig-command-and-project-file.md): the project file and the commands.
- The website pages Releases and branches, Fixing mistakes, and Commands.

## Choices of this spec

Each is **[direction]**.

1. **A checksum stands in the file as the ledger has it, shortened to 12 digits:** `v1:9f3e21ab77c0`. The website shows six digits without the rule. Without the rule, a later rule `v2` could not be told apart.
2. **`based-on` is found, not asked:** the releases in the tree that no other release in the tree builds on. After a merge of the 1.1 line into the main branch these can be two.
3. **The version is a name that can be compared:** numbers separated by dots, and an optional suffix after a dash, such as `1.10.0` or `2.0.0-rc1`. `1.10.0` comes after `1.9.0`, and a suffix comes before the same version without one.
4. **`mig release` compiles, it does not prove.** It refuses a project with an error or a `todo`. The proof is `mig test`, which the release build runs before.
5. **The guard is part of the compilation**, so `mig compile`, `mig test`, `mig make`, `mig baseline` and the language server report it alike.

## Acceptance criteria

### The release file

- **M7.1-AC-01** `mig release 1.1.0` writes `releases/1.1.0.yaml` with `release`, `date`, `based-on`, and `snippets`: the `uid` of every snippet that is new, with its parts and their checksums.
- **M7.1-AC-02** The folder is the setting `releases`, default `releases/`.
- **M7.1-AC-03** A snippet is listed when its checksums are not recorded in the same way by a release that the new one builds on. **[direction]**
- **M7.1-AC-04** Where two releases that the new one builds on disagree about a snippet, the snippet is listed. **[direction]**
- **M7.1-AC-05** `based-on` is found as in choice 2. The first release has an empty list.
- **M7.1-AC-06** The same project gives the same file on every system, apart from the date. The snippets stand in the order of their time stamps, the parts in their order.
- **M7.1-AC-07** A version that has a file already, a version that is no version, and a version that is not higher than the releases it builds on are usage errors. No file is written.
- **M7.1-AC-08** A project with an error or a `todo` is refused with exit code 1. No file is written.
- **M7.1-AC-09** A release without a new or changed snippet writes a file with an empty list, and says so.

### The guard

- **M7.1-AC-10** The build fails when a part of a released snippet has a checksum that no release file records for it. The message names the snippet, the part and the release, and gives both ways out: undo the edit, or add `changed: <reason>`. **[decided]**
- **M7.1-AC-11** The same for a part that was added to a released snippet, and for one that is missing from it. A part that was renamed with `former-names` is the same part.
- **M7.1-AC-12** What does not count for the checksum can change freely: white space, comments, `doc`, `retired`, `batch`, `expect-rows`, `verify-before`, `verify-after`, and the test data.
- **M7.1-AC-13** A released snippet whose file is gone fails the build. The message names the release that has it. `retired` is the way to stop it.
- **M7.1-AC-14** A snippet that no release file lists can be edited, renamed and deleted freely.
- **M7.1-AC-15** A release file that cannot be read, that names an unknown release in `based-on`, or whose `release` is not its file name is an error with its place.
- **M7.1-AC-16** When many released parts differ at once, the message says that this may be a defect of MIG-Ace, and names the rule of the checksums.

### An intended change

- **M7.1-AC-17** With `changed: <reason>` on the snippet, its edited parts pass the guard. **[decided]**
- **M7.1-AC-18** `mig release` writes such a snippet under `changed`, with all its parts and the reason, and removes the line `changed:` from the snippet file. Nothing else in the file changes, not even white space. **[decided]**
- **M7.1-AC-19** `changed` on a snippet that is not released, or that has no edited part, is a warning.
- **M7.1-AC-20** A database that ran the old version skips the part, as today. The ledger keeps the checksum of the version that ran.

### Lost snippets

- **M7.1-AC-21** `mig release` fails when a snippet is missing that an older release shipped, and names the snippet and the release. It looks at the release files in the tree only **[decided]**. A release on a branch that was never merged is not found; that comes later, see [After the prototype](../after-the-prototype.md).

### The website

- **M7.1-AC-22** The pages Releases and branches, Commands, Configuration and status say what is built. The example files have the form of the tool.
- **M7.1-AC-23** The bookshop gets its release files. `mig test` passes with them, and an acceptance test edits a released snippet and sees the guard.

## Open points

The questions are in [Open questions](../questions/open-questions.md):

- **88** The order of the snippets, derived from the release files or stated in the snippet; and is it part of M7.1?
- **89** Does a release also make a baseline?
