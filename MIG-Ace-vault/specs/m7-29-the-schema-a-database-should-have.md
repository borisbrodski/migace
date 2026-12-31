---
type: spec
status: in work
---

# M7.29 The schema a database should have

Question 171, decided by the owner on 30 and 31 December 2026; the design is the owner's. See [Answers after M7.5](../decisions/answers-after-m7-5.md).

Today nothing compares a real database with what a release expects: a run asks the ledger, not the database. An index that somebody dropped by hand is never missed, and a part that did something else on a server than in the proof is not noticed. The first idea of the project was a check of the schema itself. This spec brings it back, at the two moments at which a database is in a settled state.

## The three things to build

1. A description of a schema as JSON: every object that matters, with its properties that matter.
2. That description made from the model in memory, for any database.
3. A native procedure, one for each database and for the prototype the one of PostgreSQL, that takes the JSON, compares the schema of a real database with it, and says every difference in words.

## Part one: the description

- **M7.29-AC-01 Measure first.** Before the format is fixed, write into the journal how PostgreSQL 15, 16, 17 and 18 and the PostgreSQL in memory give back what a schema holds, for the bookshop and for the odd types of the round trip of `mig make`: types and their lengths, defaults, check constraints, the columns, expressions and conditions of indexes, generated columns, identities, the rules of foreign keys, enums and domains, sequences. For each: is it the same text on all five? Where it is not, what makes it the same. This decides what "structural" has to mean for an expression.
- **M7.29-AC-02 The format.** Propose the format in the journal, with the bookshop's `orders` and `customer` as the example, before it is built; the names are provisional. Its rules, which are decided:
  - Structure in place of text wherever a thing has structure: a column is its name, its type with length and scale, whether it is mandatory, its default; an index is its name, its columns or expressions in their order, whether it is unique, its method, its condition; a foreign key is its columns, the table and columns it points to, and its rules; and so on.
  - **No digests.** A short value is itself. An expression is itself, in the form that AC-01 found to be the same on every version; where a part of it cannot be made the same, the journal says so and the question goes to the owner before anything is hidden in a digest.
  - **The same for every version of PostgreSQL**, and a form that another database can fill: the kinds of object and the names of the properties are those of the model, not those of a catalog of PostgreSQL. A type is written as the model writes it.
  - What nobody cares about is not in it and is never compared: tablespaces and storage, owners and rights, statistics, the order of the columns of a table (an upgraded table has its new columns at the end), comments. The list is in the journal and on the page.
  - The schema of the project and nothing else. The tables of the ledger and every object with the prefix of MIG-Ace are not in it.
- **M7.29-AC-03 What stands for views, functions, procedures and triggers.** PostgreSQL gives the text of a view back in its own words, which differ between versions. So the description has for a view its name and its columns with their types, and for a function its name, its arguments and what it returns; that the text is the one of `schema/` is what the ledger already records when it creates or replaces the object. Say in the journal what that leaves unseen (a view that somebody replaced by hand with the same columns) and whether the measurement of AC-01 allows more.
- **M7.29-AC-04 From the model.** The description is made from the model in memory at the build, by code of `core/` that knows no database, and is part of the migration script, as a text that the script hands to the procedure: one file, as before. It follows from `schema/` alone, so the fingerprint is the same for two builds of the same sources. `mig compile` also writes it as a file beside the script, for a person to read.

## Part two: the procedure

- **M7.29-AC-05** A function of the script for PostgreSQL takes a description and gives the differences between it and the schema of the session: what is missing, what is there and not in the description, and what differs, each with the kind of the object, its name, the property, the value that was expected and the value that was found. It reads the catalog and changes nothing. It is written for PostgreSQL 15 to 18, and a test on a server of each holds it against the bookshop installed there: no difference.
- **M7.29-AC-06 The messages.** One line for each difference, in words a host and a developer both understand: "The table `orders` has no index `ix_orders_customer`. The release 1.5.0 has it on the column `customer_id`." At their end, once, what can be done: correct the schema, or put an object that an administrator manages on the ignore list, or ignore the check for this run, with the commands for the last two and the sentence that neither is recommended and can lead to errors later, such as a clash of names with a later release. The page of messages has them.
- **M7.29-AC-07 The ignore list.** A table of the ledger: the kind of an object, its name, and optionally a property; a row means that the checks do not look at that object, or at that property of it. An object that is there and not in the description is a difference unless a row names it: the owner's rule is that an administrator does not change the schema, and the list is the word of an administrator that this one object is theirs. `migace-runner ignore` (provisional: `add`, `remove`, `list`, with a reason and who added it) writes the rows; the page shows the same as SQL. A row that names an object of the description is allowed and is said aloud at every check: the release has that object, and somebody chose not to look at it.

