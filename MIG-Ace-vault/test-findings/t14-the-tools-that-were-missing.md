---
type: note
spec: T14
---

# The tools that were missing, when other people's projects came to MIG-Ace

The most needed first. Each has the projects that needed it, and what I wrote or did by hand in its place.

| What was missing | Needed by | In its place |
|---|---|---|
| **A database that is in use comes under MIG-Ace** (`--adopt`, question 66) | PetClinic, JHipster, Keycloak, Mastodon | a new database by the script, its seed rows truncated, `pg_dump --data-only` into it. It needs a stop of the application as long as the copy takes, and it copies the positions of the sequences too, with their mistakes |
| **A release for each state of an old project.** The schema files of a commit into `schema/`, `make`, `test`, `release`, `compile`, and on to the next commit | PetClinic, 4 times; JHipster, 10 times; Keycloak, 9 times; Mastodon, 10 times | `tests/field/ports/replay.mjs`, forty lines: a folder with one schema for each version, and a file of answers |
| **The schema of a version out of the history of Liquibase.** Run the files of a version on an empty database, and take `pg_dump` of it | JHipster, 10 times; Keycloak, where the image of a version does it | `tests/field/ports/jhipster/States.java` and `states.mjs`, `keycloak/states.mjs` |
| **The comparison of two real databases**, or of one with a release: what is there more, what less. `mig test` has it inside, for the databases that it builds | all four, for the upgrade of the project itself | a query on the catalogue, written again |
| **Which rows belong to the schema.** `pg_dump --schema-only` has none, and a new installation without the two roles and the first administrator of JHipster is of no use | JHipster | nothing; the rows came from the old database |
| **A baseline out of a database that the application filled.** [The proof loop](https://migace.openbrod.org/docs/proof-loop/) advises real data where the shape matters, and no page says how | Keycloak; any project with numbers in a text column | `tests/field/ports/real-baseline.mjs`: the script of the release, the rows with `pg_dump --data-only`, and `pg_dump --inserts` of both with the ledger |
| **The ledger of the tool before.** An application with Liquibase or Flyway inside looks for its own table at each start, also when MIG-Ace did the work | Keycloak; JHipster has a switch for it | the two tables copied from a new database of the newest version |
| **The list of data moves of the old tool.** What its files change in rows, beside the schema: a comparison of schemas does not show it, and the proof is green without it | Keycloak, 17 files and 19 classes in Java; Mastodon, about 64 of 268 files in Ruby | a search through the files for `update`, `insert`, `delete`, `sql` and `customChange`. At Mastodon I still missed five, and only the comparison with its own upgrade showed them |
| **Answers for `mig make` out of a file.** With `--batch` a rename that is none becomes a `todo`, and the parts behind "no" are to be written by hand; in a terminal one "n" writes them | Keycloak and Mastodon, in every repetition | `tests/field/ports/ask.py`, which answers in a terminal |
| **A part moved to the other phase.** `phase: finish` written at it, and the part put behind all others of its snippet; the message names the part and the phase, so the editor could do both | Keycloak, 8 parts in two releases | an expression in the answers, and ten lines in `replay.mjs` that sort |
| **What the rows that exist get from a new default.** `add column … default 1` gives every old row a 1. `mig make` could ask for it, as it does for a mandatory column without a default | Mastodon, where it would have changed the address of every account | an `update` by hand, after the comparison of the rows |
| **Equal rows before a new unique index.** `mig make` writes the index, the proof stops at it, and the delete is the same sentence each time: `delete from t where exists (select 1 from t older where older.a = t.a and older.id < t.id)` | Mastodon, 8 times | a helper in `answers.py` |
| **A step of the application between two releases.** A value that the application encrypts or computes cannot move in SQL. The run has to stop until it is done | Mastodon, for the private keys | two runs with the step between them, and a part in native SQL that raises an error |
| **A dump as the files of `schema/`.** The prefix `public.`, and `WITH NO DATA` at a materialized view | Mastodon | `tests/field/ports/mastodon/ready.mjs` |
| **Test values that differ from row to row**, for unique indexes and for the type `inet` | Mastodon, in every release | sixty expressions in the answers, made from the unique indexes |
