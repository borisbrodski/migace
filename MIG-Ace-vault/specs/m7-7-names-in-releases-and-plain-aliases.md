---
type: spec
status: open
milestone: M7.7
---

# M7.7 Names in release files, plain aliases, and a baseline at a release

## Goal

The owner's answers to question 98, see [Answers after M6.4](../decisions/answers-after-m6-4.md), eleventh round:

- A released snippet is tracked by its name too. A name that changed is noticed like an edit, because the name carries the time stamp, and the time stamp is the order.
- An alias of a function is nothing special for a checksum. The addition to rule `v1` goes.
- `mig make` writes the spelling of a function that the project uses most.
- A baseline stands at a release.

## Builds on

- [M7.1](m7-1-release-files.md): the release file and the guard. [M7.5](m7-5-corrections.md): aliases, the slug comment, the signs of an unsettled baseline.
- [M7.2](m7-2-baselines-and-paths-from-git.md): `mig baseline --at`.
- [Execution and ledger](../architecture/execution-and-ledger.md): rule `v1` of the checksum.

## Choices of this spec

Each is **[direction]** unless marked.

1. **The release file records the name of a snippet as data**, `<time stamp>-<slug>`, not as a comment. The form of an entry becomes `<uid>: { name: …, parts: { … } }`. The files of the bookshop are written again; nothing was released, so no older form is read. **[decided]** that the name is recorded.
2. **A released snippet whose name differs from the newest record is a finding of the guard**, with the two levels of an edit and the same way out, `changed: <reason>`. So a snippet can still be moved by its time stamp, as decided with question 88, but only on purpose and with a reason. A move into the archive changes no name.
3. **An alias maps, on each database, to the function that is nearest to its name.** On PostgreSQL `substr` generates `substr` and `char_length` generates `char_length`, because PostgreSQL has them; `len`, `nvl`, `ifnull`, `ucase` and `lcase` generate the function of their main name. So a call by an alias and a call by the main name may be different SQL with the same meaning.
4. **A baseline at a release** means: the project at the revision of `--at` has a release file, and no snippet of that revision is missing from the release files of that revision.

## Acceptance criteria

### Names in release files

- **M7.7-AC-01** `mig release` writes the name of every snippet as in choice 1, under `snippets` and under `changed`. The comment of M7.5-AC-14 goes. A release file without a name for a snippet is an error with its place.
- **M7.7-AC-02** A released snippet whose file name, without the folder, differs from the name in its newest record is a finding at the first line of the snippet: a warning in `mig compile`, `mig make`, `mig baseline` and the language server, an error in `mig test` and `mig release`. The message names both names and the release, says that the time stamp decides the order in which a database runs the snippets, and gives the two ways out.
- **M7.7-AC-03** With `changed: <reason>` the finding passes. `mig release` then lists the snippet under `changed` with its new name and the reason, also when no part differs.
- **M7.7-AC-04** A snippet in the archive is compared by its name in the same way; the folder does not count.
- **M7.7-AC-05** Every message of the guard names a snippet by its name and its `uid` together, in the form `20260518-1000-order-status (01JG1D5R8Y3B6F9J2L4N7Q0T3W)` **[decided]**. For a released snippet that is gone (M7.5-AC-01) the name is the one of its record.
- **M7.7-AC-06** The quick fix of M7.1 is offered for this finding too.
- **M7.7-AC-07** The test of M7.1 that moves a released snippet without a finding changes: the move is a finding, and passes with a reason.

### Plain aliases

- **M7.7-AC-08** The addition to rule `v1` for aliases is removed. A checksum is made of the tokens as written; `len(x)` and `length(x)` have different checksums. The committed list of checksums is as before M7.5, apart from lines that M7.5 added for aliases; a test of a column with a data type named like an alias shows that nothing special happens. **[decided]**
- **M7.7-AC-09** So a change from a main name to an alias in a released part is an edit for the guard, like any other.
- **M7.7-AC-10** The generator follows choice 3. [Functions](../migql/functions.md) has, for every alias, what it generates on PostgreSQL. The catalogue of constructs has the expected SQL for each alias.
- **M7.7-AC-11** `mig make` writes a check or a default that uses `substr` or `char_length` in MigQL again, with that name; the round-trip cases that M7.5 turned into native SQL are MigQL again and compare as equal.

### The spelling that the project uses

- **M7.7-AC-12** Where `mig make` writes a call of a function and has a free choice between a main name and its aliases, it takes the spelling that the snippets of the project, the archive included, use most for that function. Without a use, or with a tie, it takes the main name. **[decided]** that the statistics decide.
- **M7.7-AC-13** The choice is free only when every spelling generates the same SQL on the database of the project. Where the spellings generate different SQL, `mig make` takes the one that gives back the text of `schema/`.
- **M7.7-AC-14** The same project gives the same choice on every run and every system. A test with a project that writes `nvl` three times and `coalesce` once gets `nvl`.

### A baseline at a release

- **M7.7-AC-15** In a project that has release files, `mig baseline <name> --at <revision>` stops with exit code 1 when the revision is not at a release (choice 4). The message names the snippets of the revision that no release lists, and says that a baseline stands at a released state. `--accept-unsettled` does not pass this.
- **M7.7-AC-16** The report of the move names the release that the new baseline stands at. Sign 3 of M7.5 uses that release; the rule "has run every snippet that is new in the release" stays for baselines made before.
- **M7.7-AC-17** In a project without release files the check is not made. That a project can switch the support of releases off as a whole is listed in [After the prototype](../after-the-prototype.md).
- **M7.7-AC-18** `mig archive` leaves a snippet that no release lists where it is and says so, in a project that has release files; the mark `not in any release` of M7.5-AC-15 becomes this line.

### The website

- **M7.7-AC-19** The pages Releases and branches, Fixing mistakes and Statements follow; the status page says what is built.
