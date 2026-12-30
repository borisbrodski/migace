---
type: journal
date: 2026-12-30
---

# Review of the coder and of the tester, 30 December

By the review. The state is `300cd0b` of `candidate`. Since the review of 29 December the coder built M7.26, M7.23, part four of M7.24, and AC-01, AC-05, AC-06, AC-08 and AC-09 of M7.25; the tester made the ground of T1 without the application and played the first five plays of T2. A fresh clone on Linux x86_64, Node 22, PostgreSQL 16.

## What ran

| What | Result |
|---|---|
| `npm ci`, `npm run build`, `npm run lint` | pass |
| The fast stage: MigQL 2,884, the package of PostgreSQL 456, the command package 706, the core 124, `tools/` 381 (28 skipped), the extension without VS Code 14, acceptance 22 | pass |
| The slow stage | pass: the command package 653 (1 skipped), the slow acceptance tests 9, the scenarios of a mistake 38 (11 skipped by design) |
| The workflow | green for the last three full runs; one red run in between, the sample that ended with the code 143 on a signal, repaired by `c26a808` |

## The coder

- **M7.26-AC-01, the red test of yesterday:** the test of the databases in a thread passes here.
- **M7.25-AC-01, the large schema:** the coder found the cause, which the review had not: `pg_dump` writes a long query in two pieces, and the tool of PGlite hands each to the database as a whole message. The review's probe with the coder's wrapper: 700 tables do not return without it and are dumped in 0.6 s with it; 2,000 tables are dumped in 1.2 s, and the dump has all 2,000. The defect is not reported to PGlite: the coder leaves that to the owner, rightly.
- **M7.25-AC-05, `npx migace`:** the package has the command under both names, and no page or script of the repository has the old form.
- **M7.23:** two workflows with GitHub's own filter of paths; the pushes of the vault alone ran in half a minute.
- **M7.25-AC-09, keywords:** built from the tables of the grammar with no case for a statement, and names of tables and columns left out with reasons, as the owner allowed. One defect found by the review: the build of the workspace finds no grammars ([M7.27](../specs/m7-27-corrections-of-the-review-of-30-december.md)-AC-01). The npm package and the extension, which installs the package as its server, are not touched by it.
- Not done yet of what was ordered: the sample that grows to the bookshop, M7.22, the parts one to three of M7.24, and AC-02 to AC-04 of M7.25.

## The tester

The second round is as good as the first, and it did what the first lacked.

- **It kept to its folders:** 14 commits, all under `tests/field/` and `MIG-Ace-vault/test-findings/`. No secret in them.
- **The table of T5** was written after the fact, and says honestly that it names only what the findings record.
- **The ground:** a check of the computer that installs nothing; a seed that writes a million order items in 13 seconds through `copy`, with the same rows for the same seed and with the awkward values that T1 asks for; three releases made by `mig make`, proven by `mig test` and released, with rolling upgrades switched on by `mig ha enable` after the first; and the measure for the load with a sample of known answers. It noticed by itself that two runs of the release script give different fingerprints and said why.
- **The plays 1 to 5 of T2:** each with what was typed and seen, the times of three tries, and the comparison with a fresh install. The runner and `psql` end in the same schema and the same ledger but for one row that the page names.
- It ran on the pinned Node this time and wrote down that the Node of its path is another.

What the review would change: the upgrades between its three releases take half a second on a million rows, because their snippets do not touch the large tables; the plays that kill a run in the middle of a part need a release with a part that takes long. The comparison of two schemas sorts the lines of two dumps, which loses the table a column belongs to; a query of the catalog beside it closes that. Both are in [The next session](../test-specs/next-session.md).

Each push of the tester ran the whole build, 44 to 51 minutes on three systems, eleven times: M7.27-AC-02.

## For the owner

- Whether the defect of PGlite is reported to its makers. **Answered the same night: yes.** The review reproduced it with PGlite 0.6.4 and its tools 0.5.4 (500 tables in 0.3 s, 1,200 never), wrote the report, and before posting it searched the issues of `electric-sql/pglite` in the owner's browser: it is issue 1340 there, opened by somebody else, with the same cause and a pull request 1341 that corrects it. Nothing was posted. What MIG-Ace takes from that issue is [M7.27](../specs/m7-27-corrections-of-the-review-of-30-december.md)-AC-05.
