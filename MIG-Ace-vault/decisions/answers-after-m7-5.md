---
type: decision
status: decided
date: 2026-12-19
---

# Answers after M7.5: what the prototype still needs

## Context

With the commands of M5 to M7 built, the review listed what is missing before a real project can use MIG-Ace. The project owner chose on 19 December 2026.

## Decisions

| Topic | Decision |
|---|---|
| Getting the tool | An npm package. |
| The build of a Java application | A Gradle plugin, written in Kotlin, published as a Maven artifact. |
| The check at the start of an application | A small Maven artifact in Java. |
| Upgrades without downtime | The phases `start` and `finish` are part of the prototype. |
| Editors | Part of the prototype: first VS Code, then IntelliJ IDEA, then Eclipse. |
| How it is tried | The artifacts are deployed to a local staging repository and tested with simple sample projects, such as a Spring Boot project. |
| Publishing | From a version such as 0.1.0, MIG-Ace is published as npm package and Maven artifacts, and then tried in a real project. |

Generating the DDL from the entity classes stays with the build of the application for now (question 12). Seed and reference data (question 7) are not part of the prototype.

## Names

- The Maven namespace `org.openbrod` belongs to the owner. **[decided]**
- The npm name `migace` is reserved by the owner with the package in `tools/npm-placeholder/`, version 0.0.1, which has no code. The npm scope of the owner is `@openbrod`, created on 19 December 2026; `@migace` was not available. The packages inside the workspace move to that scope. **[decided]**

- **One package on npm.** For 0.1.0 only `migace` is published, with the packages of the workspace bundled inside. The parts are not published, and there is no umbrella package without code. They can be published under `@openbrod` later, when somebody needs a part alone. **[decided]**

## Second round, 22 December 2026

| Topic | Decision |
|---|---|
| 99 Node for the Gradle plugin | As other Gradle plugins do it: the Node of the computer by default, and a switch to download a pinned Node. An option to use pnpm; when it is chosen and pnpm is not there, the plugin installs it with npm. MIG-Ace should be flexible here. |
| 100 The phases | The full version, not a reduced one. |
| A proof with `<=` | The comparison of two schemas, which is `==` today, is extended by `<=`. After `start` the proof verifies with `<=` that nothing important was removed; after `finish` it verifies with `==` that the schema is exactly the one of the create scripts. So native DDL is supported without MIG-Ace having to understand it. |

## Third round, 22 December 2026

| Topic | Decision |
|---|---|
| Checks of statements | The proof with `<=` decides, but the simple checks of statements stay: the language server can evaluate them and warn while the author types. Only the low-hanging fruit, such as a drop, a rename or `not null`; nothing elaborate. |
| 101 The start of a Java application | The application packs the migration script and its metadata file. The runner offers methods such as `migrateIfRequired`, or `migrateStart` and `migrateFinish`, that take a JDBC connection or what gives one, and for PostgreSQL the schema when it is not the default. The method reads the metadata, usually through the class loader, selects the fingerprint of the schema, and decides whether to run the script. |
| 102 What `old` is | In a rolling upgrade, `old` is the last state on which `finish` was called. It is not the baseline, which is a release of years ago. |
| 103 Views and functions | With rolling upgrades, an existing function or view is not changed. A change is always a new function or view, such as `…_v2`, `…_v3`. What to do with triggers is not clear yet. |

| Rolling upgrades in a cluster | `start` and `finish` must be easy to attach to the states of a rollout in Kubernetes. With containers of several versions running, `finish` must be chosen correctly, two migration scripts never run at the same time, and a run does not lock the database for its whole time, only where it must. This is tested on a real cluster. The owner has a k3s cluster that the coder may get access to. |

| Which versions run | The database is not asked which versions of the application run: a container can be killed and leave its record behind. A list of instances with a heartbeat is rejected too: it is not fail-safe, because an application that does not call it lets `finish` go beyond a running version. Kubernetes is asked. Before `finish`, the lowest running version is determined. |
| Lock of a run | The advisory lock of the migration script is fine. |
| 104 Tests with a cluster | `npm run test:cluster` is an exception to the rule that no test needs Docker. It does not run in the workflow on GitHub, it runs on the hardware of a developer. |

| Which pods count | Agreed that missing information stops `finish`. But pods that have nothing to do with the application must not count, and neither must the pods of another application with another setup of MIG-Ace, even when they carry the fingerprint. |
| OpenShift | OpenShift is fully supported, in particular with tightened security. |
| Deployment | MIG-Ace gives clear instructions for the deployment, as an example of a Helm chart or a chart to include, and checks the setup: a missing or wrong part fails with a clear message. The common solutions are looked up first. |
| 103 Triggers | A changed trigger is replaced at `start`; a marker in `schema/` moves it to `finish`. Fine for the prototype; may be looked at again later. |

