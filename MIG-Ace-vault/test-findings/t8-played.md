# T8 played — walks that nobody wrote down

# Round of 31 December 2026

**Engine: rootless Podman 4.9.3, not Docker.** `tests/field/tree/walks.mjs` with fast-check 4.10.3, on the releases of [the tree of T7](t7-played.md).

## For the owner

- **1,765 walks with 21,823 steps found two defects and no lost value.** A walk installs a release and then does what chance says: `start`, `finish`, a full run, by the runner or by `psql`, of any release of the tree, also of one that does not fit; a session of a run is ended in the middle; an administrator adds things by hand; the applications of the releases that may run work in between. A model says after each step what must be true.
- **The first defect:** the old script without phases says "up to date" also after a `start` that failed. It is part of [this finding](2026-12-31-old-script-without-phases-says-up-to-date-in-an-upgrade.md). The walks now know it and go around it.
- **The second defect** came with the second tree: after a full run that is refused as "too old", [the version that serves cannot start any more](2026-12-31-too-old-locks-out-the-version-that-serves.md). The walks leave such a run out now.
- **After the first `mig archive` no dry run can be made, and `status` says that the upgrade would stop**: [the finding](2026-12-31-no-dry-run-and-no-status-after-an-archive.md). It came out of the comparison below. The walks had met it and only noted the code; now they ask for it.
- The search was tried against itself: told to forget that defect, it met it and made the walk smaller, down to two steps.
- **The four walks from seed 6118 on also kill the program with `kill -9` and crash the server** in the middle of a run: 112 runs were ended by the server, 160 programs killed, 153 crashes. My model had to learn one thing: after a `finish` that was cut, `start` of the same release ends well and changes nothing, and the release before still cannot start. That is right.

| PostgreSQL | Seed | Walks | Steps | Product as of | Result |
|---|---|---|---|---|---|
| 18 | 2 | 40 | 413 | 0c224df | all hold |
| 15 | 11 | 60 | 706 | 0c224df | all hold |
| 16 | 2116 | 60 | 663 | c0b5d4a | all hold |
| 16 | 2216 | 60 | 728 | c0b5d4a | all hold |
| 17 | 2117 | 60 | 718 | c0b5d4a | all hold |
| 17 | 2217 | 60 | 666 | c0b5d4a | all hold |
| 18 | 2118 | 60 | 630 | c0b5d4a | all hold |
| 18 | 2218 | 60 | 661 | c0b5d4a | all hold |
| 15 | 2115 | 60 | 698 | c0b5d4a | all hold |
| 15 | 2215 | 60 | 719 | c0b5d4a | all hold |
| 15 | 3115 | 60 | 786 | e4461cf | all hold |
| 16 | 3116 | 60 | 627 | e4461cf | all hold |
| 17 | 3117 | 60 | 695 | e4461cf | all hold |
| 18 | 3118 | 60 | 664 | e4461cf | all hold |
| 18 | 6118 | 60 | 788 | e4461cf, with kills and crashes | all hold; 102 runs ended in the middle |
| 15 | 6115 | 60 | 981 | the same | all hold; 117 |
| 17 | 6117 | 60 | 738 | the same | all hold; 99 |
| 16 | 6116 | 60 | 845 | the same | all hold; 107 |
| 18 | 7118 | 60 | 762 | the same, [the second tree](t7-played.md) | all hold; 100 |
| 16 | 7116 | 60 | 784 | the same, the second tree | all hold; 83 |
| 17 | 7117 | 60 | 887 | the same, the second tree | all hold; 117 |
| 15 | 7115 | 60 | 843 | the same, the second tree | all hold; 99 |
| 18 | 8118 | 25 | 297 | the same, with a primary that is replaced | all hold; 22 |
| 15 | 8215 | 50 | 659 | the same | all hold; 62 |
| 16 | 8216 | 50 | 722 | the same | all hold; 74 |
| 17 | 8217 | 50 | 713 | the same | all hold; 60 |
| 18 | 8218 | 50 | 660 | the same | all hold; 72 |

