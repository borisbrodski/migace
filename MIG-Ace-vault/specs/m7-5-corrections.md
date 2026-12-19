---
type: spec
status: done
milestone: M7.5
---

# M7.5 Corrections after the review of M6.5 to M7.3

## Goal

The findings of the [review of 19 December](../journal/2026-12-19-review-of-m6-5-to-m7-3.md) and the owner's answers to questions 94 to 96 are built:

- A released snippet whose file is gone stops the build of the script.
- Moving the baseline and archiving stop when the baseline does not look like a settled state, until the author says that it is.
- The quick fix for `changed:` leaves the cursor behind the key where the editor can do that.
- Functions of MigQL get aliases.
- Three small points of the review.

## Builds on

- [Answers after M6.4](../decisions/answers-after-m6-4.md), seventh and eighth round. **[decided]**
- [M7.1](m7-1-release-files.md), [M7.2](m7-2-baselines-and-paths-from-git.md), [M7.3](m7-3-archive.md).
- [Functions](../migql/functions.md).

## Acceptance criteria

### A released snippet that is gone

- **M7.5-AC-01** A snippet that a release file lists and that is neither in `migrations/` nor in the archive is an error in every command that compiles, `mig compile` included: no script is written. The message names the snippet, the release, and the way out: a released snippet is never deleted; restore the file, and give it `retired` if it must not run any more. **[decided]**
- **M7.5-AC-02** The other findings of the guard keep their two levels: an edited, added or missing part is a warning in `mig compile` and an error in `mig test` and `mig release`.

### A baseline at a settled state

A baseline should stand where the history has come to rest, not in the middle of a series of corrections. **[decided]** The signs below are **[direction]**.

- **M7.5-AC-03** `mig baseline --at` and `mig archive` look for signs that the state of the baseline is not settled:
  1. a part that the baseline recorded as skipped because its `when` was false, other than a condition `ran …`;
  2. a snippet that the baseline has not run and that names, in a `ran …` condition, a part that the baseline has run: a repair that comes after the baseline;
  3. a snippet that the baseline has run and that a release file lists under `changed` in a release that the baseline has not reached;
  4. a part of the baseline that failed or is unfinished in its ledger.
- **M7.5-AC-04** With a sign, the command stops with exit code 1 before it writes or moves anything, lists every sign with its snippet and part, and says: the baseline should be a settled state; choose an older or a later revision, or confirm with `--accept-unsettled`. With that option it goes on and prints the list as a note. The name of the option is provisional.
- **M7.5-AC-05** `--dry-run` of `mig archive` prints the signs and never stops for them.
- **M7.5-AC-06** `mig baseline <name>` without `--at`, the install of now, has no signs and is not checked.
- **M7.5-AC-07** The bookshop: a move of the baseline to release 1.2.0, between the mistake of `order-status` and its repair in 1.2.1, shows signs 2 and 3 and stops. A move to 1.2.1 has no sign.

### The quick fix

- **M7.5-AC-08** The quick fix adds the line `changed: ` to the snippet, with the space, and nothing else. **[decided]** When the editor has announced that it supports edits with a place for the cursor (`snippetEditSupport` of the protocol), the edit puts the cursor behind `changed: `. Otherwise the edit is plain and carries the command `migql.cursorTo`, as built.

### Aliases of functions

- **M7.5-AC-09** A function of MigQL can have aliases. A call by an alias is the same call: the same generated SQL, the same checksum as the main name. A test shows the equal checksum.
- **M7.5-AC-10** The first aliases: `len` and `char_length` for `length`; `substr` for `substring`; `nvl` and `ifnull` for `coalesce`; `ucase` for `upper`; `lcase` for `lower`. The list is in [Functions](../migql/functions.md), with a column for the aliases, and is **[direction]**.
- **M7.5-AC-11** Completion offers the main names and, marked as such, the aliases; hover on an alias names the main function. An alias never collides with a name of the part API or with a key word; a test checks the whole list.
- **M7.5-AC-12** `mig make` writes main names only.

### Small points of the review

- **M7.5-AC-13** Every test that calls git runs it without the settings of the system and of the user (`GIT_CONFIG_NOSYSTEM`, `GIT_CONFIG_GLOBAL`), the test of the pre-commit hook included. A test of `tools/` fails when a test file calls git in another way than through the shared helper.
- **M7.5-AC-14** `mig release` writes, behind every `uid` of a release file, a YAML comment with the slug of the snippet at that time. Reading ignores it. The release files of the bookshop are written again; nothing but comments changes in them.
- **M7.5-AC-15** The report of `mig archive` marks the snippets that no release file lists: `not in any release`.
- **M7.5-AC-16** The website and the status page follow.
