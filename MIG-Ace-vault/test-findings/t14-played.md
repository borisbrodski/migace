---
type: played
spec: T14
---

# T14 Other people's projects: what was played

Nothing of a project is in this repository, only the scripts in `tests/field/ports/<project>/`, which fetch it. The data is made up, and made by the application itself.

| | Spring PetClinic |
|---|---|
| Licence, what of it | Apache License 2.0; 43beff9 (6 January 2022) to 3be767b (14 December 2026) |
| Tables, migrations | 7 tables; no migration tool: a `schema.sql` with `if not exists`, run at every start |
| Releases replayed | 4, which are all states of its schema for PostgreSQL |
| 1. The first hour | its two files taken as they are, 0 statements refused; rows in 1 of 7 tables until [the sequences stand behind its rows](2027-01-01-rows-of-schema-with-their-keys-leave-the-sequence-at-one.md) |
| 2. The history | 3 steps, 10 parts, no `todo`; 2 steps right, 1 [right by hand](2027-01-01-unique-constraint-stops-at-the-rows-that-the-tool-wrote-before.md) |
| 3. The real upgrade | right, PostgreSQL 15 and 18: every row, and the schema of a new database |
| 4. Rolling | not played: no middle size |
| 5. A year | not played |
| Product | ac82f09 |

## Spring PetClinic

Its oldest application for PostgreSQL made the database, and forty owners with eighty pets were put in through its forms. Then the same database went two ways to the schema of today:

| | By MIG-Ace, 1.0.0 to 1.3.0 | By PetClinic itself: its newest application starts on it |
|---|---|---|
| Rows | all there, unchanged | all there, unchanged |
| The schema, against a new database | the same | **seven indexes twice**, because they got names and `create index if not exists` makes them again; **two columns still mandatory**, because `create table if not exists` changes no table |
| The newest application: read fifty owners with their pets | right | right |
| … save a new owner | right | right |
| … save a new pet | right | **error 500**: `null value in column "owner_id"` |
| … the same pet name again | refused, as its new rule wants | refused |

`mig make` saw that the seven indexes only got names, and wrote seven times `alter index … rename to`. For the two columns it wrote `drop not null`. Nobody had to write a part.

The first four visits are refused on the database of MIG-Ace too, `duplicate key … visits_pkey`. That is the mistake of 2022 in the sequence of the old database, which the port copied faithfully; the fifth is saved. The application of 2022 cannot save a visit at all, because of a `LazyInitializationException` of its own, so the play has no visits but those of `data.sql`.

**What stood in the way,** in the order in which it came:

1. The database exists before MIG-Ace, and `--adopt` is not built: a new database by the script of 1.0.0, its seed rows truncated, the rows copied with `pg_dump --data-only`. See [the tools that were missing](t14-the-tools-that-were-missing.md).
2. The sequences behind the seed rows.
3. The test rows of 1.1.0 against the unique index of 1.2.0.

To play it again: `sh tests/field/ports/petclinic/build.sh <folder>`, then `MIG= RUNNER= PETCLINIC=<folder> HELP=1 node tests/field/ports/petclinic/port.mjs`; less than two minutes, and without `HELP=1` what a team meets first.

## For the showcase

Too early for a proposal: one of five projects. PetClinic has something to show, because its own upgrade leaves a database on which its newest application cannot save a pet. It is small, and it has no change with data and no rolling upgrade in its history.
