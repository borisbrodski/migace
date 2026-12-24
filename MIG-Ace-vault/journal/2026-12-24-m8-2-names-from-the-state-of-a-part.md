---
type: journal
date: 2026-12-24
milestones: [M8.2]
---

# M8.2 Names from the state of a part

The spec [M8.2](../specs/m8-2-names-from-the-state-of-a-part.md) is **in work**. This note starts with the measurements that the spec asks for, because they decide the design. Nothing of M8.2 is built yet.

## What the state of a database costs

Measured on this computer (Linux, 20 cores), with PGlite 0.5.17 in one process, for a schema of N tables with six columns, a foreign key, a check and an index each. Times in milliseconds.

| | 50 tables | 200 tables | 1,000 tables |
|---|---|---|---|
| The first database of the process | 1,396 | 1,307 | 1,283 |
| Every further database | 201 | 221 | 225 |
| Loading the schema | 63 | 258 | 1,244 |
| Reading the whole structure, as the proof does (`readModel`), first time and again | 37, 21 | 87, 62 | 354, 263 |
| One part: `alter table … add column` | 1 | 1 | 1 |
| Keeping the files of the database (`dumpDataDir`), plain | 63 | 81 | 159 |
| … their size | 40 MB | 45 MB | 83 MB |
| Restoring a database from the kept files | 221 | 299 | 599 |
| Keeping the files compressed, and restoring from them | 391, 282 | 456, 376 | 855, 732 |
| … their size | 4.6 MB | 5.3 MB | 8.7 MB |
| A part in a transaction, and back with a savepoint | 1 | 2 | 2 |
| Restoring, then ten parts | 199 | 270 | 549 |
| Building, then ten parts with the whole structure read after each | 478 | 1,024 | 4,166 |

Memory: the process had 60 MB before the first database and 1.2 to 1.6 GB with five databases alive, so a database in memory costs about a quarter of a gigabyte, whatever the number of tables up to 1,000.

## What follows for the design

The spec avoids savepoints (choice 2): "the state after each part is kept as a copy of the structure that was read, and a replay starts from the kept state of the snippet". Read literally, with a restore of the files and the whole structure read after every part, an edit in a snippet of ten parts costs about one second at 200 tables on this computer, and more on the computers of the workflow. AC-09 allows one second there. Two things make it fit, and neither is a savepoint:

1. **The parts of the edited snippet run in one transaction that is never committed.** PostgreSQL takes back the changes of the structure with the transaction. The database is at the state before the snippet again when the transaction is rolled back, which costs nothing; a replay is a rollback, a new transaction, and the parts once more, a millisecond each. A part that fails ends the transaction: it is rolled back, the parts before the failed one run again, the failed one is left out, and the parts behind it go on. Restoring files is then needed only when the editor moves to another snippet.
2. **After a part, only the names are read,** not the whole structure: the tables with their columns and the types of the columns, one query on the catalog. The checks and the completion need nothing else.

A statement that cannot run in a transaction, such as an index that is built concurrently, runs in its plain form here: the names do not depend on how an index is built.

The state before a snippet is kept on disk as the compressed files of the database: 5 MB at 200 tables, restored in under 0.4 seconds, against a build from the baseline that grows with every snippet of the project.

One database in memory for each project, about 250 MB. The limit for the memory of the process (AC-08) has to leave room for that.

## Still to do

Everything: the names of a schema, the state before a snippet with its place on disk, the parts of the open snippet in a transaction, the checks of names with the names that are close, the completion, the hints for a part that fails or is not run, the phases, the switch `editor.schema-state` with its limits, the comparison with `mig test`, and the measurements with the bookshop grown to 200 tables.
