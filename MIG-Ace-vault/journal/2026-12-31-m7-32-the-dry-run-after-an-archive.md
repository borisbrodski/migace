---
type: journal
date: 2026-12-31
---

# M7.32 The dry run after an archive, and the proof that plays it

By the coder. Spec: [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md), AC-11 and AC-12. The note before this one: [A migration gives way to the application](2026-12-31-m7-32-a-migration-gives-way.md). **Both are built.**

## AC-11 Every function before the read-only point

The finding is a test now and was seen: a dry run of a script with archived snippets ended with `cannot execute CREATE FUNCTION in a read-only transaction`. The section of the archived snippets made its function, `migace_archived`, behind the statement that makes the session of a dry run read-only.

- The function is made with the other functions of the script (`archivedFunctions` in `databases/postgresql/src/script.ts`); the section keeps its call.
- **The test of the writer** (`migql/test/script/dry-run.test.ts`) takes a plan with every kind of section, with phases and without: archived snippets, an install, objects that are gone and objects of `schema/`, a part with `batch`, a statement outside a transaction. Behind the read-only statement the script has no text that makes a function or a procedure of the script, also not inside a statement that names the schema of the run. The next section with a function of its own fails this test.

## AC-12 The proof plays the dry run

`dryRunBefore` in `databases/postgresql/src/proof.ts` sends a script as a dry run, with the parameters of the run that follows, and gives back what to hold against that run:

- it ended without an error;
- it changed nothing: the rows of the ledger and the version of every row that the catalog has of the tables, columns and routines of the schema are what they were;
- the parts that it said would run are the parts that ran, and no part ran that it did not name as one that would run or whose condition is asked when it runs.

`mig test` plays it before every upgrade (`advance` in `cli/src/test-command.ts`) and before each phase of a walk (`cli/src/ha-proof.ts`), and says nothing where the two agree. Where they differ the step is `dry run: differs from the run`, with each difference, and the proof fails: a host sees the dry run before every upgrade, as `status` and as `--dry-run`.

**Three cases that are no difference:**

- **An install** has no dry run: on an empty schema a dry run is a refusal by design.
- **A ledger of an older format.** A run brings it to the format of the script first; a dry run writes nothing and says that it cannot tell what comes after. The proof holds nothing there. Two tests of `mig test` with such a baseline showed it.
- **Test rows on the way.** A walk of the proof inserts the rows of a snippet before the snippet runs, so a condition can have another answer than the dry run got, which says "as the database is now". With such rows, a part that the dry run would leave out may run, and one that it said would run may be left out by its condition. Without them, as in the walks of a rolling upgrade, the comparison is strict.

The proof takes the function as an input (`ProofPlays`), as `mig release` takes its builder: a test watches which dry runs are played, and another gives one that differs.

## Tests and breaks

- `databases/postgresql/test/proof.test.ts`, seven tests; `cli/test/test-command.slow.test.ts`, two; `cli/test/ha-bookshop.slow.test.ts`, three; on a server, `migql/test/server/dry-run-on-server.test.ts`, two: a project with archived snippets, with phases and without.
- Deliberate breaks: `tools/break-series/breaks/m7-32-the-dry-run.json`, eighteen. Sixteen were noticed at once. One showed a test that changed more than it meant to (a new column changes the row of the table in the catalog too; the test sets a default now). One showed code without a purpose: a dry run of one phase names the parts of that phase alone, so nothing had to be filtered; it is gone, and the break that came in its place, a part that is named twice by a dry run without a phase, needed one more assertion. All eighteen are noticed.
