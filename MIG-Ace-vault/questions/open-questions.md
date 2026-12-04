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
13. *Closed 2026-12-04:* triggers stay on during a run; a part may switch one off itself. See question 67 and [Answers after M4.7](../decisions/answers-after-m4-7.md).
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
32. *Closed 2026-12-04:* MigQL calls the functions of its list in [Functions](../migql/functions.md), which grows with need, and never a function of the project. Native SQL calls the functions that come with PostgreSQL. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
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
67. *Closed 2026-12-04:* a run switches off no trigger and no constraint; they stay on for the run as for every other session. An author who must switch a trigger off does it in a part. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
68. **A function of the project in an index, a default or a constraint:** *answered 2026-12-04 for parts:* a part calls no function except those of a small part API of MIG-Ace, and MigQL refuses any other call at build time, native statements included as far as a parser can see them. So a snippet cannot create such an object. See [Answers after M4.7](../decisions/answers-after-m4-7.md), also for what can and cannot be checked in native SQL. **Still open:** how an install creates such an object from `schema/`. The [review of 29 November](../journal/2026-11-29-review-of-m4-4-to-m4-7.md) recommends that an install runs the files of `schema/` in the order they were written, objects included.
69. *Closed 2026-11-29:* the catalogue uses one named target per database. See [Answers after M4.6](../decisions/answers-after-m4-6.md).
70. *Closed 2026-11-29:* found by experiment: the survivors of Stryker in the Langium code are real, so mutation testing stays on for `migql/`. See [Answers after M4.6](../decisions/answers-after-m4-6.md).
71. *Closed 2026-11-29:* examples and tests stay portable; the bookshop uses no extension, and the check of extensions stays. See [Answers after M4.6](../decisions/answers-after-m4-6.md).
72. *Closed 2026-12-04:* `batch`, `expect-rows`, `verify-before` and `verify-after` do not count for the checksum of a part, like `former-names` and `retired`. How the checksums that exist change is question 81. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
73. *Closed 2026-12-04:* the value of `expect-rows` is always a map with named bounds, never a number and never a range like `0..1000`. The names are those of question 80. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
74. *Closed 2026-12-04:* `batch` and `expect-rows` together are an error at build time, for the prototype. Support for both may come later. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
75. **The form of a baseline:** the spec [M5.2](../specs/m5-2-proof-loop.md) takes a baseline as a folder of SQL files in `baselines/<name>/`, loaded with `psql` in the order of their names, so that a plain dump of `pg_dump` works as it is. A baseline that brings no ledger is taken as a database from before the first snippet: the proof gives it an empty ledger and runs every snippet. A baseline with a ledger gets only what its ledger is missing. Is that the form, and is the rule for a missing ledger right? The other way is to say in `migace.yaml` for each baseline whether it has a ledger.
76. **`mig compile` and the database:** the script records the fingerprint of the schema that the application expects, and the fingerprint is read from a database on which `schema/` ran. So the spec [M5.1](../specs/m5-1-mig-command-and-project-file.md) lets `mig compile` start a temporary PostgreSQL. Is that acceptable for a release build, or must `mig compile` work without a database, and write a script without a fingerprint then?
77. **Generated values of test rows:** the spec [M5.3](../specs/m5-3-test-data.md) fills a column that the author left out with a plain value that is always the same: a text of the full length in a row with `fill: all` and of one character with `fill: required`, the number 1, a fixed date. A generated key counts down from the largest value of its type, because the sequence of the application starts low and Hibernate gives a table no default for its key. Are these the values? The website says that a key comes "from the sequence"; the tool cannot know which sequence belongs to a table without a setting.
78. *Closed 2026-12-04:* the functions that come with PostgreSQL are allowed in native SQL; a function of the project, of another schema or of an administrator is refused. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
79. *Closed 2026-12-04:* the part API is a set of questions about the schema in MigQL, written like `table … exists`: `constraint … exists`, `sequence … exists`, `column … is nullable`, `column … has type …`, `table … has rows` join the three that exist. They are queries of the catalogue; nothing is created in the database. See [Functions](../migql/functions.md#the-part-api).
80. *Closed 2026-12-04:* the bounds are `exactly`, `at-least`, `at-most`, `more-than` and `less-than`. `exactly` stands alone; the others combine to one lower and one upper bound. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
81. **Which rule of the checksum changes:** after the answer to 72, `verify-before` and `verify-after` no longer count. That changes the checksum of every part that has them: three snippets of the bookshop and some of the tests. The note on the checksum says that the committed list was written again for the last time on 28 November and that a rule never changes. (a) Rule `v1` is changed once more and the list written again; no database outside the tests holds a checksum yet. (b) A rule `v2` is added: new checksums are written with `v2`, and a ledger row with `v1` is compared with rule `v1`, which stays in the code. (b) costs more, and it proves now, while nobody depends on it, that an upgrade of MIG-Ace keeps the checksums of a project. The review recommends (b).