| A pod without the annotation | The owner asks whether the application can fail when its own pod does not carry the annotation. Yes, see [Upgrade phases](../architecture/upgrade-phases.md). |
| Who says that the old version is gone | The owner's idea: the people who host the application tell it by hand that an older version is decommissioned. |
| 102 The old state without old files | No older `schema/` is needed: the baseline and the snippets give every state. The proof goes from the baseline to the current version, snippet by snippet, and can take a state on the way as the baseline of the `<=` check, then check `<=` after every snippet, or only for the snippets behind the boundary of a release. Maybe releases are marked that really go out; only those need the proof for rolling upgrades. |

| 106 `finish` | Sounds good: the word of the operator starts `finish`, and in a cluster the runner looks at the pods as a veto, on by default. |
| 102 The two passes | The snippets behind the HA baseline run in two passes. First pass, for each snippet: `start`, then compare with `<=`. Then back, second pass, for each snippet: `finish`; then compare with `==`. Views and functions are checked by digests in the release file, as the review proposed. |
| Triggers | Triggers are complicated. MIG-Ace relies on the users to change them in a compatible way, and recommends to have none. Settings: trigger tracking (boolean, default true); a list of allowed triggers; the severity for unknown triggers (default warning). The message explains why triggers can break HA and gives the most important other arguments against triggers and against business logic in the database. |
| 107 No silent default | Nothing is assumed when marks are missing. With HA enabled, a project must name the HA baseline and the status of every release. The status is enforced as true or false in every release file. The key is not `deployed`, which can mean a test environment, but something like `ha-relevant`. |

| 107 The HA baseline | A setting, moved with a command `mig ha-baseline <release>`, like `mig baseline`. It is neither always the last release nor always the oldest. A warning when too many releases are in the range of the HA baseline; the limit is a setting with the default 7. |

| Savepoints | MIG-Ace does not rely on savepoints. |
| 108 The proof in the Gradle build | `mig test` is part of `check`, and that is enough. A `jar` alone does not run the proof. |
| 109 Checksum of Node | Yes to both: a project can pin the checksum of the Node it downloads, and a download of another version from a mirror needs it. |

| 116 Cluster tests | With Docker on the computer of the coder; the coder is informed. |
| 113 A wider type | No risk is taken: `integer` to `bigint` fails the proof, and other databases may not like such a change either. A new column is made in such cases. `varchar(100)` to `varchar(200)` is less critical, but the new column is enforced for now too. The question comes back when all the relevant databases are supported. |
| 114 The new version before `finish` | A rename in the DSL results in several actions when HA is enabled: at `start` the new column is created, the data is copied and a synchronizing trigger is set up; at `finish` it is cleaned up. `<=` proves that the old release still works, `==` after `finish` that the new one works. The owner asks whether `>=` should check the new release before `finish`; the review says yes, see [Upgrade phases](../architecture/upgrade-phases.md). |
| 115a Test data in a walk | The dump of the baseline holds the DDL and the test data of the earlier, retired snippets, or rows made by hand. |

| 111 Status of every release | With HA activated, every release says whether it matters for HA. A release file without the status stops the commands. |
| Switching HA on and off | There must be a clear way to activate HA in an existing project and to deactivate it, and documentation that describes both. |
| Test data, restated | Every snippet adds or fixes test data. After every snippet MIG-Ace makes sure that the minimal rule holds: every mandatory column has at least one row with a value, every column that accepts empty has at least two rows, one empty and one with a value. |

| Activating HA | Not as easy as one command: every release file needs its status. It is tried on a project that exists, what goes wrong is written down, and a manual is made from it. |
| Test data in a walk | Since `start` creates everything new, the test data of the later snippets should be insertable after `start`: a rename has copied the data, and a new column can take values. |
| A rename of a mandatory column | The owner's worry: with `name` and `name_v2` both mandatory, neither version can insert. Either a trigger fills the other column, or the mandatory rule is lifted and a constraint or trigger enforces a value in at least one of the two. What other databases allow matters. |
| 110 | Fine as built: the times of the walks are in the report of the terminal. |
| 6 Native SQL in files | Not needed. Native SQL is an item in the YAML of the snippet. |
| 112 A release is not rebuilt | A release is the tagged state of the project and is never built again. If a database is at a state that the script does not name as compatible, the migration without HA is the answer. |
| Migration without HA | Always possible. An installation outside a cluster migrates from any commit from the baseline on. |
| A database older than the baseline | The message explains the situation and advises: get an older version, upgrade to it, then try the newest again. |

## Fourth round, 23 December 2026

