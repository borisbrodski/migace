---
type: spec
status: open
---

# M7.24 Answers to the questions 158 to 167

The owner's answers of 28 and 29 December 2026; see [Answers after M7.5](../decisions/answers-after-m7-5.md). This spec grows while the questions are gone through; a part is ready to build when it stands here.

## Part one: the names in a rename (question 167)

Most often an index keeps its name when the column of an entity gets another one. The description of a rename (`new-column`, M7.21) therefore has the names that are wanted at the end.

- **M7.24-AC-01** `mig make` writes into the description, for every index and constraint of the old column, the name that `schema/` has for the one on the new column; where `schema/` has the old name, that is the old name, unchanged. It no longer puts the new name of the column into a name, and it writes no `rename index` part behind the rename for a name that the description can carry.
- **M7.24-AC-02** In a rename in two phases, a name of the description that the table or the schema still has at `start` (the index or constraint of the old column) is built under a temporary name: the wanted name, an underscore and the first eight characters of a digest of table, column and name, with the wanted name shortened so that the whole fits the limit of the database for a name (63 bytes in PostgreSQL, counted in bytes). The digest follows from the names alone: the script is the same on every build, and the phase `finish` finds the name without asking. A name that is free at `start` is built under itself.
- **M7.24-AC-03** The phase `finish` drops the old column, with which its indexes and constraints go, and then gives every temporary name its wanted name (`alter index … rename to`, `alter table … rename constraint`), each as a step of its own that can be done again: a step whose wanted name is there and whose temporary name is gone is done. Measure on a table of a million rows with writes going on how long each rename holds writes up, and write it into the journal.
- **M7.24-AC-04** The plain rename of a project without rolling upgrades keeps what it has: the column is renamed, its indexes and constraints stay under their names, and where the description wants another name, the index or constraint is renamed, never built again.
- **M7.24-AC-05** Between the phases a later part of the same upgrade that names such an index or constraint (`drop index`, `drop constraint`, `index … exists`) means the one of the new column. The script takes the temporary name there as long as the rename is not finished; where it cannot tell, the build stops the part with the reason. The case of question 151 (e), a later release that drops the index and a database that jumps over both, stays a scenario and passes.
- **M7.24-AC-06** The reader, the comparison `schema/ <= started` and the editor know the pair: an index or constraint under its temporary name counts as the one with the wanted name, as the pair of columns counts as `synced`. After `finish` no temporary name is left, which the proof holds.
- **M7.24-AC-07** The page of the rename says what an application sees between the phases: an error of the database about such a constraint names the temporary name. `RENAMED_COLUMN_CASES` gets the cases: a name that stays, a name that changes, a name at the limit of 63 bytes, two indexes whose shortened names would be the same without the digest.
