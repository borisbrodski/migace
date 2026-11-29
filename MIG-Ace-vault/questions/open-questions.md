---
type: questions
status: open
---

# Open questions

1. **Key name for the neutral statement:** `do` or `sql`.
2. **One operation per part,** or a list of operations per part.
3. **Test-data values:** expressions with SQL quotes (`'HW'`) or plain YAML data.
4. **Spelling of the "any valid row" shortcut** in test data.
5. **Reference to a released part version in a condition:** by release name or by checksum, and its spelling.
6. **File reference form for native SQL** kept in separate files.
7. **Seed and reference data:** ordinary snippets as today, or a repeatable definition applied on every run. A new database gets these rows from `schema/` and an upgraded one from snippets (see [Execution and ledger](../architecture/execution-and-ledger.md)). Proposal: tables listed as `reference-tables` are compared row by row in the proof loop.
8. **Editor association:** whether VS Code and IntelliJ let MigQL win over the built-in `.yaml` association for `*.migql.yaml`.
9. *Closed 2026-11-21:* one Langium grammar carries the envelope and the statements, with a lexer of our own. See [the journal](../journal/2026-11-21-workspace-and-migql-parser.md).
10. **Temporary procedures in the script:** whether a session-temporary procedure may commit when called at top level in PostgreSQL. If not, the logic is inlined per part.
11. **Row-level security and grants:** deployment tier by default; confirm when a project needs them compared.
12. **DDL from entities:** whether MIG-Ace helps to generate the DDL file from the entity classes, or whether that stays the responsibility of the application build. It needs the compiled classes, the persistence unit and exactly the Hibernate version and settings used in production.
13. **Triggers during data migrations:** triggers of the old release stay active while snippets run. Whether a part can switch them off for its statement, and how, is not settled.
14. **Materialized views:** replaceable like views, or changed by snippets.
15. **Install content:** the statements of `schema/` inside the migration script, or a second script for new databases.
16. **Definition of the release order:** derive the branch from the release files, or state it in the snippet. See [Ordering](../architecture/ordering-and-releases.md).
17. **Limit for unfinished upgrades:** should `start` refuse when the last finished release is older than `compatible-with`? Without the limit, every supported release needs its own deferred test chain. See [Upgrade phases](../architecture/upgrade-phases.md).
18. **Condition on order:** `when: ran f before c`, and its spelling.
19. *Closed 2026-11-21:* the language is called MigQL. See [the decision](../decisions/migql-name-and-extension.md).
20. **Projects that release from a candidate branch:** their release files never reach the main branch, so the mapping from release to snippets is missing there. Not needed for the first users.
21. **Stability check for generated SQL:** store a hash of the generated statement per part and database in the release file. See [Language stability](../migql/stability.md).
22. *Closed 2026-11-21:* `upgrade-from` keeps its name for now.
23. **Format of acceptance scenarios.** See [Test concept](../testing/test-concept.md).
24. *Closed 2026-11-21:* the website now shows `rename column` with the `start` and `finish` phases. The two examples parse and are no longer skipped.
25. *Closed 2026-11-21:* see [MigQL syntax decisions after the first implementation](../decisions/migql-syntax-after-m1.md).
26. *Deferred 2026-11-21:* `former-names`, `before` and `after` are left out until the work on ordering starts. Their form is decided then.
27. *Closed 2026-11-21:* see [MigQL syntax decisions after the first implementation](../decisions/migql-syntax-after-m1.md).
28. *Closed 2026-11-21:* see [MigQL syntax decisions after the first implementation](../decisions/migql-syntax-after-m1.md).
29. *Closed 2026-11-21:* see [MigQL syntax decisions after the first implementation](../decisions/migql-syntax-after-m1.md).
30. *Closed 2026-11-21:* see [MigQL syntax decisions after the first implementation](../decisions/migql-syntax-after-m1.md).
31. *Closed 2026-11-21:* see [MigQL syntax decisions after the first implementation](../decisions/migql-syntax-after-m1.md).
32. **Functions in expressions:** which functions may a snippet call? The working list is in [Functions](../migql/functions.md): eleven functions, taken from the website and from what a subquery needs.
33. *Closed 2026-11-21:* see [MigQL answers after the PostgreSQL generation](../decisions/migql-answers-after-m3.md).
34. **Contributor agreement:** do contributors sign an agreement that allows a later change of licence?
35. *Closed 2026-11-21:* see [MigQL answers after the PostgreSQL generation](../decisions/migql-answers-after-m3.md).
36. *Closed 2026-11-21:* see [MigQL answers after the PostgreSQL generation](../decisions/migql-answers-after-m3.md).
37. *Closed 2026-11-21:* see [MigQL answers after the PostgreSQL generation](../decisions/migql-answers-after-m3.md).
38. *Closed 2026-11-21:* a name is exact, with or without quotes. See [the decision](../decisions/names-are-exact.md).
39. **Names without quotes on a database with another default form:** the direction is a project setting with which MIG-Ace reads names as SQL does, see [Names and case](../migql/names-and-case.md). Open: the name of the setting, and when it is built.
40. **A double quote inside a name:** not supported. Is it ever needed?
41. *Closed 2026-11-22:* every PostgreSQL version that the PostgreSQL project still supports. The lowest version may be raised when a feature needs it.
42. *Closed 2026-11-22:* Java 11. It may be raised when a feature needs it.
43. **Several statements in one part:** every statement except native SQL is now parsed, so a part could hold a list of statements. The review advises against it for now: a condition, a check, a retry and a ledger row would then belong to a group, and only PostgreSQL could undo a half-done group. Steps are not this idea: a step is generated, see the [glossary](../glossary.md).
44. *Closed 2026-11-22:* names start with the object, the first five actions are fixed, and parameters are YAML keys. See [Actions](../migql/actions.md).
45. *Closed 2026-11-23:* MigQL accepts the names that most people know, which are the forms of standard SQL with several words, and the short names as aliases. See [the answers](../decisions/answers-after-m4-3.md).
46. *Closed 2026-11-22:* the schema of the migration alone; other schemas by a parameter. See [the answers](../decisions/answers-after-m4-3.md).
47. *Closed 2026-11-23:* a condition belongs to one part and is decided once, before its first step. `when` is removed from the snippet. A single part can be `retired`. `ran` names a part, never a whole snippet. See [the answers](../decisions/answers-after-m4-3.md). The renaming of a part is question 63.
48. *Closed 2026-11-22:* a skipped part had nothing to do; the fingerprint is stored. See [the answers](../decisions/answers-after-m4-3.md).
49. *Closed 2026-11-22:* every try leaves a row; a try that did not end is marked. See [the answers](../decisions/answers-after-m4-3.md).
50. *Closed 2026-11-22:* the sessions that held the lock are written into the try and the log. See [the answers](../decisions/answers-after-m4-3.md).
51. *Closed 2026-11-22:* every limit is a parameter, with generous defaults. See [the answers](../decisions/answers-after-m4-3.md).
52. *Closed 2026-11-22:* the message stays as the driver gives it. See [the answers](../decisions/answers-after-m4-3.md).
53. *Closed 2026-11-22:* binaries only from official sources; the npm package is replaced. See [the answers](../decisions/answers-after-m4-3.md).
54. *Closed 2026-11-22:* `npm test` runs no Java tests. See [the answers](../decisions/answers-after-m4-3.md).
55. *Closed 2026-11-22:* Stryker, with limited memory; a small job in the workflow is allowed. See [the answers](../decisions/answers-after-m4-3.md).
56. *Closed 2026-11-22:* an error at build time. See [the answers](../decisions/answers-after-m4-3.md).
57. *Closed 2026-11-22:* a run uses the ledger of its own schema only. See [the answers](../decisions/answers-after-m4-3.md).
58. *Closed 2026-11-22:* a name counts with its characters, also when it is a keyword. See [the answers](../decisions/answers-after-m4-3.md).
59. *Closed 2026-11-22:* the script does not compute the fingerprint. See [the answers](../decisions/answers-after-m4-3.md).
60. *Closed 2026-11-23:* agreed. A short single wait for a lock, many attempts that give about fifteen minutes in sum, no time limit for a statement.
61. *Closed 2026-11-23:* agreed. The text of a blocking statement is not stored.
62. *Closed 2026-11-23:* the ledger remembers a checksum of every replaceable object; a parameter of a run replaces all of them. See [Replaceable objects](../architecture/replaceable-objects.md).
63. *Closed 2026-11-27:* `former-names` on a part and on a snippet; a run stops before a snippet that has a ledger row of an unknown part and a part that did not run. See [the answers](../decisions/answers-after-m4-3.md).
64. *Closed 2026-11-27:* a project with one database keeps `schema/` flat; a project with several has one folder per database. Both are supported. The first version of MIG-Ace has one database. See [Replaceable objects](../architecture/replaceable-objects.md).
65. *Closed 2026-11-27:* a snippet that uses a view, a function or a procedure of the project is an error at build time. See [Replaceable objects](../architecture/replaceable-objects.md).
66. **Adopting a database:** deferred by the project owner on 2026-11-27. The first version has no adopt: a new database is created by the script, which creates the ledger and records the snippets as included, and the data is imported afterwards. For later: the `mig` tool will not have a connection to such databases, so a comparison from outside is not possible. A possible way is code in the script that goes through the objects of the database and computes checksums.
67. **Triggers during a run:** a data part fires the triggers of the table it writes, in the state of the older release. Should a run switch triggers off for itself, while other sessions keep them? Two ways were measured on PostgreSQL 18, see the [note](../journal/2026-11-27-triggers-during-a-run.md). (a) `session_replication_role = replica` for the session: also switches off the checks and the cascading of foreign keys for the run, and needs a right that a superuser grants. (b) `alter table … disable trigger user` inside the transaction of a data part: foreign keys keep working and the owner of the table may do it, but other sessions that write the table wait until the part ends. The review recommends (b).
68. **A function of the project in an index, a default or a constraint:** a snippet cannot create such an object, because functions are installed after the snippets and snippets do not use them. Is that acceptable for the first version, or should functions that do not exist yet be created before the snippets for this one purpose? The [review of 29 November](../journal/2026-11-29-review-of-m4-4-to-m4-7.md) recommends two answers. An install runs the files of `schema/` in the order they were written, objects included, so that everything that `schema/` can create can be installed. A snippet keeps the limit for the first version.
69. *Closed 2026-11-29:* the catalogue uses one named target per database. See [Answers after M4.6](../decisions/answers-after-m4-6.md).
70. *Closed 2026-11-29:* found by experiment: the survivors of Stryker in the Langium code are real, so mutation testing stays on for `migql/`. See [Answers after M4.6](../decisions/answers-after-m4-6.md).
71. *Closed 2026-11-29:* examples and tests stay portable; the bookshop uses no extension, and the check of extensions stays. See [Answers after M4.6](../decisions/answers-after-m4-6.md).
72. **`batch`, `expect-rows` and the checksum:** the draft of [M4.7](../specs/m4-7-data-parts.md) lets neither key count for the checksum of a part, like `former-names` and `retired`: they say how a part runs and when it stops, not what it changes. Today every other key counts, `verify-before` and `verify-after` included. Is that right? The [review of 29 November](../journal/2026-11-29-review-of-m4-4-to-m4-7.md) agrees: neither key counts. It adds that `verify-before` and `verify-after` are guards of the same kind and could be treated the same before the first public release, not after it.
73. **`expect-rows` with one number:** the grammar allows `expect-rows: 5`. The draft reads it as exactly five rows. Or should it mean "at most five"? The [review of 29 November](../journal/2026-11-29-review-of-m4-4-to-m4-7.md) agrees with exactly five; at most five is `0..5`.
74. **`expect-rows` together with `batch`:** the portions of a batch are committed one by one, so a number outside the range cannot be undone at the end. The draft counts the rows that the statement would change before the first portion and fails before anything changes. Alternatives: an error at build time for both keys together, or a check after each portion that stops the batch. The [review of 29 November](../journal/2026-11-29-review-of-m4-4-to-m4-7.md) agrees with the count before the first portion. The count is a picture of one moment.
75. **The form of a baseline:** the spec [M5.2](../specs/m5-2-proof-loop.md) takes a baseline as a folder of SQL files in `baselines/<name>/`, loaded with `psql` in the order of their names, so that a plain dump of `pg_dump` works as it is. A baseline that brings no ledger is taken as a database from before the first snippet: the proof gives it an empty ledger and runs every snippet. A baseline with a ledger gets only what its ledger is missing. Is that the form, and is the rule for a missing ledger right? The other way is to say in `migace.yaml` for each baseline whether it has a ledger.
76. **`mig compile` and the database:** the script records the fingerprint of the schema that the application expects, and the fingerprint is read from a database on which `schema/` ran. So the spec [M5.1](../specs/m5-1-mig-command-and-project-file.md) lets `mig compile` start a temporary PostgreSQL. Is that acceptable for a release build, or must `mig compile` work without a database, and write a script without a fingerprint then?
77. **Generated values of test rows:** the spec [M5.3](../specs/m5-3-test-data.md) fills a column that the author left out with a plain value that is always the same: a text of the full length in a row with `fill: all` and of one character with `fill: required`, the number 1, a fixed date. A generated key counts down from the largest value of its type, because the sequence of the application starts low and Hibernate gives a table no default for its key. Are these the values? The website says that a key comes "from the sequence"; the tool cannot know which sequence belongs to a table without a setting.
