---
type: played
spec: T14
---

# T14 Other people's projects: what was played

Nothing of a project is in this repository, only the scripts in `tests/field/ports/<project>/`, which fetch it. The data is made up, and made by the application itself.

| | Spring PetClinic | The sample application of JHipster |
|---|---|---|
| Licence, what of it | Apache License 2.0; 43beff9 (6 January 2022) to 3be767b (14 December 2026) | Apache License 2.0; v2.20.0 (25 August 2015) to v10.0.0-beta.0 (2026) |
| Tables, migrations | 7 tables; no migration tool: a `schema.sql` with `if not exists`, run at every start | 10 tables, later 7; Liquibase, whose six files are written anew in every version |
| Releases replayed | 4, which are all states of its schema for PostgreSQL | 10 |
| 1. The first hour | its two files taken as they are, 0 statements refused; rows in 1 of 7 tables until [the sequences stand behind its rows](2027-01-01-rows-of-schema-with-their-keys-leave-the-sequence-at-one.md) | the file of `pg_dump` taken as it is, but for [two lines](2027-01-01-schema-file-of-pg-dump-stops-at-restrict.md); rows in all tables |
| 2. The history | 3 steps, 10 parts, no `todo`; 2 steps right, 1 [right by hand](2027-01-01-unique-constraint-stops-at-the-rows-that-the-tool-wrote-before.md) | 9 steps, 64 parts, 20 `todo`; 3 steps right as made or with "yes" to each `todo`, 6 right by hand, 0 not possible |
| 3. The real upgrade | right, PostgreSQL 15 and 18: every row, and the schema of a new database | the same |
| 4. Rolling | not played: no middle size | not played |
| 5. A year | not played | not played |
| Product, my time | ac82f09, a quarter of an hour | ac82f09, 25 minutes |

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

## The sample application of JHipster

Every version of JHipster writes the sample anew, and its Liquibase files too, under the same names. So its history has all that a schema goes through in eleven years, and no migration: between v2.20.0 and v10 the files that there were are changed in place. `states.mjs` lets Liquibase build each version on PostgreSQL (up to v7.0.0 the sample is made for MySQL; two things are filled in, the script says which), `replay.mjs` makes the releases.

What `mig make` recognised without a word from me: two tables and eight columns with another name; seven primary keys such as `"JHI_USER_pkey"` that became `jhi_user_pkey`; the foreign keys that got another name with them; `label` that became `jhi_label` and two versions later `label` again. Each rename of a table or a column came as a `todo` with the question whether it is one, and "yes" was right each time.

Six answers by hand:

| Step | The `todo` or the proof | What I wrote |
|---|---|---|
| v3.0.0 | a value for the empty `email`, now mandatory | `login \|\| '@localhost'` |
| v3.12.0 | four types get shorter | `using substring(x, 1, n)`; `left` is [unknown](2027-01-01-message-sends-to-a-file-that-nobody-has.md) |
| v4.0.0 | the key of a table gets shorter, and two keys become one: red in the proof | the sessions whose token does not fit any more go |
| v5.0.0 | a value for the empty `password_hash`, now mandatory | `'!'`, which no password has |
| v6.0.0 | `email` gets shorter | `using substring(…)` |
| v7.0.1 | four identities become one sequence: which key does it feed? | the highest key of all four; the `todo` is written for one table |

**The upgrade.** A database of v2.20.0 with forty users, sixty accounts, 2,000 operations and 5,840 links went to v10 in one run of half a second. Every value is where it belongs, the schema is that of a new database, and the newest application read all operations with their labels through its API and saved one more of everything. PostgreSQL 15 and 18. These rows I wrote with SQL, because an application of 2015 for MySQL does not run here.

The application of v7.0.1 (April 2021) filled a second database through its API, and two ways led to v10:

| | By MIG-Ace | By the project itself |
|---|---|---|
| The newest application | starts, reads 300 of 300 operations, saves | **does not start:** `ValidationFailedException … initial_schema.xml … was: 8:9452… but is now: 8:319f…` |

The schema had not changed in these five years, only the files had.

To play it again: `sh tests/field/ports/jhipster/build.sh <folder>`, then `states.mjs`, `../replay.mjs` with `ANSWERS=jhipster/answers.json`, `port.mjs`; five minutes after the build.

## For the showcase

Too early for a proposal: two of five projects. The sample of JHipster has the better story: eleven years, renames that come back, a key that gets shorter, and a newest application that refuses its own older database. PetClinic has something to show, because its own upgrade leaves a database on which its newest application cannot save a pet. It is small, and it has no change with data and no rolling upgrade in its history.
