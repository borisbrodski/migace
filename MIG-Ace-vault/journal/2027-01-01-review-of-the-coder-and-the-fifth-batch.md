---
type: journal
date: 2027-01-01
---

# Review of the coder since 30 December, and the fifth batch of findings

By the review, in the morning of 1 January 2027. The last independent review was of commit `300cd0b`, on 30 December. Since then the coder built M7.22, M7.24 parts one and two, M7.27, M7.28, M7.30, M7.31, nearly all of M7.32, and parts of M7.34, M7.35, M7.29 and M8.7. The tester's ten findings of the afternoon and evening of 31 December had not been read.

## What the review ran, on commit `ffb82fd`

| | Result |
|---|---|
| `npm run build`, `npm run lint` | pass |
| The fast stage, `npm test` | pass: 4,918 tests in 226 files |
| The slow stage, `npm run test:slow` | pass: 783 tests, 13 skipped |
| The tests on a real PostgreSQL 16, as a user without rights, without those that need the Java runner | 172 pass; 86 fail, every one of them with "The Java runner is not built" or its missing driver, which this computer cannot build |
| The workflow | **red.** The two newest full runs, of `bcd16d3` and `ecd5b17`, failed on Windows in `cli/test/ls-built.slow.test.ts` with `EBUSY … rmdir`; Linux and macOS passed. The coder's last commit stands on a red run |

Not run here, and known from the workflow alone: the Java runner and library, the Gradle plugin, the samples, VS Code, the cluster and the tests with a pooler.

## What the review played itself

- **The script of a release** (M7.32-AC-03 to AC-05), the play of 31 December again: the fingerprint before `mig release`, in the release file and after it is one, `s1:ef47779b…`, and `mig compile` says "This is the script of the release 9.0.0."
- **The first baseline** (M7.34-AC-01, AC-02): a table with the check of an enum and a check that no generator can pass. The baseline is written, the row that cannot be made is named with its check, and the message names `--rows`.
- **With `psql` on PostgreSQL 16:** an empty database without the word for an install is refused and untouched; the install; a dry run; a parameter that is not known and a phase in a project without phases are refused, and the meta table is byte for byte what it was.
- **A defect found on the way:** the script that `mig compile` gives for the bookshop as it is, which calls itself `after 1.2.1`, on a database that the script of a release 9.0.0 installed: "Nothing to do", and the database then holds the fingerprint of the older build and `release=after 1.2.1`. M7.31 does not reach it and M7.38 as written did not either. [M7.39](../specs/m7-39-the-fifth-batch-what-two-versions-write.md)-AC-19, M7.38-AC-06.
- **Four of the tester's findings in plain SQL:** two sync triggers in a chain do not carry a write of the first column to the third, and leave it empty on an insert; `max(uuid)` does not exist on 16 either; a `timestamp` converted in a session of New York is five hours off; and the trigger function in the code asks `is distinct from`.

## The fifth batch

Ten findings, all read, each cause found in the code where the tester named one. Where each went:

| Finding | Weight | Spec |
|---|---|---|
| Two renames of one column in one rolling upgrade lose what the old version writes | loses data | M7.39-AC-01, AC-02 |
| A rename does not carry a value that is equal and not the same, and fails for `json` | loses data | M7.39-AC-03, AC-04 |
| Converted times depend on who runs the script | damages data | M7.39-AC-06 to AC-08 |
| A new sequence starts at 1 for old rows | breaks an upgrade | M7.39-AC-14 to AC-17 |
| `finish` stops at a check that rows of the old version break | breaks an upgrade | M7.39-AC-10 |
| A new table stops the deletes of the old version | disturbs | M7.39-AC-11 |
| The rename in a partitioned table is one statement | disturbs | M7.39-AC-05 |
| Rows that a new database needs are missing in silence | misleads | M7.39-AC-12 |
| `batch` knows no UUID | stops a developer | M7.39-AC-09 |
| `using` is asked for and not known | stops a developer | M7.39-AC-13 |

**The first of them matters most.** Until now the review told the owner that nothing which MIG-Ace builds itself loses a value, and that the rename in two phases is the model for the constructs to come. For one rename that holds. For two renames of one column that a customer takes in one upgrade, it does not: the two triggers fire in the order of their names, and no order is right for both directions. The decisions of the last night build on the rename: the conversion of M7.36 and the guards of M7.37 stand in the same place in a chain. So M7.39-AC-01 refuses every such pair at the build, which is a rule that a team can live with (move the HA baseline past the first change), and chains that are right go to the list for after the prototype.

## Decided by the review, open to the owner's word

- **A run has a time zone of its own, UTC unless the project names another** (M7.39-AC-06), by the pattern of the answer to question 152.
- **`using` becomes a word of MigQL** (M7.39-AC-13), because `mig make` and the manual ask for it.
- **Two changes of one column that keep two places the same are refused in one rolling upgrade** (M7.39-AC-01).
- **A foreign key of a new table that stops a delete of the older version is a note, not a failure** (M7.39-AC-11).

## The state of the two

The coder: what was reviewed holds, and what the review had played and found broken on 31 December is repaired. Its last commit was at 01:42, on a red run. The tester: its last commit was at 20:42 on 31 December; the findings of this batch are as exact as those before, with the numbers of tries, the scenario as a command, and the place in the code. Four new test specs are written for it, [T10](../test-specs/t10-a-year-of-a-hibernate-project.md) to [T13](../test-specs/t13-the-editors.md).
