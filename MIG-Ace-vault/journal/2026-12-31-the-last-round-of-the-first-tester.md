---
type: journal
date: 2026-12-31
---

# The last round of the first tester

By the review. The first tester (a local model) pushed its last work on 30 and 31 December: the head and the severity of its findings in the form of the template, every finding of the round before tried again on `3e3b4e4`, five more stories of T4, the load program and the numbers of a quiet system (T1), the first part of T6 with a replica, and two new findings. A more capable tester takes over.

## The two new findings

| Finding | What the review did | Result |
|---|---|---|
| An older script takes a newer database back, and says nothing | Read the play and its log lines; held against M7.24-AC-11 and AC-12 | Holds, and it is the most serious finding so far: an older instance of an application that migrates at its start drops the views of the newer release and starts. No criterion forbade it. [M7.31](../specs/m7-31-an-older-script-and-a-newer-database.md)-AC-01 to AC-05 |
| The check on a replica that is behind does not name the replica | Read the play | Holds. M7.31-AC-06 |

## What else the round showed

- **T1:** the load program runs against the sample that is the bookshop now. A quiet system: no failed request at 10, 50 and 200 requests a second; the middle duration 2 to 5 ms; on the grown variant the 99th hundredth is 41 to 62 ms, on the small one 6 to 12 ms. The tester found and corrected two mistakes of its own measurement on the way and wrote down how.
- **T6, a primary with a replica:** every command refuses a replica clearly and changes and locks nothing; an address with both servers works as the driver says. One finding (above).
- **T4, five more stories:** a repair without `changed` is refused; a late merge of a snippet that adds a column twice is refused by `mig test`; a `when` on rows runs a repair on an installation that never had the mistake, which is what the manual says and what an author has to know.
- **The dead session** that holds the lock of a run is named now, with its idle time (M7.22-AC-05): corrected.
- A database with the ledger of the format before upgrades with the new script, by the runner and by `psql`.

## What the first tester leaves

Twenty-three findings in three days, of which twenty-one hold; scripts for the ground, the load, the measure, the comparison of two schemas, a relay for cut connections, and a replica; and tables of what was played for T1, T2, T4, T5 and T6. It could not run a pooler or a cluster. That is where the next tester starts: [The next session](../test-specs/next-session.md), and the new test specs T7 to T9.
