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
16. *Moved 2026-12-18 behind the prototype:* the order by release line. Until then the time stamp in the file name decides, see question 88 and [Answers after M6.4](../decisions/answers-after-m6-4.md).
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
68. *Moved 2026-12-04 behind the prototype:* an index, a default or a check of `schema/` that uses a function of the project stays refused by the build in the first version. See [After the prototype](../after-the-prototype.md).
69. *Closed 2026-11-29:* the catalogue uses one named target per database. See [Answers after M4.6](../decisions/answers-after-m4-6.md).
70. *Closed 2026-11-29:* found by experiment: the survivors of Stryker in the Langium code are real, so mutation testing stays on for `migql/`. See [Answers after M4.6](../decisions/answers-after-m4-6.md).
71. *Closed 2026-11-29:* examples and tests stay portable; the bookshop uses no extension, and the check of extensions stays. See [Answers after M4.6](../decisions/answers-after-m4-6.md).
72. *Closed 2026-12-04:* `batch`, `expect-rows`, `verify-before` and `verify-after` do not count for the checksum of a part, like `former-names` and `retired`. How the checksums that exist change is question 81. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
73. *Closed 2026-12-04:* the value of `expect-rows` is always a map with named bounds, never a number and never a range like `0..1000`. The names are those of question 80. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
74. *Closed 2026-12-04:* `batch` and `expect-rows` together are an error at build time, for the prototype. Support for both may come later. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
75. *Closed 2026-12-04:* a baseline is a dump of a database state and always has a ledger. MIG-Ace makes the first one: install with the ledger, test rows in every table, dump. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
76. *Closed 2026-12-04:* the tool works on PGlite in memory, for the prototype only there; `mig compile` and the proof included. A pool of connections or a connection that may create schemas come later, as settings. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
77. *Closed 2026-12-04:* the proof uses plain generated values. An LLM, where one is configured, adds realistic rows to a new baseline, already in the prototype; the tests use a fake that answers from a committed file. See [Answers after M4.7](../decisions/answers-after-m4-7.md) and [M5.4](../specs/m5-4-llm-rows.md).
78. *Closed 2026-12-04:* the functions that come with PostgreSQL are allowed in native SQL; a function of the project, of another schema or of an administrator is refused. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
79. *Closed 2026-12-04:* the part API is a set of questions about the schema in MigQL, written like `table … exists`: `constraint … exists`, `sequence … exists`, `column … is nullable`, `column … has type …`, `table … has rows` join the three that exist. They are queries of the catalogue; nothing is created in the database. See [Functions](../migql/functions.md#the-part-api).
80. *Closed 2026-12-04:* the bounds are `exactly`, `at-least`, `at-most`, `more-than` and `less-than`. `exactly` stands alone; the others combine to one lower and one upper bound. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
81. *Closed 2026-12-04:* rule `v1` stays; the keys of question 72 are left out like `retired`, and the committed list is written again once. See [Answers after M4.7](../decisions/answers-after-m4-7.md).
82. *Closed 2026-12-05:* `mig make` writes test data entries; with an LLM they get realistic values, and the LLM sees the whole schema with comments up to the configured length of context. See [Answers after M5.4](../decisions/answers-after-m5-4.md) and [M6.3](../specs/m6-3-llm-test-data.md).
83. *Closed 2026-12-05:* renames are detected and asked about; hints as options may come later. A removal is confirmed in a terminal; `--batch` accepts it and prints a note. See [Answers after M5.4](../decisions/answers-after-m5-4.md).
84. *Closed 2026-12-17:* MigQL gets `current_date` and `current_timestamp` as values, as HQL has them. See [the answers](../decisions/answers-after-m6-2.md) and [M6.4](../specs/m6-4-corrections.md).
85. *Closed 2026-12-17:* rings are detected and handled without the author noticing, up to some level of complexity; one snippet for the ring stays. See [the answers](../decisions/answers-after-m6-2.md) and [M6.4](../specs/m6-4-corrections.md).
86. *Closed 2026-12-17:* `mig make` chooses a value that passes the check: from the check, from the LLM, or from the author; without a console it fails. See [the answers](../decisions/answers-after-m6-2.md) and [M6.4](../specs/m6-4-corrections.md).
87. *Closed 2026-12-18:* `mig release` uses the release files in the tree. Release branches that are never merged back are found later, by a search of the git history for the patterns of release branches. See [Answers after M6.4](../decisions/answers-after-m6-4.md) and [After the prototype](../after-the-prototype.md).
88. *Closed 2026-12-18:* the order stays by the time stamp in the file name. An author changes the time stamp to move a snippet; the `uid` inside never changes and keeps it the same snippet. A wider solution may come later, see [After the prototype](../after-the-prototype.md). See [Answers after M6.4](../decisions/answers-after-m6-4.md).
89. *Closed 2026-12-18:* `mig release` makes no baseline. A project keeps a single baseline for now, at the oldest version in production, and moves it by hand with `mig baseline`. See [Answers after M6.4](../decisions/answers-after-m6-4.md).
90. *Closed 2026-12-18:* the generated `doc` is short by default, and the author can choose: in the project file, checked in with the source, or for the user alone, as `git config` and `git config --global` do. See [Answers after M6.4](../decisions/answers-after-m6-4.md) and [M6.5](../specs/m6-5-corrections.md).
91. *Closed 2026-12-18:* the baseline is moved with `mig baseline <name> --at <git revision>`: the old baseline is migrated with the project as it was at that revision, proven against the `schema/` of that revision, and dumped. `mig test --path` replays a concrete upgrade path the same way. Views, functions and triggers stay in a baseline. See [Answers after M6.4](../decisions/answers-after-m6-4.md) and [M7.2](../specs/m7-2-baselines-and-paths-from-git.md).
92. *Closed 2026-12-19:* one folder for all active snippets, and an archive folder with the old ones sorted by `<year>/<name>`. `mig archive` moves the snippets that the baseline records. See [Answers after M6.4](../decisions/answers-after-m6-4.md) and [M7.3](../specs/m7-3-archive.md).
93. *Closed 2026-12-19:* the fingerprint is the digest of the migration script; each script carries it, and it is saved and committed. See [Answers after M6.4](../decisions/answers-after-m6-4.md) and [M7.4](../specs/m7-4-fingerprint-of-the-script.md).
94. *Closed 2026-12-19:* the lists stay as built, from the newest minor release. A project names the lowest version of PostgreSQL that it supports; the lists are static, one per supported version in each release of MIG-Ace; running the proof on a server of that version needs a database outside the process and is listed in [After the prototype](../after-the-prototype.md). See [Answers after M6.4](../decisions/answers-after-m6-4.md).
95. *Closed 2026-12-19:* (a) the quick fix adds `changed: ` and leaves the cursor behind it where the editor can; (b) a released snippet that is gone fails the build of the script: snippets are retired, not deleted; (c) five snippets, agreed. See [Answers after M6.4](../decisions/answers-after-m6-4.md) and [M7.5](../specs/m7-5-corrections.md).
96. *Closed 2026-12-19:* a skipped part is no question of its own. A baseline must be a settled state: `mig baseline --at` and `mig archive` stop when they find signs that it is not, until the author confirms. See [Answers after M6.4](../decisions/answers-after-m6-4.md) and [M7.5](../specs/m7-5-corrections.md).
97. *Closed 2026-12-19:* (a) the line stays where it is built; (b) nothing was ever used on real data, so anything may change, and the format of the script stays 1; (c) the fingerprint is saved in the row of the run; (d) no check of the real schema in a run; later a tool of its own could run MIG-Ace on a client's computer and look at the real database. See [Answers after M6.4](../decisions/answers-after-m6-4.md), [M7.6](../specs/m7-6-fingerprint-in-the-run-and-the-launcher.md) and [After the prototype](../after-the-prototype.md).
98. *Closed 2026-12-19:* (a) no special rule for the checksum of an alias; (b) `mig make` writes the spelling that the project uses most; (c) a baseline always stands at a release; (d) a released snippet is tracked by its name too, and the name stands in the release file; (e) agreed. See [Answers after M6.4](../decisions/answers-after-m6-4.md) and [M7.7](../specs/m7-7-names-in-releases-and-plain-aliases.md).
99. *Closed 2026-12-22:* the Node of the computer by default, a switch that downloads a pinned Node with a checksum, a setting for a mirror, and pnpm as an option, installed with npm when it is missing. See [Answers after M7.5](../decisions/answers-after-m7-5.md) and [M9.3](../specs/m9-3-gradle-plugin.md).
100. *Closed 2026-12-22:* the full version of the phases is part of the prototype, with a new proof: after `start` the schema is compared with `<=`, nothing that an older application needs was removed; after `finish` with `==`, as today. So native DDL is covered without an analysis of statements. See [Answers after M7.5](../decisions/answers-after-m7-5.md) and [Upgrade phases](../architecture/upgrade-phases.md). Questions 102 and 103 are left.
101. *Closed 2026-12-22:* (a) the script writes the state of the last run into the meta table; (b) the metadata file next to the script carries the prefix of the ledger, and the application reads the fingerprint with one `select` that it builds from the schema it was given; (c) the JAR of the runner holds the classes of the check. See [Answers after M7.5](../decisions/answers-after-m7-5.md) and [M9.2](../specs/m9-2-start-check-for-java.md).
102. *Closed 2026-12-22:* no older `schema/` is kept. The proof builds the old state from the baseline and the snippets and checks `<=` after every snippet behind the last release that went out; views and functions by digests in the release file. See [Answers after M7.5](../decisions/answers-after-m7-5.md) and [Upgrade phases](../architecture/upgrade-phases.md). Left open: how a release is marked as deployed, question 107.
103. *Closed 2026-12-22 for the prototype:* a changed trigger is replaced at `start`, the marker `-- @migace phase finish` moves it to `finish`. See [Answers after M7.5](../decisions/answers-after-m7-5.md).
104. *Closed 2026-12-22:* `npm run test:cluster` is an exception to the rule, outside the workflow, on the hardware of a developer. See [Answers after M7.5](../decisions/answers-after-m7-5.md).
105. *Closed 2026-12-22:* the pipeline calls `finish` after the rollout, and the lowest running version is determined from Kubernetes, never from the database; no heartbeat. See [Answers after M7.5](../decisions/answers-after-m7-5.md) and [Upgrade phases](../architecture/upgrade-phases.md).
106. *Closed 2026-12-22:* the word of the operator starts `finish`; in a cluster the runner looks at the pods as a veto, on by default, and a project can switch it off. See [Answers after M7.5](../decisions/answers-after-m7-5.md).
108. *Closed 2026-12-22:* the proof is part of `check`; `jar` alone does not run it. `migMake` in Gradle stays as built, without questions, since the owner raised no objection. See [Answers after M7.5](../decisions/answers-after-m7-5.md).
107. *Closed 2026-12-22:* the HA baseline is a setting that `mig ha-baseline <release>` moves; a warning above a number of releases in its range, default 7. See [Answers after M7.5](../decisions/answers-after-m7-5.md) and [M7.9](../specs/m7-9-proof-of-rolling-upgrades.md).
109. *Closed 2026-12-22:* yes to both. See [Answers after M7.5](../decisions/answers-after-m7-5.md) and the corrections in [M7.9](../specs/m7-9-proof-of-rolling-upgrades.md).