Seed 2116 broke at its first try, with 0c224df: that was the new way to the defect above. The numbers are from after the model learned it.

Seed 7118 broke at first as well: my model did not know the script of 2.1.0 again, whose JSON file names no release, because in this tree it is the one from before `mig release`. Seed 7116 broke at the second defect. The numbers are from after both.

**A primary that is replaced** (`--replica yes`, `tests/field/tree/two-servers.mjs`): the server has a streaming replica, and a run can end because the primary dies and the replica takes over behind the same address, as Patroni does it. The replica is asynchronous. In a third of the cases it has everything, in a third it gets nothing more once the run has begun, and in a third nothing of the run at all, also when the run had already said that it was done. What the walk asks afterwards is the same as after a crash: the releases that may run do run, no value from before the run is lost, and the same command brings the upgrade to its end. In 225 walks the primary was replaced 241 times and more than 6 MB of its log were lost with it. In the first 25 of them it was replaced 19 times, and 385 kB of its log were lost with it.

## The properties

| | Where it was looked at | State |
|---|---|---|
| P1, P10 | after the upgrades of the walks and of T7 | hold |
| P2 | [the repaired parts](rounds/2026-12-31-1.md), after each of 56 | holds there; not asked in T7 |
| P3 | walks: a dry run and a start check change neither the schema nor the state in the meta table; the comparison below: a dry run names just what then runs | holds, but for scripts with archived snippets; the rows were not compared |
| P5 | walks (a session that ended, a program killed, a server that crashed, a primary that was replaced), T6 (killed runs) | holds in what was played |
| P6 | T7, check 4 | holds |
| P7 | T7, small tables | holds there; T3 has the findings on locks and deadlocks |
| P8 | T7, check 3 | holds |
| P9 | the comparison below | holds for the runner, `psql` and the library |
| P11 | T7 and walks, since M7.31 | holds, but for the script without phases |
| P12 | rows that break a part, below | the part is named every time; [the row is not, though PostgreSQL names it](2026-12-31-failed-part-hides-the-row-that-postgresql-names.md) |
| P13 | T7 for refusals | findings: [a wrong cause](2026-12-31-next-release-before-finish-is-refused-with-a-wrong-cause.md), [what uses a column](2026-12-31-failed-part-does-not-say-what-uses-the-column.md) |
| P4, P14 | T6, T7, check 6, and five at once, below | hold in what was played |

## The runner, `psql` and the dry run side by side

`tests/field/search/same-ledger.mjs`: every one of the 55 pairs of releases in which the later one takes the earlier one, in two phases and as one full run, 110 ways, each with the runner and with `psql`, on PostgreSQL 18, product as of c0b5d4a.

- **Every row of the ledger is the same,** but for times, sessions and who ran it, and so are the schema and the rows: 110 of 110.
- **A dry run names just the parts, views, functions and triggers that then run:** 94 of 94 ways. In the 16 ways to 3.4.0 it cannot be made.

One changed row in the ledger of `psql` was noticed.

Again on PostgreSQL 17 with the product as of e4461cf: the same 110 of 110, and the same 16 ways to 3.4.0 without a dry run.

**With the library as the third program** (`Library.java` calls `MigAce.forSchema(…)` as an application does), PostgreSQL 16, product as of e4461cf: runner, `psql` and library leave the same ledger, the same schema and the same rows, 110 of 110. So P9 holds.

The second tree, PostgreSQL 17: 16 pairs, 32 ways, the three programs the same 32 of 32. The ways that end at or pass the archive in 2.2.0 have no dry run to compare with ([known](2026-12-31-no-dry-run-and-no-status-after-an-archive.md)); in all others the dry run named what ran, also a function that `schema/` no longer has.

## Five at once

`tests/field/search/all-at-once.mjs 40 5`: five programs, runner and `psql` mixed, run the same phase on one database at the same moment. 40 plays with 62 phases, on PostgreSQL 18; 4 times one program was killed with `kill -9`, 2 times the server ended the session that worked. **Every other program ended well, no step of a part was done twice, and the schema and the rows were those of one quiet run: 40 of 40.** Thirteen more interruptions came when the program had ended already. Forty more on PostgreSQL 16, with `40 9` and interruptions that wait until a part runs: 69 phases, 10 programs killed and 9 sessions ended, and the same result, 40 of 40. Forty more on PostgreSQL 17 with the product as of e4461cf, `40 77`: 25 phases with an interruption, 40 of 40. The bookshop had only the rows of its install here.