| Topic | Decision |
|---|---|
| 120 A rename of a mandatory column | Fine: both columns stay mandatory and a trigger of MIG-Ace fills the one from the other. There is a separate test for it, made so that it is run again for every database that is added. |
| 119 Activating HA | Tried on an empty project, and on a busy one with retired snippets, active snippets, and releases between the baseline and the HA baseline. |
| 115b Less trust in git | The owner feels that MIG-Ace relies on git too much: a history can be rewritten or squashed. The idea: the release file keeps the whole text of the released snippets. Question 122. |

| 122 The released snippets | They are kept in one file for a release, and no file carries the name of a snippet, so that opening a snippet by name in an editor never opens a released copy. The form: the release file itself is the YAML file, with its keys first and the snippets as the entries of the list `snippets`, each with its whole content. |

| 122 No reading from git | Yes: with the snippets in the release files, the releases are the one source, and the reading of a project at a git revision goes away. |
| 122 Views, functions, triggers of a release | Snippets may use no view, procedure, function, package or trigger, only the small API of MIG-Ace, exactly so that each of these can change later and every snippet stays independent of them. So a walk does not check `<=` for them part by part. It is enough to check, where it can be checked, that the last change of them is compatible, from a saved version or from another way to detect a change. |

| Git, more exactly | Git is not given up all the way. Searching a history for earlier versions of something is too tricky; a tagged commit can be found and read easily. So the releases are the source, and reading a project at a named revision stays possible. This corrects the row "122 No reading from git" above. |
| 123 The objects of a release | (b): the release file keeps the text of the views, functions, procedures and triggers of its `schema/`. A moved baseline and the walks get them from there, which lets MIG-Ace rebuild and test different migrations much more realistically. |

| 121 A prepared statement of an older instance | The guide describes the three cures with their costs and recommends `autosave=conservative` first. The start check does not warn about the settings of the connection in the prototype; the documentation is enough. The page of safe changes carries the condition in its table, next to "add a column". |
| Savepoints, more exactly | MIG-Ace itself uses no savepoints. The application or its driver may use them when they know what they are doing. |

| 117 Who runs `start` in a cluster | An init container in every pod is the first way. The time limit of a rollout is no concern, and that every init container needs the right to change the schema is no problem: the pods are clones. A second way for hosts: no container has that right, and `start` is run by hand at the best point in time, without any time limit. The Job is offered as an option. All ways are supported and documented well. |
| A failed migration with HA | In every way: when the migration script fails in HA mode, it leaves the ledger so that earlier releases within the HA baseline can start again, and it does not disturb the running applications. |
| Two views of the documentation | The documentation shows MIG-Ace from two views: that of the developer and that of the host. Many things are described twice, in other words and with another accent. |

| A failed `finish` | The same as for a failed `start`: it does not disturb the running applications, and they can start again. |
| An empty database | Starting from scratch is supported: the application carries the CREATE scripts that `mig test` uses, and they run when the database is empty (no ledger, no tables). A parameter of the call controls it. |

| 118 The choices of the chart | Not decided from a description. The owner wants to see them in action: the coder tries the scenarios, finds the best way or lays out a broader basis for the decision. |
| Two kinds of operation | In a simple Kubernetes system MIG-Ace takes work from the hosts by automating. In a complicated environment or an application with high stakes, every step is done by hand. Both are documented and supported. |

## Fifth round, 24 December 2026

| Topic | Decision |
|---|---|
| 128 Savepoints inside MIG-Ace | The rule came from applications with Hibernate on Java EE, where savepoints do not work. Inside its own databases MIG-Ace may use them, no problem. The support of other databases later is kept in mind. |
| 127 The install into an empty database | "Keep defaulting to no actions." A run on an empty schema changes nothing and stops unless the caller gives the parameter. The parameter must be there for every way to run: the script, the command line of a runner, and the Java API, at the start of an application or from the command line of an administrative application. |
| 147 How the editor shows full or basic support | The owner asked that an author sees whether a snippet has full support, with the names of tables and columns checked, or basic support, "using for example dynamic syntax highlighting of specific keywords or grey out text, if editor supports it", and that the language server answers the basic requests, syntax errors and the completion of keywords, while the state is built. Chosen from four ways: a checked name of a table or a column gets a colour of its own and an unchecked one stays plain; a part that stays unchecked for a lasting reason is grey; the progress line of the protocol runs during the build. All three are standard parts of the protocol, so every editor shows them. |
| Opening a file costs nothing | "What I don't want is full CPU load on file open. Suppose someone opens 10 or more files looking for some snippet. They should open like a regular file." The names of a file start with its first edit, or after five seconds of looking at it. The protocol has no message for a file that is looked at; the language server takes the file that the editor last asked about. |