## Part three: the two checks of a migration

- **M7.29-AC-08 The states.** The ledger keeps the descriptions of a schema with their state. One at most is **active**: the schema was verified against it. A run that begins to change a database marks the active one as **historical** and the schema is **migrating**. The states and the description are read by `status`.
- **M7.29-AC-09 The check before.** A run that has something to do, on a schema with an active description, first verifies the schema against that description. Differences end the run before it changes anything, with the messages of AC-06. When it passes, the description becomes historical and the schema migrating. A schema that is migrating already (a run that is started again after a failure, a kill or a lock) skips the check before: the run before changed the schema on purpose. A schema without an active description (a database migrated before this spec, an empty database, a run with the checks ignored before) skips it too and says so in one line.
- **M7.29-AC-10 The check after.** At the end of a full run, and with rolling upgrades at the end of the phase `finish`, the schema is verified against the description of the script. When it passes, the description is saved as the active one and the run ends as today. The phase `start` verifies nothing after itself and leaves the schema migrating: what a schema holds between the phases depends on the release it came from.
- **M7.29-AC-11 When the check after fails.** The run says every difference and ends with an outcome of its own, `not verified`. The parts are done and stay done; the fingerprint of the script is not stored and the phase `finish` is not marked, so that no application starts on a schema nobody vouches for, and the schema stays migrating. It breaks no installation in the sense of M7.18: a phase is not refused for it. The difference is for the team of the developers or the administrators. A run of the same script, or of a patched one, finds its parts done, makes the check again, and when it passes saves the active description and ends well. **This paragraph is the review's reading of the owner's answer; say in the journal if something in the script speaks against it.**
- **M7.29-AC-12 The two options.** `--skip-check-before` and `--skip-check-after` at the commands of the runner that change a database, the same two as methods of the Java API and as run parameters for `psql` (the names are provisional). A run with one of them says so at its start and its end, records it in its row of the ledger, and writes **no** active description: the schema stays without one until a run verifies it. With `--skip-check-after` the run stores the fingerprint and ends as it does today. The chart has no value for them: they are the word of a person in an emergency.
- **M7.29-AC-13 `migace-runner verify`.** The command of the owner's name. It changes nothing. On a schema with an active description it verifies against that one and says "healthy" or the differences; with a script in hand it also says whether the database is at the release of the script. On a schema that is migrating it says so, names the run that left it there, and lists the differences to the description of the script with the sentence that parts which have not run explain some of them. With `psql` it is a run parameter of the script, as the dry run is. `status` shows the state in its first block.
- **M7.29-AC-14 The start of an application** is unchanged: `MigAceCheck.verify()` compares fingerprints and reads the phase, and makes no check of the schema. A migration at the start (`migrateIfRequired()`) makes both checks, because it is a run.

## Part four: the proof and the tests

- **M7.29-AC-15** `mig test` makes the same two checks in every upgrade it plays, with the procedure of the script: a path whose result the procedure would refuse fails the proof at the build and not on a server. The proof of today, the comparison of two models, stays; where the two disagree about a database, that is an error of MIG-Ace, and a test holds them against each other for the bookshop and for the cases of the round trip.
- **M7.29-AC-16** On a real PostgreSQL of each version: an upgrade of the bookshop from every baseline passes both checks; and each of these is found, with its message: an index dropped by hand (the tester's finding), an index and a view added by hand, a column widened, a default changed, a check constraint replaced by another of the same name, a column dropped and added again with another type. Then the same with a row of the ignore list for each, and with each of the two options.
- **M7.29-AC-17** The scenarios of `tests/mistakes/` get what this changes: a part that did something else on an installation than in the proof is now found at the end of the run that did it. The pages: one for the host, "Is my database what it should be", one for the developer about what the description holds and what it leaves out, and the page of the ledger for the new tables.

## Not in this spec

- A check of the rows of a table. Only the schema.
- A check after the phase `start`.
- A repair. The procedure says what differs and changes nothing.
- The procedures of other databases.
