---
type: journal
date: 2026-12-30
---

# The second test round

By the review. The tester (a local model) committed ten findings and two tables of what it played, T2 with 33 lines and T4. All ten were made on commits before M7.22.

## Each finding

| Finding | What the review did | Result |
|---|---|---|
| A repair that changes a part's text never reaches a database that failed half-way | Read `migace_step`: a step counts as done whatever text it had | Holds. The most serious one. [M7.28](../specs/m7-28-the-second-test-round.md)-AC-01 |
| A concurrent index build hits the lock timeout and names nobody | Held against the decision of question 154 and M7.19 | Holds: the statements outside a transaction never got the rule that waiting is no failure. AC-02 |
| After a killed runner, `status` says nothing is left to run | Read `Status.java` | Holds. AC-03 |
| A type-change part drops an administrator's view; `status` and the dry run are silent | Held against the owner's rule of 28 December and the pages | Holds as a missing word, not as a wrong act. AC-04 |
| A `when`-skipped part is not decided again by `migrate` | Known from the design: the runner's first check sends nothing to a database that holds the fingerprint | Holds: the runner and `psql` do different things with one script, and `status` contradicts `migrate`. Two rules that were each decided meet here. Question 170 |
| An index dropped by hand is never built again | By design: the ledger is asked, not the database | No defect; a wish that the project had at its start, a check of the schema itself. Question 171 |
| `mig make` writes test rows that cannot prove a primary key that is a foreign key | Read the finding and the way out it found in the manual | Holds. AC-05 |
| A split or a join: the order of the snippets, and no page | Read the play | Holds. AC-06 |
| The trigger of the bookshop overflows | Read `120-functions.sql` | Holds; a defect of the example, as the tester says. AC-07 |
| A dead session holds up later runs without being named | M7.22-AC-05 names the process and its idle time since `9a3f85a`, after the finding | To be tried again by the tester |

Nine hold, one was overtaken by the coder's work. No finding is a misunderstanding. Three name a decision or a criterion of the vault that the tool breaks, which is more than the review asked for.

## What the review thinks of the round

- The tester plays as a host and as a developer, and it reads the manual as the measure. Two findings are contradictions between two commands of MIG-Ace on the same database, which no test of the coder holds.
- It says where a thing is no defect of MIG-Ace (the overflow of the example, the data of a join that the author dropped knowingly).
- What to make better: two findings have no head with date, commit and status, and the words for the weight differ from the five of the template. Paths of its computer stand in the scenarios; the scripts under `tests/field/` are what counts.

## For the owner

Questions 169 (of the coder), 170 and 171.