| 146 The two first pages of the documentation | Agreed on all three: the tone and the depth of the host's first page are right for the pages that follow; the developer's path starts with a new page that lays out the path, with "Getting started" as the first step behind it; the pages of the host are one folder, `/docs/host/…`, with the pages for Kubernetes and OpenShift moved into it and written again in the words of a host. |

| 118 The choices of the chart | After the report with real output of the cluster, agreed: a refused `finish` names the release with the fingerprint, never the name alone; the strict check of the setup is left out on a first install in the way `job`; the rights are ordinary objects of the chart in the ways `init-container` and `manual`, so that an uninstall removes them, and stay hooks with the Job, where the page keeps the command. |

| 119 Switching rolling upgrades on and off | After the trial on three projects: `mig ha enable` is built. It shows what it is about to write and asks before it changes a file. `mig ha disable` is not built; the manual is enough, and the script itself stops on a database that is started and not finished. |

| 129 The limits of the rename in two phases | (a), (b), (c) and (e) are accepted as built: the columns it refuses, the default that moves at `finish`, the new column that wins, the triggers that fire for the copy. (d) becomes stricter: a check constraint or an index on an expression is not copied by replacing the name in its text; the rename refuses such a column and says that the author writes those parts by hand. A plain `unique` in place of a unique constraint with an option stays, with a warning that names the option that is lost. |

| 130 The order of a rename | The owner's order: add the column, create the indexes and the unique constraints, then copy the data in portions. The indexes are built on the column while it is still empty. |

| 130 Indexes without a lock | The owner does not want the author to write parts for it: building an index without blocking writes belongs into the rename of MigQL itself, as other tools for upgrades without downtime do it. |

| 130 What the author is told | In HA mode the language server warns where the result differs from what the author specified, such as an index that is built with `concurrently`: it explains the situation and refers to the documentation. |

| 133 What else uses a column | As built: a rule, a policy, a trigger with a condition and a generated column are left to PostgreSQL, which refuses the part and names the object. The guide lists the four. |
| 135 A view that goes for a time | As built: with rolling upgrades it is an error for a snippet that the HA baseline does not have, and a warning for an older one. |

| 150 A snippet that is merged late | No warning. It is an absolutely common situation. A warning is right only where the outcome would be unexpected for some reason. |
| 137 A release with a mistake | An important case, to be tested thoroughly. A snippet or part that breaks in production on some data or configuration must not break rolling upgrades for all installations. The installation where it broke stays on the lower version and runs. The team repairs: it disables the broken snippet or part and adds a correct one, with an optional recovery under a `when` condition; or it edits the broken snippet. An installation that never upgraded to the broken version gets its rolling upgrade smoothly. So does one that upgraded and was lucky, because no error occurred. For the broken installations the rolling upgrade may be refused: downtime and a full run of the migration script, to avoid complex situations. A set of tests goes through (almost) all scenarios of this kind, with different kinds of errors, and is built so that scenarios that come up later are added easily. |

| 138 (a) A pod that a host started | Left to the page: who does every step by hand also removes the pod by hand. |
| By hand, without Kubernetes | Doing it by hand can be just a command on a command line, with no Kubernetes involved. The documentation says so. The command gets a nice, modern way to be configured: the address of the database, the user, tokens and the like. |

| 140 The start of the extension | (b) for now: the language server starts with the first snippet, and the time that was measured is acceptable. The test keeps its limit on Linux and Windows and a higher one on the macOS computers of the workflow. |

## Sixth round, 27 December 2026

| Topic | Decision |
|---|---|
| 141 The settings files in the editor | The language server of MIG-Ace is for `*.migql.yaml`. It is good that it is not active on a plain `.yaml` file. So no completion and no hover for `migace.yaml` are built into it. A file ending of its own for settings, such as `.migcfg.yaml`, could come after the prototype. |
| 142 A `when` in the editor | The editor cannot cover every case exactly without playing a scenario. The default: inside the snippet that is edited every `when` counts as true, for completion and everything else the editor does there; behind that snippet it counts as false. Such conditional snippets are mostly repairs, which can be left out on the long way from the baseline to the newest state. After the prototype: a scenario that rebuilds an upgrade path which led to a problem, so that a snippet or part is checked against the situation it is written for. |
| 144 An older or unrelated snippet in the editor | A snippet that is older, or that is not in the folder where snippets are expected, is edited without a state of the database: no suggestions, warnings, hovers or quick fixes that need the names of tables and columns. Everything else that helps with editing stays. |

| 142 A `when` in the editor, more exactly | The smart way: a conditional part can be edited well, with everything the editor offers, and it is ignored for the parts and snippets behind it. What a conditional part changes does not get into the later state of the database. |
| 145 Completion | Native SQL gets no support for now beyond basic syntax highlighting. The names of constraints and indexes, of sequences, and the columns of the rows of test data should be completed. |
| 148 Waiting for a run | The owner asks whether an instance cannot simply wait for a lock, such as one on a main table of the ledger, and not ask again and again. |