## A backup that is restored elsewhere

The page says: "The ledger travels with the database. A backup that you restore elsewhere still knows its own history." `tests/field/search/restored.mjs`: `pg_dump -Fc` of a database on PostgreSQL 15, `pg_restore` on PostgreSQL 18 into a database with another name, whose owner is another user and no superuser. Product as of e4461cf.

**It holds, 8 of 8,** for a database that was finished (two ways to go on), between the phases with one and with two renamed columns, after a part that failed, after a run that was cut in `start` and one that was cut in `finish`, and with six runs behind it. Each time:

- the start check of seven releases gave the same answers there as at home, and those of the manual;
- the dry run said the same, word for word;
- the upgrade went on where it stood, and ended with the schema of a fresh install and the rows of the database at home that went on in the same way;
- the runs from before were in the ledger, everything belonged to the new owner, and nothing was left behind.

## After a refusal

`tests/field/tree/after-a-refusal.sh`: a run is refused before its first part. After it an application of the installed release starts (`MigAceCheck` in a program of its own), and `start` of the next allowed release is run. Eleven refusals in both trees, PostgreSQL 18, product as of e4461cf.

- **Nine passed:** `start` and `finish` of a release that is too far, and full runs of older releases and of releases that lack a snippet. The state in the meta table is the same as before, the application starts, the upgrade goes through.
- **Two are a finding,** the full run that is refused as "too old": [the version that serves cannot start any more](2026-12-31-too-old-locks-out-the-version-that-serves.md).

## The proof of a path against the server

`tests/field/tree/proof-paths.sh`: `mig test --path` along 18 ways through both trees, each once with the names of releases and once with the tags of git. 11 ways that installations took on a server have to be proven, and 7 that the server refuses must not be. **36 of 36 as on the server,** and each refusal names the snippet that the release lacks.

## Rows that break a part

`tests/field/search/bad-rows.mjs`: 21 kinds of parts that an old row can break (constraints by statement and by action, a shorter type, data parts, `batch`, the checks, native SQL), each in the bookshop without rolling upgrades and in the project of the tree with them. PostgreSQL 18, product as of e4461cf, 42 plays.

- **The run failed at the part and named it:** 42 of 42.
- **After the row was repaired by hand, the same script came to its end:** 42 of 42.
- **The message names the row:** 4 of 42. PostgreSQL named it in 18. See [the finding](2026-12-31-failed-part-hides-the-row-that-postgresql-names.md).

## The connection comes back as it was

The page "Running migrations" promises: "The connection goes back to your pool as it came: with its own search path and settings, and without a lock. This holds after a failed run too." `tests/field/search/the-connection.mjs` calls the library as an application does (`Library.java`) and compares before and after every setting of the session, its locks, its temporary objects, and autocommit, isolation and read-only of JDBC. Product as of e4461cf, PostgreSQL 18.

**It holds in 30 of 30 plays.** Fifteen cases: installed; refused on an empty database; a full run, also over several releases and over an archive; `start`; `finish`; `finish` with a veto; nothing to do; an older script, refused and still allowed; a part that fails in a full run and in `start`; a lock that is not given; a run of somebody else that does not end in time. Each with a plain connection and with one that has 17 unusual settings, such as a search path that begins with another schema with a table of the same name, `standard_conforming_strings = off`, the isolation `serializable` and a `lock_timeout` of its own. The schema, the rows and the ledger were the same with both.

**One thing it does not do:** [an open transaction of the caller is committed](2026-12-31-library-commits-the-transaction-of-the-caller.md).

To play the walks again: `RELEASES=<tree>/releases RUNNER=<the staged runner> node tests/field/tree/walks.mjs --seed 2116 --walks 60 --steps 25 --postgresql 16`.
