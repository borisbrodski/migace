---
type: roadmap
status: direction
---

# After the prototype

Work that the project owner moved behind the first release, M9 in the [roadmap](roadmap.md). Each entry is wanted. It is not planned in time, and none of it may block a milestone of the prototype.

Add an entry when a decision says "later" or "not in the first version". Remove it when a spec takes it up.

| Topic | What is missing | Where it was decided |
|---|---|---|
| Objects of `schema/` that use a function of the project | An index, a default or a check that calls a function of `schema/`, such as `create index … on book (normalize_title(title))`. Functions come last, in an install as in a migration, so the build refuses such a project today. Later, such an object could be made after the replaceable objects. | Question 68, 2026-12-04 |
| `expect-rows` together with `batch` | Both keys on one part are an error in the prototype. | [Answers after M4.7](decisions/answers-after-m4-7.md), 74 |
| A database outside the process | The tool works in PGlite in memory only. Later, as settings: a pool of connections to prepared databases, or a connection that may create and drop schemas, for a version of PostgreSQL that PGlite does not bring. | [Answers after M4.7](decisions/answers-after-m4-7.md), 76 |
| Dumps with `COPY … FROM stdin` | A baseline must hold `insert` statements. PGlite can read `COPY` from a blob, so a loader could take the data out of a dump. | [M5.2](specs/m5-2-proof-loop.md) |
| Adopting a database | A database that exists without a ledger is not taken over. | Question 66, deferred 2026-11-27 |
| Names in the form of the database | A project setting with which a name without quotes takes the default form of the database. | Question 39 |
| Check constraints for generated test values | `mig make` reads simple check constraints and writes a value that passes, see [M6.4](specs/m6-4-corrections.md). `mig baseline` and an entry that an author writes do not: a generated value that a check refuses is an error with a hint. | [M5.3](specs/m5-3-test-data.md) |
| The sequence of a key for test rows | A setting that names the sequence of a table, so that a generated key comes from it. | [M5.3](specs/m5-3-test-data.md) |
| Hints for renames | Options of `mig make` that say which column or table was renamed to which, or an interview that goes through every candidate. M6.1 asks one question per candidate. | [Answers after M5.4](decisions/answers-after-m5-4.md), 83 |
| Release branches that are never merged back | `mig release` sees the release files in the tree only. Later it could search the git history for the patterns of release branches and find a hotfix that was never merged. | [Answers after M6.4](decisions/answers-after-m6-4.md), 87 |
| The order of snippets by release line | The time stamp in the file name decides. A hotfix of an older line that must run before the snippets of a newer line gets its time stamp changed by hand. Later the order could be derived from the release files. | [Answers after M6.4](decisions/answers-after-m6-4.md), 88; question 16 |
| The same model from every version of PostgreSQL | For each new major version: read the bookshop and the catalogue of constructs on it, compare the model with the one of the other versions, and correct the reader where PostgreSQL describes an object differently. Fingerprints are compared only when the same PostgreSQL and the same MIG-Ace made both. | [Answers after M6.4](decisions/answers-after-m6-4.md) |
| The lowest supported version of PostgreSQL as the place of every check | With a database outside the process: prove on a server of `postgresql.version`. The lists of the functions that a native part may call stay static: a release of MIG-Ace ships one list per version of PostgreSQL that it supports as the lowest version. | [Answers after M6.4](decisions/answers-after-m6-4.md), 94 |
| A tool that checks a real database | A run does not look at the real schema. A tool of its own, MIG-Ace with Node on the computer of the client, could read a production database, compare it with what the project expects, and report differences, with a way to leave out objects of local administrators. | [Answers after M6.4](decisions/answers-after-m6-4.md), 97 |
| A project without the support of releases | A setting that switches release files and the guard off as a whole. Then a baseline may stand at any commit. | [Answers after M6.4](decisions/answers-after-m6-4.md), 98 |

## Wider types in a rolling upgrade

In the prototype every change of a type fails the proof of a rolling upgrade, also `varchar(100)` to `varchar(200)` and `integer` to `bigint`; the author makes a new column. Decided on 22 December 2026, see [Answers after M7.5](decisions/answers-after-m7-5.md). To look at again when all the relevant databases are supported: which wider types pass, on which database. With it, what the proof does not look at yet: `on delete` and `on update` of a foreign key, an identity that changes from `by default` to `always`, the increment of a sequence against the allocation size of Hibernate, domains and materialized views (question 113).

## The editor: settings files and scenarios

Decided on 27 December 2026, see [Answers after M7.5](decisions/answers-after-m7-5.md).

- **A file ending of its own for settings,** such as `.migcfg.yaml`, so that the language server of MIG-Ace can offer completion and hover there without being active on every `.yaml` file. In the prototype the settings files are served by the schemas of the project.
- **A scenario for a snippet in the editor.** A conditional snippet is written for one situation, mostly a repair. The editor could rebuild the upgrade path that led to that situation and check the snippet or part against it. In the prototype a `when` counts as true inside the snippet that is edited and as false behind it.
- **Native SQL of several databases in the editor, by tree-sitter in the language server:** validation and simple completion, the same in every editor. The owner's idea of 27 December. The prototype builds the syntax highlighting for PostgreSQL this way and a look at the grammars of the other databases ([M8.5](specs/m8-5-the-editor-after-the-answers.md)); the rest follows that look.
- **A move of columns to another table that keeps both places the same.** Decided with question 177: the rename in two phases learns another type now ([M7.36](specs/m7-36-a-rename-that-changes-the-type.md)); a construct that moves columns to another table, with a trigger of MIG-Ace for the time between the phases, comes after the prototype. Until then the proof refuses a copy that loses what the older version writes ([M7.35](specs/m7-35-two-versions-of-a-hibernate-application.md)-AC-01), and the page shows the way by hand.
- **Renaming an index or a constraint in other databases.** The rename in two phases gives a temporary name its wanted name at `finish` ([M7.24](specs/m7-24-answers-to-the-questions-158-to-167.md)-AC-08). Looked up, not tried: Oracle, SQL Server, MySQL and MariaDB rename an index without building it again; MySQL and MariaDB cannot rename a check constraint, which is added again under the wanted name there. The limits of a name differ for each database. **To investigate after the prototype, by the owner's word of 29 December:** try each rename on a server of each database. A way for MySQL that the owner named: when the support of MySQL is switched on in the configuration of a project, a rename must give new names, names that are free at `start`, so that nothing has to be renamed at `finish`; the build says so at a rename whose description keeps a name.
- **Finding Pgpool-II.** The runner refuses a pooler by the process number that the driver was told against the one that the server names ([M7.30](specs/m7-30-a-migration-does-not-go-through-a-pooler.md), question 173). Pgpool-II passes the number of the server on and is taken for a direct connection. It keeps a client in one session, so a run is safe there as far as the lock goes; its load balancing can send a reading statement to a replica, which the guards of M7.22 catch. A sign for it is to be looked for: `show pool_version` answers through Pgpool-II alone.