| Native SQL and tree-sitter | The idea of the owner: tree-sitter is used inside the language server of MIG-Ace, to give native SQL syntax highlighting, validation and simple completion for several databases (PostgreSQL, MySQL, Oracle and more), the same in every editor. |
| 148 Waiting for a run, decided | An instance waits by a lock, and by default without a limit: a default of one minute is bad. The lock must go when the connection that holds it is closed. MIG-Ace does not set a mark and wait for the mark to be taken back, which never happens when the other process is killed. |

| Native code in the editor, more exactly | Not SQL alone: also PL/pgSQL, PL/SQL and the like, everything that one can execute. A permissive grammar is fine. Every error of such a reading becomes a warning, and a special comment switches a specific finding off, because a newer syntax may be in use. |
| 149, 157 Tests before a commit | (c): the limit counts something that does not depend on the computer. And the workflow on GitHub is used more: commit and push, go on developing, and look at the result of the workflow later. Before a commit only a very small set of tests runs, chosen by the change and not always the same. The project may need more modules or libraries, so that a change touches one or two and the tests are those of that part; the same can be had without splitting, by a better structure of code and tests. Maybe a tool exists that works out which tests cover the changed code. |

| The tool the owner meant | Blood, the new programming language of the makers of OpenCode. The review looked at what it promises for testing again after a change; the principle is in [M7.20](../specs/m7-20-tests-that-follow-the-change.md). |
| Tests after a change: no project of its own | The idea is used, and maybe a framework is found that has something similar. No new project is started out of it. |

| 154 Waiting is not a broken state | When something else holds what a run needs, the run waits or fails, and that is no broken state. The default: it waits as long as it takes. Optionally it fails, with the message that it is to be started again when the other has finished. This holds for another instance that upgrades the database, and the review reads it for a lock on a table too. |

| 153 The proof of a broken installation | The three more kinds of part stay. |
| A tester | More testing on real scenarios is needed. A new collection of specs, test specs, which the coder ignores. A second agent, with a cheaper model, its own hardware and a lot of time, plays all kinds of scenarios and looks for every weird, unexpected situation. The scenarios include rolling upgrades in Kubernetes, with load, so that real problems of responsiveness show. No large amounts of data for now: up to a million rows in some tables are enough to keep a database busy. |

| One file that an administrator runs | Decided on 28 December: the migration script is a single file that a database administrator can run on their own, with `psql` and without a tool of MIG-Ace. Measured the same night: the script of today does not run in `psql` (its statements have no end mark, and its guards are comments). The control lines of the script become those of `psql` (`\\if`, `\\gset`), and the runners read that small part. Other databases may not need it. Ruled out: `dblink` (needs the password or a superuser), `pg_cron` (an extension), and a procedure that builds the index (PostgreSQL refuses `create index concurrently` in every function and block, measured on PostgreSQL 16). |
| 151 (c), (e) The rename says what the new column has | A procedure that looks at the old column at run time was the owner's first thought; it cannot build an index without blocking writes. Decided instead: `mig make` reads the column from the model and writes into `column-rename` everything the new column needs, like an `add column`: type, mandatory rule, default, check constraints, indexes, unique constraints. The script takes it from the part and no longer from `schema/`. A rename may then also change something on the way. |

| Changes of an administrator | An administrator of a database should not change the schema in a way that means something, such as an index of their own. Who does takes it away before a migration and adds it again after it. MIG-Ace does not carry such a change through an upgrade. |
| 151 (f) Indexes that still block writes | In a `start` part of a project with `ha.enabled`, the index of a primary key that a part adds and `unique` in `add column` are built without blocking writes, like the indexes of a rename. An index in native SQL is left as the author wrote it, with a warning of the editor. |

| 152 `standard_conforming_strings` | The script switches the setting on for its own session and gives it back at its end. That is one session; the application's sessions are not touched, so a rolling upgrade is not disturbed and `start` checks nothing. For native SQL the value comes from the project: a setting in the part of `migace.yaml` for PostgreSQL, standard by default, and the proof of `mig test` and a run on a server both read native parts with it, so what is proven is what runs. Wrong usage is found and warned about, with a reference to the documentation. The page for hosts describes it. |

| 156 The status of a database | Changed twice on 28 December, this is what stands. The fingerprint file stays tiny: a start check needs one fingerprint and no list of parts. The migration script itself gets a dry run, a parameter with which its conditions say what would run and nothing is changed; it takes the place of the status query, and the third file goes. The owner asked to check it and to keep the separate file if it does not work. Tried on PostgreSQL 16: it works, and the database itself can hold the session read-only once the functions of the script exist. For Oracle, SQL Server and MySQL a parameter that the procedures of a script read is possible as far as the review knows; none was tried. |

