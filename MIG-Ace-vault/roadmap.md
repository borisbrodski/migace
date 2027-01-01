---
type: roadmap
status: direction
---

# Roadmap

A milestone starts when its spec note exists in `specs/`. Order and content are the working plan, not a commitment. Work that comes after the first release is in [After the prototype](after-the-prototype.md).

| Milestone | Result | Status |
|---|---|---|
| M0 Workspace | Folders, build, the three test stages, CI. No features. | done; Linux, Windows and macOS |
| M1 MigQL parser | MigQL files are parsed and checked, tested with langium-tools. | done |
| M1.1 MigQL follow-up | Windows, checks across a project, `upsert`, syntax decisions. | done; Linux, Windows and macOS |
| M2 Schema model | The model is read from PGlite and compared. Fingerprint. | done |
| M3 PostgreSQL generation | Every construct becomes correct PostgreSQL, proven by PostgreSQL's parser and on a database. | done |
| M3.1 Exact names | A name is exact, with or without quotes. Proven on a bookshop in mixed case. | done |
| M3.2 Actions | `do` runs what was written. Five actions with keys of their own, descriptions for the editor, a YAML schema. | done |
| M4.1 Plan and script | Snippets are compiled to a plan and a script with the ledger. Failures, conditions and checks, on PGlite. | done |
| M4.2 Real PostgreSQL | Temporary servers from binaries. Two runners, killed runs, locks. | done; Linux, Windows and macOS |
| M4.3 Client contract and Java runner | The adapter contract as data. Java library and command line. | done; Linux, Windows and macOS |
| M4.4 Corrections | A run touches its own schema only and leaves its session as it was. Every try is recorded. Limits are parameters. PostgreSQL from official sources. | done; Linux, Windows and macOS |
| M4.5 Former names | A part and a snippet can be renamed. A run stops at a part it cannot place. | done |
| M4.6 Install and replaceable objects | A new database is created by the script. Views, functions, procedures and triggers are replaced after the snippets, only where they changed. Snippets do not use them. | done |
| M4.7 Data parts | `batch` and `expect-rows`. Triggers during a run, after question 67. | done |
| M4.8 Corrections | The findings of the review of 29 November, and the answers of 4 December: no foreign functions in parts, also in native SQL; the part API; `expect-rows` with named bounds; the checks no longer in the checksum. | done |
| M5.1 The `mig` command and the project file | `mig compile` and `mig config`. `migace.yaml`, the settings and their sources. The databases of a command in PGlite, in memory. The first acceptance tests. | done |
| M5.2 Proof loop | `mig test`: baselines, migration, comparison, second run, install on an empty database. The bookshop passes; three broken copies fail. | done |
| M5.3 Test data | The rows of `testdata` and `testdata-before`, generated values, the coverage rule, and `mig baseline` for the first baseline of a project. | done |
| M5.4 LLM rows | `mig baseline` asks a configured LLM for realistic rows. A fake answers in the tests; a real local model is tested by hand. | done |
| M5.5 Corrections | Native parts cannot touch views, functions or triggers; materialized views in the model; the proof names what it does not compare. | done |
| M5.6 Descriptions | A part gets `doc`; the script shows the descriptions of snippets and parts as comments; every construct gets a text for administrators. | done |
| M6.1 `mig make` | Snippets from the comparison: one per table, questions in a terminal, `todo` without one, a check after writing. | done |
| M6.2 LLM names and descriptions | An LLM groups and names the generated snippets and parts and writes their descriptions for administrators; the statements stay the same. | done |
| M6.3 LLM test data | Realistic values for the test data entries of generated snippets; the whole schema with comments as the context of every question to the LLM. | done |
| M6.4 Corrections | The answers to the review of `mig make`: `current_date` in MigQL, test rows that pass a check, rings of foreign keys. | done |
| M6.5 Corrections | The findings of the review of 18 December: lists of built-in functions for PostgreSQL 15 to 18 from the packages of the project, a mutation score for the command package, a fast and a slow stage of tests, deliberate breaks only in a copy. | in progress: the full mutation run is left |
| M7.1 Release files | `mig release` with `--dry-run`, the guard of released snippets as warning and error. | done |
| M7.2 Baselines and paths from git | `mig baseline --at <revision>` moves the baseline; `mig test --path` replays an upgrade path with the snippets as they were. | done |
| M7.3 Archive | `mig archive` moves the snippets that the baseline records into `archive/<year>/`; the script leaves them out. | done |
| M7.4 Fingerprint of the script | The fingerprint is the digest of the migration script, written into the script and the release file. | done |
| M7.5 Corrections | The findings of the review of M6.5 to M7.3 and the answers to questions 94 to 96: a released snippet that is gone, a baseline at a settled state, aliases of functions. | done |
| M7.6 Fingerprint in the run, launcher check | The row of a run saves the fingerprint; a launcher sends the script only when the fingerprints differ. | done |
| M7.7 Names in releases | A released snippet is tracked by its name; plain aliases; a baseline at a release. | done |
| M7.8 Phases in the script | `phase: finish`, `--phase start` and `finish`, the state of the phases in the database, the rules of order. | done |
| M7.9 Proof of rolling upgrades | The HA baseline and `mig ha-baseline`, `ha-relevant` in release files, the two passes with `<=` and `==`, digests of views and functions, the settings for triggers. | done, with the corrections C1 to C3; questions 110 to 115 |
| M7.10 Rolling upgrades in a cluster | The chart, the veto of `finish` from the pods of the cluster, the marks of a pod, OpenShift, `npm run test:cluster`. | done; the tests ran on k3s in Docker; questions 117, 118 and 121 |
| M7.11 Releases keep what they shipped | The release file holds the content of its snippets and the text of its views, functions, procedures and triggers; the proof, the guard and a moved baseline read from it. | done; questions 124 to 126 |
| M7.12 The new version before `finish` | `schema/ <= started` and test rows after `start`; a rename and a drop of a column over the two phases, with a trigger of MIG-Ace and a test for every database. | done; questions 129 to 132 |
| M7.13 Switching rolling upgrades on and off | Tried on three projects, a journal of what went wrong, a manual that is tested. | done; the commands of question 119 wait for the owner |
| M7.14 Ways to run `start` in a cluster | An init container in every pod, `start` by hand with pods that wait, or a Job; a failed `start` leaves the older version able to start. | done; question 118 waits for the owner, who has the report |
| M7.15 Corrections after the review of M7.11 | Functions and procedures that use a changed column, the proof from the newest release, digests for every text of a release file. | done; questions 133 to 136 |
| M7.16 Corrections after the review of M7.12 to M8.2 | A changed view and what is built on it, messages of `finish` and of the start check, a narrower type in the editor. | done |
| M7.17 The chart after the report | Names of releases with the fingerprints, the first install in strict mode, an uninstall that leaves nothing; `mig ha enable`; the rename with indexes built without a lock. | done |
| M7.18 A release with a mistake | The installations that never met the mistake, that were lucky, and that broke; the proof plays the broken one; a set of scenarios on a real server, made to grow. | done |
| M7.19 Waiting for a run | An instance waits for a run of another by the lock of the run; a run with nothing to do marks nothing. | done |
| M7.20 Tests that follow the change | A small set of tests picked by the change before a commit; everything in the workflow after the push; a limit that counts and does not time. | in work: built; the first numbers of the workflow and the note after two weeks are left |
| M7.21 A script that psql runs | The migration script is a file that `psql` runs; a rename says what its new column has; the last indexes that block writes; a database that reads a backslash the old way; a dry run of the script. | done |
| M10.1 Two views of the documentation | The website shows MIG-Ace from the view of the developer and from the view of the host, each in its own words. | the two first pages are written and wait for the review of the owner, question 146 |
| M10.2 The website, rebuilt, with showcases | The website with everything that was built, in a human voice with some humor, real screenshots of four editors, and two showcases: a project from nothing, and an open source project ported to MIG-Ace. | open; after the prototype and the editors, and after the tester's T14 |
| M8.1 The VS Code extension and the schemas in the project | One extension with the language server, the schemas in `.migace/schemas/`, quick fixes, the simple checks for rolling upgrades. | done; questions 8 and 139 to 141 wait for the owner |
| M8.2 Names from the state of a part | Tables and columns completed and checked against the exact state that a part meets. | done; questions 142 to 145 wait for the owner |
| M8.3 IntelliJ IDEA | A plugin that brings the same language server; the way is chosen from a comparison first. | in work: the way is chosen, the LSP API of the platform |
| M8.7 Branches and several projects | The editors when a branch is switched and when several projects are open. | spec written, 31 December |
| M8.4 Eclipse | The language server in Eclipse. | spec written, 31 December; after M8.3 |
| M8.6 Neovim | The language server in Neovim. | spec written, 31 December |
| M8.5 The editor after the answers of 27 December | A `when` in the editor, an older or unrelated snippet without a state, no completion in the settings files. | done |
| M9.1 npm package | `npm install migace` gives the command `mig`. One version for every artifact. | done |
| M9.2 Start check for Java | A small Maven artifact: an application verifies the fingerprint at its start, or migrates first. | done |
| M9.3 Gradle plugin | In Kotlin: `check` runs `mig test`, the JAR carries the script. | done |
| M9.4 Staging and samples | A local staging repository; a Spring Boot sample and a plain Java sample use MIG-Ace by coordinates. | done |
| M9.5 First release | 0.1.0 on npm and Maven Central, by the owner; the documentation checked against the tool; the website loses its banner; a trial in a real project. | |
| M9.6 The runner as a command of a host | Named connections in a file, secrets from a file, a variable, a command or the keyboard, commands for each step, one download. | done |
