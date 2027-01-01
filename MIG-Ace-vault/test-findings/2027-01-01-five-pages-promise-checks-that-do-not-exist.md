---
type: finding
date: 2027-01-01
commit: 6687ce2 (product as of c956427)
spec: T12
severity: misleads
status: in a spec
---

# Five pages promise checks that do not exist, and show output that no command prints

## What I did

I held every line of every output block of the website against the texts of the product (`tests/field/manual/outputs.mjs`), and played those that had no match. Beside each I read `status.md`.

## What I expected, and why

That a check which a page promises is there, or that `status.md` says "designed".

## What I saw

**Checks that are not there.** The first is the one that matters: a developer who relies on it ships a part that nobody ever ran.

| The page | Played | `status.md` |
|---|---|---|
| *Conditions*, "Every branch is tested": "After the proof loop, MIG-Ace reports for each condition whether it was seen both true and false … If one side was never seen, the build warns you." | A part with `when: exists (select 1 from orders where note = 'broken')`, which is true in no test. `mig test`: "Proven with 1 baseline", no report and no warning. | conditions: "Built" |
| *The desired schema*, "A change is never silent": "MIG-Ace keeps a readable snapshot of the desired schema in your repository. When a schema file changes, the snapshot must change with it, or the build fails." | There is no snapshot. A new index in `schema/` is found, by the comparison of A and B. | silent |
| *The desired schema*: "MIG-Ace reports an unnamed one in a snippet and suggests a name." | `add unique (n)`, `add check (n > 0)`, `add column b_id bigint references b`: no word about a name from `mig compile` or `mig test`. | silent |
| *The desired schema*: two equal objects with different names are reported "as a naming difference, separately from real differences" | The difference stands in the one list with the others: `different   unique constraint a.uq_a_n: name: expected uq_a_n, actual a_n_uq`. That is clear; only "separately" is not so. | silent |
| *Native SQL*: for an index on `lower(title)` in a `do` key, "Move this statement to a native part." | `error: Expected ")", but found "(".` Nothing names a native part. | silent |

**Output that no command prints**, beside the blocks of [[2027-01-01-getting-started-shows-output-that-the-tool-does-not-print]]:

| Page | The block |
|---|---|
| *Complete example* | `from 1.1.0   3 snippets to apply    A = B   ok`, `link-status  1 of 2 test rows matched`; and the run at Old Town Books with `done   418,220 rows in 21 batches` |
| *The proof loop* | the first block, `schema B    release 1.0.0 with data loaded     ok` |
| *New and existing databases* | `Empty database. Installing release 1.4.0.` |
| *Running migrations* | the run from the command line, and `price-not-negative    FAILED` |
| *Views, functions and triggers* | `Comparing schema/ with the migrated release 1.3.0`, `v_order_totals  replaced` |

A run prints one line for each part, such as `20260518-1000-order-status, part link-status: done`. The pages for hosts have the right form everywhere.

## How often

Always.

## What I think the cause is

The pages come from before the tool. The ones that were written from a run are held by tests; these blocks are not.

## The scenario as data

`node tests/field/manual/outputs.mjs`. It lists suspects: a line of numbers and names alone is one too.

The snippet of *Complete example* is right to the letter: typed as printed, with the schema that the page describes, it is proven, and `mig make` finds nothing more. All links of the 47 pages lead to a page and a heading that is there, and all options in 183 commands are known to the tools (`tests/field/manual/check.mjs`).

**More of them, on 4cb41ac, 2027-01-01.** I played *Statements*, *Snippets*, *Data migrations*, *Test data*, *Native SQL* and *Editor support* sentence by sentence (`tests/field/manual/pages.mjs`, `tests/field/editors/hover.mjs`). 49 of 54 promises hold, and every line of *Quick fixes* and *Hover and navigation*. These do not:

| The page | Played |
|---|---|
| *Test data*: "In VS Code and IntelliJ IDEA, the quick fix on that error inserts a `testdata` entry that lists every column." | The editor does not show that error, and there is no such fix. *Quick fixes* in *Editor support* does not name it either. |
| *Native SQL*: "In the editor, a quick fix does the move for you", a statement that belongs into a native part. | There is none. |
| *Statements*, for a join in `update` or `delete` and for special indexes: "MIG-Ace tells you when a statement belongs there", in native SQL. | `Unexpected "from". The value is complete before it.`, and for `using gin`: `Expected "(", but found "using".` Only an unknown function is told: "Anything else belongs in a native part." |
| *Native SQL*, "It cannot check the statement while you type. Mistakes show up when the proof loop runs it." | The other way round: the editor checks it while I type, with the right word, and *Editor support* says so. |
| *Data migrations*: "MIG-Ace reports how many rows are wrong and shows the ids of a few of them." | `verify-after is not true: all: book.price_cents is not null`, [[2026-12-28-failed-check-names-no-rows]]. |

**On 9ad59eb:** *Releases and branches* and *Commands* are right from the first to the last sentence that I could play (`tests/field/manual/branches.sh`): two features, a hotfix picked to a branch, the merge, a release on both, six upgrade paths, a shallow clone, a release file edited by hand, the moved baseline, the archive. One small thing beside them: `testdata` takes no entry in one line. `- { table: customer, fill: all }` is YAML as good as the rows of an `insert`, which *Statements* shows that way; the seven errors begin with `A testdata entry needs "table"`, which it has, and none says to write it in lines.