| 155 Temporary folders of the tests | Yes to both: one helper in `tools/testing/` makes a temporary folder and removes it with its test file, and a test of the tools fails for a test that makes one another way; and the coder may remove the folders `migace-*` in the temporary folder of its computer that are older than a day. |

| 165 The grammar for the colours of native SQL | Answered by the owner on 28 December, after two questions: how large the grammar of PL/pgSQL would be (135 KB, built on 27 December), and whether the computer of a user needs a compiler (no: both grammars are WebAssembly, which Node runs as it is). **[decided]** Both are added. MIG-Ace brings the prebuilt file of the SQL grammar of `gmr/tree-sitter-postgres` compressed, and the grammar of PL/pgSQL of the same repository built once on a developer's computer and committed. No dependency on the package of the grammar, no script at install, the same in every editor. The page of the editor shows a picture of a native part with SQL and PL/pgSQL in colours. |

| 164 `drop constraint` in MigQL | Answered by the owner on 28 December: "Sure, add drop constraint." **[decided]** MigQL has the statement `alter table <table> drop constraint <name>`, for a check, a unique constraint, a foreign key and the primary key. Completion offers the constraints of the table, and `mig make` writes the statement where it wrote native SQL. |

| Errors of PostgreSQL in the editor | Said by the owner on 29 December: "Lets show these errors (as actual errors, no downgrading to warning). This will only work for active real snippets, not some old backup snippet from other folder, but that is 100% ok." **[decided]** What PostgreSQL says about a part in the database of the editor is an error, at the place that PostgreSQL names. A snippet without a state (archived, outside the folder, run by the baseline) has no such errors. Built the same day; see the [journal](../journal/2026-12-29-errors-of-postgresql-at-their-place.md). A failure that only the transaction of the editor causes stays a note: that is the coder's reading, because a run of the script does not fail there. |

| 163 Poolers and replicas | Decided on 28 December. A migration needs one real session on the primary server. The script makes sure first that it is on the primary, then that its session does not hold the lock of a run already, and only then takes the lock. A migration at the start of an application is refused when a pooler in transaction mode is found; the init container and the runner of a host get a direct connection of their own. Whether a pooler can be found with certainty is not known: the coder tries a test with two connections. A test spec lets the tester play poolers and proxies of every kind, to find out how this holds; what is built further follows from its findings. |
| A push of the vault alone | Runs a reduced workflow, so that the many small pushes of a review do not queue before the pushes of the coder. |

| 167 The names of a renamed column's indexes and constraints | Decided on 29 December. Most often the name of an index stays when a column of an entity gets another name. So the description of a rename has the names that are wanted at the end, and they may be the names that the old column's indexes and constraints have. In a rolling upgrade, where both exist for a time, the new one is built at `start` under a temporary name, made of the name and a digest and shortened to the limit of the database, and gets the wanted name at `finish`, when the old one is gone. |

| 159 What a database says about its state | (b), and more: the database records the release or the git commit of the script that migrated it, and the time, so that an administrator can read the state of the schema easily and MIG-Ace can give detailed messages, such as the one of an older build that meets a newer database. |
| 167, other databases | The owner asked whether indexes and other objects can be renamed in the databases that come later. Looked up on 29 December: an index can be renamed without building it again in Oracle, SQL Server, MySQL and MariaDB. A check constraint can be renamed in Oracle and SQL Server; the `ALTER TABLE` of MySQL and of MariaDB has no rename for it, so there it is added under the wanted name and the temporary one dropped. The limits of a name differ: 63 bytes in PostgreSQL, 64 characters in MySQL, 128 in SQL Server, 128 bytes in Oracle from 12.2 and 30 before. None of this was tried on a server. To investigate after the prototype; where the support of MySQL is switched on in a project, a rename can be required to give new names. |

| 166 What psql prints | (b): the script keeps the answers of its statements from the screen itself, so that the plain command is readable. MIG-Ace itself never runs `psql` and works on a machine without it; `psql` is the way of an administrator by hand. Beside it: a run script for Linux and one for Windows that start the migration with `psql` so that the output looks good, and the instructions for hosts and database administrators on migrating with `psql` are brought up to date. |

| 158 Messages on the pages of the host | (a), as built: a test holds a page against a real run or against the texts of the code, and the build of the website inserts nothing. The spec had asked for the weaker thing. |

| 160, 162 Limits of time in the workflow | A test of the workflow does not hold a real limit of time: the computers there are shared and uneven. It holds a loose ceiling, about three times the limit, and prints what it measured. The real limits (the start of the extension in two seconds, an edit on 200 tables in one) are checked on real hardware, by the tester. |

| 168 What else the editor takes from the grammars | (a) No warnings from the grammar for PostgreSQL. (b) Completion of keywords, only where it is useful; a long list of keywords is fine and may help. Names of objects too if that is quick to build; dropped if it is complicated or unreliable. (c) No formatting for now. |

| 170 A part that its condition left out | (b), decided on 30 December: a script decides a condition once for a database. A part that was left out stays left out for every run of that script; a newer script decides again. What a start of an application does to a database follows from the release, not from the moment of the restart. Who wants the part to run now says so with an option. This changes M4.1-AC-30, which said "decided again on the next run". |

| 171 The schema a database should have | Decided on 30 and 31 December, the design is the owner's. Every migration script comes with a description of the schema that a database of its release has, as JSON: every object that matters with its properties that matter, in a structure, the same for every version of PostgreSQL and in a form that every database can have; no digests. A native procedure of each database takes the JSON, compares the schema with it and says each difference in words. **After** a migration the schema is verified against the JSON of the script, and the JSON is saved in the ledger as the active one. **Before** a migration the schema is verified against the active JSON of the ledger, so that a change made in the meantime is found. When the check before has passed, the old JSON is marked as historical and the schema is in the state `migrating`; a script that is started again skips the check before. With rolling upgrades the check after is made after `finish`. A difference after a migration is for the team of the developers or for the administrators of the database; a run of the same or of a patched script makes the check again, and when it passes the schema is healthy and the new JSON is active. Two options, at the command and in the Java API, ignore the checks in an emergency; a run with them writes no new active JSON. An object that an administrator manages is put on an ignore list, a table of the ledger with the kind of the object, its name and perhaps a property; what nobody cares about, such as tablespaces, is ignored by itself. The messages say how to ignore a check and how to put an object on the list, and that neither is recommended and can lead to errors later, such as a clash of names. The command is `migace-runner verify`. `mig test` runs the same check in its proofs. |

| 169 A statement that reaches another session | (a) and (b) accepted: such a run stays `running` until its session ends and is then `interrupted`, and the page shows the raw message of PostgreSQL for the gap. But the case should not happen at all: with a real connection a run never reaches another session. The documentation says that where PgBouncer is used, the migration runs in an init container with a direct connection to PostgreSQL. Where MIG-Ace can check that, it enforces it. |
| 173 Pgpool-II and the refusal of a pooler | (a), on 31 December: the runner and the library refuse a connection through a pooler by the sign of the trial, the process number that the driver was told against the one that the server names. PgBouncer, PgCat and Odyssey are found every time. Pgpool-II is not found, because it passes the number of the server on; it keeps a client in one session, so it counts as direct, and its load balancing is a matter of the guards of M7.22. The pages say this shortcoming. To find Pgpool-II too is on the list for after the prototype. With the tester's numbers the refusal holds for `status`, `verify` and a dry run as for a run ([M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md)-AC-15). |
| 177 A changed type and a moved column in a rolling upgrade | (b), on 31 December: the rename in two phases learns another type; the author gives the conversion in both directions, and the copy and the trigger use it ([M7.36](../specs/m7-36-a-rename-that-changes-the-type.md)), after the corrections of the test rounds and before the plugins. A construct that moves columns to another table with a trigger of MIG-Ace, (c), is for after the prototype. The proof finds a copy that loses what the older version writes between the phases, whatever the way ([M7.35](../specs/m7-35-two-versions-of-a-hibernate-application.md)-AC-01). A type that changes under the same name is question 176. |
| 176 A longer `varchar` in a rolling upgrade, and every change that lets a database hold more | On 31 December, in four steps of the owner. (1) A second column is no way: it would have to cut the longer text, "we cannot just truncate random strings"; so the answer to 113 no longer holds for a widening that PostgreSQL makes in place. (2) Two strategies: a weak one, nothing but a warning that names the strong one and how to silence it; and a strong one, a check constraint of MIG-Ace that keeps the old limit. (3) The constraint can go at `finish`, but an application can use the wider rule consistently only after the HA baseline has passed the change, or dynamically, with a signal from the ledger. So each such change of MigQL says which: `at-once`, `after-finish` (dynamic: the application asks), `after-ha-baseline` (static: the script lifts the guard itself when its HA baseline has passed). Functions give the state in Java and in the database, and take the name of the change. (4) Agreed with the review's additions: it is a family (longer and wider types, a column that becomes optional, a new value of an enum or of a check list; a constraint that goes gets the warning only); a default of the project in `migace.yaml`; `mig ha-baseline` says which changes are free; the proof plays the refusal; the guard is added without a look at the rows. A `notify` of the database is left out, because it does not come through a pooler. [M7.37](../specs/m7-37-a-change-that-lets-a-database-hold-more.md). |
| 175 The length of one wait for a table, and of the pause after it | (a), on 31 December: one try lasts half a second and the pause five seconds, by default. "Important to not timeout. We need to keep trying (configurable, default: inf)": the number of tries has no limit by default, as since M7.19, and a host can set all three. The tester's measurement stands behind it: with five and five the whole application stood still for five seconds of every ten behind a report. Half a second is below the second after which PostgreSQL looks for a deadlock, so a migration gives way first. [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md)-AC-25. |
| 178 A part that cannot be placed | Neither of the two ways of the question, on 31 December: "We should try matching former-name(s), then treat it as a new part. Not errors or questions." A part of the script that the ledger does not know under its name or one of its `former-names` is a new part and runs; a part of the ledger that the script does not know is named in one line and nothing more. The stop is taken out. The question whether a part was renamed is asked where the author sits: the guard of released snippets reports a part that is missing and a part that was added, with the hint to `former-names`, as an error of `mig test` and `mig release`, and an author who answers with `changed:` has said that it is a new part. [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md)-AC-26. |
| 179 `mig compile` at a release whose fingerprint is another one | (a), on 1 January 2027, "but only if the git status is clean": a warning, not an error, that names both fingerprints and the two causes that the command cannot tell apart, a table of `schema/` or another version of MIG-Ace than the one that wrote the release. It is given only where the project folder has nothing uncommitted: a developer at work expects another fingerprint. The release file does not get the version of MIG-Ace and a digest of the tables for this. [M7.32](../specs/m7-32-the-third-test-round-what-breaks-and-what-disturbs.md)-AC-04. |
| 180 A column that is filled from another in one release, and whose source goes in a later one | (c), on 1 January 2027: "Let's just do nothing. Let's get back to that question after prototype." The proof stays as M7.35-AC-01 built it: values of its own in the columns that an upgrade drops, in the database of the proof. Nothing is added for a column that is filled and stays; the finding comes with the drop, and the page says that a copy in two releases loses the same rows. The review had proposed to play every walk twice, once with the rows of the older version written before the phase `start` and once with some written between the phases, and to compare the two databases; that idea is on the list for after the prototype, not tried. |
| 172 Two builds that no release has | A fourth way, from the owner, on 1 January 2027: a release and a regular commit are told apart, and commits are compared by the history of git. A database that a build migrated which is no release is taken only by a build whose history has that commit; two branches are not related until one is merged into the other, and until then the run is refused. Agreed with the review's additions: the rule reaches only databases that a non-release build migrated last, so no installation that only takes releases; a run parameter accepts an unrelated build, for a squash merge, a rebase and a developer who goes back; a build of a working tree with uncommitted changes, and one whose history git does not have, are not compared. [M7.38](../specs/m7-38-the-history-of-a-build.md). |
| 190 Where `mig compile` gets the description of the schema from | Way (a) with a cache, on 1 January 2027. The owner against a committed file, way (d): "this would be a constant source of unneeded merge conflicts", and "Wouldn't it be an additional source of errors? We need to detect, when to rebuild it". So: every command that writes a script builds `schema/` in the database in memory and puts the description into the script, one file. The description of a state of `schema/` is kept in `.migace/state/`, the folder of the project that keeps itself out of git, under a key from everything that decides it: the texts of the schema files, the settings that the reading depends on, and the version of the database in memory. A command that finds it there starts no database and loads no engine. No file of the description is committed, and nothing else says when to build again than the key. The description is left out of the fingerprint, as the lines that say what a script is are: the script carries every statement of `schema/` for an install, so the fingerprint covers what the description follows from. | [M7.29](../specs/m7-29-the-schema-a-database-should-have.md)-AC-04, AC-25 |
| 174 The corrected trigger function of the bookshop | (a), on 1 January 2027: it stays as built. `refresh_order_total()` is left unchanged and unused, `sum_order_total()` stands beside it, and the trigger runs the new one. The baseline of the bookshop does not move, and no rule lets a function change in place. A comment in the schema file of the bookshop says why the unused function is still there ([M7.33](../specs/m7-33-what-a-run-says.md)-AC-18). |

The review adds, as **[direction]**: rolling upgrades are a choice of the project, provisionally the project setting `ha.enabled`. The rules for views, functions, triggers and the `<=` proof hold when it is on. A project that upgrades with the application stopped changes its views and functions as before.

## What follows

The specs [M9.1](../specs/m9-1-npm-package.md) to [M9.4](../specs/m9-4-staging-and-sample-projects.md) cover the package, the start check, the Gradle plugin and the samples. The phases and the editors get specs of their own, after the questions they raise are answered: 17 and 100 for the phases.
