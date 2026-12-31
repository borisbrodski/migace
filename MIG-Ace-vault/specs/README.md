---
type: guide
---

# Specs

One note per milestone or feature, written before the work starts. Use the template in `templates/spec.md`.

A spec contains: goal, non-goals, the notes it builds on, numbered acceptance criteria (`M1-AC-01`), and open points. Every acceptance criterion gets at least one test that names it.


## The order for the next session

**The order from 31 December, for a long session while the tester works beside you on another computer.** The review is not there in between, so nothing here waits for an answer but the one point that says so.

1. [M7.31](m7-31-an-older-script-and-a-newer-database.md): an older script takes a newer database back. Small, and it damages a database without a word.
2. [M7.28](m7-28-the-second-test-round.md), part one: AC-01 to AC-03.
3. [M7.30](m7-30-a-migration-does-not-go-through-a-pooler.md): its trial (AC-02) decides by its own numbers whether AC-03 is built; do not wait for the review.
4. M7.28, parts two to four: AC-04 to AC-10.
5. [M7.29](m7-29-the-schema-a-database-should-have.md), AC-01 and AC-02 only: the measurement and the proposal of the format, in the journal. **Then stop with M7.29** and go on below; the rest is built when the review has read the proposal.
6. [M8.7](m8-7-branches-and-several-projects.md): branches and several projects in an editor. First its plays (AC-01), then the language server, then VS Code.
7. [M8.3](m8-3-intellij-idea.md), IntelliJ IDEA, which is in work; then [M8.4](m8-4-eclipse.md), Eclipse; then [M8.6](m8-6-neovim.md), Neovim. Each with M8.7 from the start.
8. What is open of before: [M7.24](m7-24-answers-to-the-questions-158-to-167.md) AC-13 and part three, [M7.25](m7-25-the-first-test-round-and-keywords.md) AC-02 to AC-04, [M7.26](m7-26-corrections-of-the-review-of-29-december.md)-AC-03, [M10.1](m10-1-two-views-of-the-documentation.md).

A new question goes to `questions/open-questions.md` with your recommendation; then go on with the next point of the list, not with a guess.

**The order of before, set by the review on the evening of 30 December after the [second test round](../journal/2026-12-30-the-second-test-round.md):**

1. [M7.28](m7-28-the-second-test-round.md), part one: AC-01 (a repaired part of several steps), AC-02 (an index build that gives up at a lock), AC-03 (`status` on a database that is not finished). These break an upgrade or mislead a host in the middle of one.
2. M7.28, parts two and three: AC-04 to AC-07.
3. [M7.29](m7-29-the-schema-a-database-should-have.md): the schema a database should have, the owner's design of 31 December. Its AC-01 and AC-02, the measurement and the proposal of the format, come first and go to the review before the rest is built.
4. What is open of before: [M7.24](m7-24-answers-to-the-questions-158-to-167.md) AC-13 and part three (a run with `psql` that reads well), [M7.25](m7-25-the-first-test-round-and-keywords.md) AC-02 to AC-04, [M7.26](m7-26-corrections-of-the-review-of-29-december.md)-AC-03.
5. On with [M10.1](m10-1-two-views-of-the-documentation.md) and [M8.3](m8-3-intellij-idea.md).

No question waits for the owner. [M7.30](m7-30-a-migration-does-not-go-through-a-pooler.md), a migration does not go through a pooler (the answer to question 169), is small and comes behind part one of M7.28; its AC-02, a trial, goes to the review before AC-03 is built. M7.28 has a part four since the answer to question 170. The order of before: set by the review on 30 December after its [review](../journal/2026-12-30-review-of-the-coder-and-the-tester.md):**

1. [M7.25](m7-25-the-first-test-round-and-keywords.md)-AC-07: the sample grows to the bookshop. The tester waits for it with the load and the cluster.
2. [M7.27](m7-27-corrections-of-the-review-of-30-december.md): four small corrections; AC-02 first, because every push of the tester costs a whole build.
3. [M7.22](m7-22-one-session-on-the-primary.md): one session on the primary. The tester waits for it with T6; say in the journal when the guards of the script are built.
4. [M7.24](m7-24-answers-to-the-questions-158-to-167.md), parts one to three.
5. [M7.25](m7-25-the-first-test-round-and-keywords.md)-AC-02 to AC-04: partitioned tables, the rows of a failed check, "Getting started".
6. On with [M10.1](m10-1-two-views-of-the-documentation.md) and [M8.3](m8-3-intellij-idea.md).

Done since the order of 29 December: M7.26, M7.23, M7.24 part four, M7.25-AC-01, AC-05, AC-06, AC-08, AC-09. The order of before: set by the review on 29 December after its [review](../journal/2026-12-29-review-of-m7-19-to-m8-5.md):**

1. [M7.26](m7-26-corrections-of-the-review-of-29-december.md)-AC-01: the workflow is red since `93f1c80`. Repair it before anything else; then the rest of M7.26.
2. [M7.25](m7-25-the-first-test-round-and-keywords.md)-AC-05: the manual teaches `npx mig`, which can run a stranger's package.
3. [M7.23](m7-23-a-push-of-the-vault-alone.md): a push of the vault alone runs a reduced workflow.
4. [M7.25](m7-25-the-first-test-round-and-keywords.md)-AC-07 and AC-01: the sample grows to the bookshop, which the tester waits for, and a baseline of a large schema.
5. [M7.22](m7-22-one-session-on-the-primary.md): one session on the primary. The tester waits for it with T6; say in the journal when the guards of the script are built.
6. [M7.24](m7-24-answers-to-the-questions-158-to-167.md), in four parts, and the rest of M7.25.
7. On with [M10.1](m10-1-two-views-of-the-documentation.md) and [M8.3](m8-3-intellij-idea.md).

No question waits for the owner. What was written here before: added at noon on 28 December, after M7.21 was done: [M7.23](m7-23-a-push-of-the-vault-alone.md), a small task, first; then [M7.22](m7-22-one-session-on-the-primary.md), one session on the primary (question 163). Then [M7.24](m7-24-answers-to-the-questions-158-to-167.md), the answers to the questions 158 to 167, in four parts: the names in a rename, what a database says about its state, a run with `psql` that reads well, and limits of time in the workflow. Of the questions up to 167 none waits for the owner on 29 December. Then [M7.25](m7-25-the-first-test-round-and-keywords.md), the findings of the first test round and keywords in native SQL; its AC-05, the command `npx mig`, is small and comes first of all. Before: the order on 28 December, by the owner's word that the coder goes on with the new specs:** the step of [M8.5](m8-5-the-editor-after-the-answers.md) that is in hand is brought to a commit (M8.5-AC-05 is corrected, question 164; the colours of AC-07 wait for question 165); then the task of question 155; then [M7.21](m7-21-a-script-that-psql-runs.md), part by part, each part a state that the workflow passes; then the rest of M8.5, M10.1 and M8.3. Before: set by the review on 27 December: [M7.20](m7-20-tests-that-follow-the-change.md) first, because it changes how the others are worked; then [M7.19](m7-19-waiting-for-a-run.md), [M8.5](m8-5-the-editor-after-the-answers.md), and on with [M10.1](m10-1-two-views-of-the-documentation.md) and [M8.3](m8-3-intellij-idea.md). Added on 28 December: [M7.21](m7-21-a-script-that-psql-runs.md), a script that `psql` runs and a rename that says what it builds; it changes the script format, so it comes before new work on the runners. The questions 151 to 156 are answered (28 December). Question 155 is a task between two milestones: the helper for temporary folders with its check, and the removal of the old folders `migace-*`. The small corrections of question 161 go with M7.19.

| Spec | Status |
|---|---|
| [M0 Workspace](m0-workspace.md) | done; Windows (M0-AC-04, M0-AC-06) was shown with M1.1 |
| [M1 MigQL parser and checks](m1-migql-parser.md) | done except `upsert` (M1-AC-08), which moves to M1.1 |
| [M1.1 MigQL follow-up](m1-1-migql-follow-up.md) | done; the Windows job is green since 2026-11-22 |
| [M2 Schema model, comparison and fingerprint](m2-schema-model.md) | done |
| [M3 PostgreSQL generation of statements](m3-postgresql-generation.md) | done |
| [M3.1 Exact names](m3-1-exact-names.md) | done |
| [M3.2 Actions](m3-2-actions.md) | done |
| [M4.1 Plan and script](m4-1-plan-and-script.md) | done; see questions 46 to 49 |
| [M4.2 Real PostgreSQL](m4-2-real-postgresql.md) | done; green on Linux, Windows and macOS |
| [M4.3 Client contract and Java runner](m4-3-client-contract-and-java-runner.md) | done; green on Linux, Windows and macOS |
| [M4.4 Corrections](m4-4-corrections.md) | done; see the [journal](../journal/2026-11-28-m4-4-corrections.md) |
| [M4.5 Former names](m4-5-former-names.md) | done; see the [journal](../journal/2026-11-28-m4-5-former-names.md) |
| [M4.6 Install and replaceable objects](m4-6-install-and-replaceable-objects.md) | done; see the [journal](../journal/2026-11-29-m4-6-install-and-replaceable-objects.md) |
| [M4.7 Data parts](m4-7-data-parts.md) | done; the owner answered questions 72 to 74 on 4 December, and M4.8 built the answers; see the [journal](../journal/2026-11-29-m4-7-data-parts.md) |
| [M4.8 Corrections after the review of M4.4 to M4.7](m4-8-corrections.md) | done; see the [journal](../journal/2026-12-04-m4-8-corrections.md) |
| [M5.1 The `mig` command and the project file](m5-1-mig-command-and-project-file.md) | done; see the [journal](../journal/2026-12-04-m5-1-mig-command.md) |
| [M5.2 The proof loop](m5-2-proof-loop.md) | done; see the [journal](../journal/2026-12-05-m5-2-proof-loop.md) |
| [M5.3 Test data](m5-3-test-data.md) | done; see the [journal](../journal/2026-12-05-m5-3-test-data.md) |
| [M5.4 An LLM for the rows of a baseline](m5-4-llm-rows.md) | done; see the [journal](../journal/2026-12-05-m5-4-llm-rows.md) |
| [M5.5 Corrections after the review of M4.8 to M5.4](m5-5-corrections.md) | done; see the [journal](../journal/2026-12-06-m5-5-corrections.md) |
| [M5.6 Descriptions of snippets and parts in the script](m5-6-descriptions-in-the-script.md) | done; see the [journal](../journal/2026-12-06-m5-6-descriptions-in-the-script.md) |
| [M6.1 `mig make`: snippets from the comparison](m6-1-mig-make.md) | done; see the [journal](../journal/2026-12-06-m6-1-mig-make.md) and the [review](../journal/2026-12-17-review-of-mig-make.md) |
| [M6.2 `mig make` with an LLM: names, grouping and descriptions](m6-2-llm-names.md) | done; see the [journal](../journal/2026-12-06-m6-2-llm-names.md) |
| [M6.3 Realistic test data in generated snippets, and the context of the LLM](m6-3-llm-test-data.md) | done; see the [journal](../journal/2026-12-17-m6-3-llm-test-data.md) |
| [M6.4 Corrections after the review of M6.1 to M6.3](m6-4-corrections.md) | done; see the [journal](../journal/2026-12-17-m6-4-corrections.md) |
| [M6.5 Corrections after the review of M5.5 to M6.4](m6-5-corrections.md) | in progress: built, except the full mutation run with the command package (AC-08 to AC-11); see the [journal](../journal/2026-12-18-m6-5-corrections.md) |
| [M7.1 Release files and the guard of released snippets](m7-1-release-files.md) | done; see the [journal](../journal/2026-12-19-m7-1-release-files.md) |
| [M7.2 Baselines and upgrade paths from the git history](m7-2-baselines-and-paths-from-git.md) | done; see the [journal](../journal/2026-12-19-m7-2-baselines-and-paths-from-git.md) |
| [M7.3 `mig archive`: old snippets leave the active folder](m7-3-archive.md) | done; see the [journal](../journal/2026-12-19-m7-3-archive.md) |
| [M7.4 The fingerprint is the digest of the migration script](m7-4-fingerprint-of-the-script.md) | done; see the [journal](../journal/2026-12-19-m7-4-fingerprint-of-the-script.md) and question 97 |
| [M7.5 Corrections after the review of M6.5 to M7.3](m7-5-corrections.md) | done; see the [journal](../journal/2026-12-19-m7-5-corrections.md) and question 98 |
| [M7.6 The fingerprint in the row of a run, and the first check in the launcher](m7-6-fingerprint-in-the-run-and-the-launcher.md) | done; see the [journal](../journal/2026-12-19-m7-6-fingerprint-in-the-run-and-the-launcher.md) |
| [M7.7 Names in release files, plain aliases, and a baseline at a release](m7-7-names-in-releases-and-plain-aliases.md) | done; see the [journal](../journal/2026-12-19-m7-7-names-in-releases-and-plain-aliases.md) |
| [M7.8 Phases in the script](m7-8-phases-in-the-script.md) | done; see the [journal](../journal/2026-12-22-m7-8-phases-in-the-script.md) |
| [M7.9 The proof of rolling upgrades](m7-9-proof-of-rolling-upgrades.md) | done, with the corrections C1 to C3; questions 110 to 115; see the [journal](../journal/2026-12-22-m7-9-proof-of-rolling-upgrades.md) |
| [M7.10 Rolling upgrades in a cluster](m7-10-rolling-upgrades-in-a-cluster.md) | done; the tests ran on k3s in Docker; questions 117, 118 and 121; see the [journal](../journal/2026-12-22-m7-10-rolling-upgrades-in-a-cluster.md) |
| [M7.11 Releases keep what they shipped](m7-11-releases-keep-what-they-shipped.md) | done; questions 124 to 126; see the [journal](../journal/2026-12-23-m7-11-releases-keep-what-they-shipped.md) |
| [M7.12 The new version before `finish`](m7-12-the-new-version-before-finish.md) | done; questions 129 to 132; see the [journal](../journal/2026-12-23-m7-12-the-new-version-before-finish.md) |
| [M7.13 Switching rolling upgrades on and off](m7-13-switching-rolling-upgrades-on-and-off.md) | done; the commands of question 119 wait for the owner; see the [journal](../journal/2026-12-23-m7-13-switching-rolling-upgrades-on-and-off.md) |
| [M7.14 Ways to run `start` in a cluster](m7-14-ways-to-run-start.md) | done; question 118 waits for the owner, who has the report in the [journal](../journal/2026-12-23-m7-14-ways-to-run-start.md#report-for-the-owner) |
| [M7.15 Corrections after the review of M7.11](m7-15-corrections.md) | done, after M7.12; questions 133 to 136; see the [journal](../journal/2026-12-23-m7-15-corrections.md) |
| [M7.16 Corrections after the review of M7.12 to M8.2](m7-16-corrections.md) | done; AC-02 as two tests, because PostgreSQL 15 and newer refuse the drop; questions 148 and 149; see the [journal](../journal/2026-12-24-m7-16-corrections.md) |
| [M7.17 The chart after the report](m7-17-the-chart-after-the-report.md) | done; question 151 waits for the owner; see the [journal](../journal/2026-12-25-m7-17-the-chart-after-the-report.md) |
| [M7.18 A release with a mistake](m7-18-a-release-with-a-mistake.md) | done; questions 152 to 155 wait for the owner; see the [journal](../journal/2026-12-25-m7-18-a-release-with-a-mistake.md) |
| [M7.19 Waiting for a run](m7-19-waiting-for-a-run.md) | done: run 52172950865 of `8fa5b9f` is green on the three systems, 39 deliberate breaks were noticed; question 163 about a pooler in transaction mode waits for the owner; see the [journal](../journal/2026-12-27-m7-19-waiting-for-a-run.md) |
| [M7.20 Tests that follow the change](m7-20-tests-that-follow-the-change.md) | built: the small set, the result of the workflow, the limit that counts, and the counts of the workflow with their first numbers from run 52160951382; left is the note after two weeks (AC-07, due on 10 January), so the status stays in work; question 162; see the [journal](../journal/2026-12-27-m7-20-tests-that-follow-the-change.md) |
| [M7.21 A script that psql runs, and a rename that says what it builds](m7-21-a-script-that-psql-runs.md) | done on 28 December, with the workflow run 52243896417 green on the three systems: part one is built, the script format 3 (AC-01 to AC-08): `psql` runs the script and gives the same database and ledger as the runners, the control lines are those of `psql`, and the page for hosts shows it; part four is built (AC-21 to AC-25): the session of a run reads the standard way, the native SQL of a project reads as the project says, with a warning of the build, a notice of a run, the pages and the scenario `backslash`; part five is built (AC-26 to AC-30): the script has a dry run that says what would run and holds its session read-only, `status` and `--dry-run` of the runner use it, and the third file is gone; part three is built (AC-17 to AC-20): `unique` in `add column` and an added primary key are built without blocking writes in a `start` part, and the editor warns at native SQL that is not; part two is built (AC-09 to AC-16): a `column-rename` says under `new-column` what its new column has, as a list of statements, the script builds that and reads nothing from `schema/`, `mig make` writes the list, a rename without one is an error of `mig test` and of the editor where the column has an index or a constraint, with a quick fix, and a database that jumps over a rename and a later drop of its index ends without the index; all five parts are built; questions 166 and 167; see the [journal](../journal/2026-12-28-m7-21-a-script-that-psql-runs.md) |
| [M7.22 One session on the primary](m7-22-one-session-on-the-primary.md) | done on 30 December: run 52669186259 of `0f06925` is green on the three systems, and the tests on a cluster passed in Docker; the test with two connections (AC-06) was tried and, by its result, not built; question 169 waits for the owner; see the [journal](../journal/2026-12-30-m7-22-one-session-on-the-primary.md) |
| [M7.23 A push of the vault alone](m7-23-a-push-of-the-vault-alone.md) | built; done when a push of the vault alone has run the reduced workflow and a push of code the full one; see the [journal](../journal/2026-12-29-m7-23-a-push-of-the-vault-alone.md) |
| [M7.24 Answers to the questions 158 to 167](m7-24-answers-to-the-questions-158-to-167.md) | in work: part four (limits of time in the workflow, AC-18 to AC-20) and part one (the names in a rename, AC-01 to AC-05) are built; of part two, AC-09 to AC-12 and AC-14 are built (what a script says about itself, what a run records, and what the check says with it), and AC-13 is open (the block of `status` and the page of the host); part three is open; see the journals of [part four](../journal/2026-12-29-m7-24-answers-to-the-questions.md), [part one](../journal/2026-12-30-m7-24-the-names-in-a-rename.md) and [part two](../journal/2026-12-30-m7-24-what-a-database-says-about-its-state.md) |
| [M7.25 The first test round, and keywords in native SQL](m7-25-the-first-test-round-and-keywords.md) | in work: AC-05 (`npx migace`), AC-01 (a baseline of a large schema), AC-06 (the kinds of `todo`), AC-07 (the sample is the bookshop; green in run 52661621394), and AC-08 and AC-09 (keywords in native SQL, without names) are built; AC-02, AC-03 and AC-04 are open; see the [journal](../journal/2026-12-29-m7-25-the-first-test-round.md) |
| [M7.26 Corrections of the review of 29 December](m7-26-corrections-of-the-review-of-29-december.md) | in work: AC-01, AC-02 and AC-04 are built; AC-03 waits for the run scripts of M7.24-AC-16; see the [journal](../journal/2026-12-29-m7-26-corrections.md) |
| [M7.27 Corrections of the review of 30 December](m7-27-corrections-of-the-review-of-30-december.md) | done on 30 December: run 52661621394 of `3621a81` is green on the three systems; see the [journal](../journal/2026-12-30-m7-27-corrections.md) |
| [M7.28 The second test round](m7-28-the-second-test-round.md) | in work: part one (AC-01 to AC-03) is built, a repaired part of several steps, an index that waits outside a transaction, and what `status` says is left; AC-02 is built as one wait and not as tries, which the review should look at; part two (AC-04) is built: a dry run and `status` name the view of an administrator that a part would take away, the run counts it, the log keeps what brings it back, and `drop table` treats such a view as `drop column` does, see its [journal](../journal/2026-12-31-m7-28-what-a-host-is-not-told.md); of part three AC-05 is built: `mig make` writes a row of the parent for each test row of a table whose key is a foreign key, and `mig baseline`, which had the same defect, does it for its second row, see the [journal](../journal/2026-12-31-m7-28-mig-make.md); AC-06, AC-07 and part four are open; for part one see the [journal](../journal/2026-12-31-m7-28-what-breaks-an-upgrade.md) |
| [M7.30 A migration does not go through a pooler](m7-30-a-migration-does-not-go-through-a-pooler.md) | in work: the trial of AC-02 is made, and by its numbers AC-03 is not built (Pgpool-II gives a client the process number of the server; question 173); AC-01, AC-05 and AC-06 are built, and the half of AC-07 that needs no AC-03 passed on a cluster; AC-04 waits with AC-03; see the [journal](../journal/2026-12-31-m7-30-a-migration-does-not-go-through-a-pooler.md) |
| [M7.31 An older script and a newer database](m7-31-an-older-script-and-a-newer-database.md) | done on 31 December: run 52883789672 of `0c224df` is green on the three systems, and the tests on a cluster passed in Docker; question 172 waits for the owner; see the [journal](../journal/2026-12-31-m7-31-an-older-script-and-a-newer-database.md) |
| [M8.1 The VS Code extension and the schemas in the project](m8-1-vscode-extension-and-schemas.md) | done; questions 8 and 139 to 141 wait for the owner; not published in the marketplace; see the [journal](../journal/2026-12-24-m8-1-vscode-extension-and-schemas.md) |
| [M8.2 Names from the state of a part](m8-2-names-from-the-state-of-a-part.md) | done; built without savepoints; questions 142 to 145 wait for the owner; see the [journal](../journal/2026-12-24-m8-2-names-from-the-state-of-a-part.md) |
| [M8.3 IntelliJ IDEA](m8-3-intellij-idea.md) | in work: the comparison and the choice are in the [journal](../journal/2026-12-24-m8-3-intellij-idea.md) (AC-01); the plugin waits for room on the disk of the computer of the session |
| [M8.5 The editor after the answers of 27 December](m8-5-the-editor-after-the-answers.md) | done on 28 December, with the workflow run 52279925450 green on the three systems: AC-01 to AC-04 are built (a conditional part in the editor, the three kinds of file with the basic support, nothing in the settings files); AC-05 is built for what MigQL has (indexes after `drop index`, and indexes, sequences and the constraints of a table in a condition; `next value for`), AC-06 for the rows of test data, and the look at tree-sitter with the proposal of AC-07a is in the journal; the colours of native SQL are built (AC-07): the language server brings the grammars of PostgreSQL and of PL/pgSQL as WebAssembly and gives the colours as semantic tokens, after the owner's answer to question 165; the page of the editor lists what is built, with a picture (AC-08); MigQL has the statement `alter table … drop constraint`, with completion of the constraints of the table, after the owner's answer to question 164; every criterion is built; see the [journal](../journal/2026-12-27-m8-5-the-editor-after-the-answers.md) |
| [M9.6 The runner as a command of a host](m9-6-the-runner-as-a-command-of-a-host.md) | done; questions 156 and 157 wait for the owner; not published; see the [journal](../journal/2026-12-25-m9-6-how-tools-take-connections-and-secrets.md) |
| [M10.1 Two views of the documentation](m10-1-two-views-of-the-documentation.md) | in work: the audience of every page, the navigation with two paths, the rules of a page of the host as tests, and thirteen pages of the path of the host, four of them held against a real run of the runner, one against a real run of psql, and the page of the messages against the texts of the code, with the developer's page for the Helm chart beside the host's page of its values; left are the settings of the connection, which wait for question 163; questions 158 to 160; see the journal notes of [24 December](../journal/2026-12-24-m10-1-two-views-first-pages.md) and [27 December](../journal/2026-12-27-m10-1-three-pages-of-the-host.md) |
| [M9.1 The npm package](m9-1-npm-package.md) | done; see the [journal](../journal/2026-12-22-m9-1-npm-package.md). The name is [reserved](../journal/2026-12-19-npm-name-reserved.md) |
| [M9.2 The start check for Java applications](m9-2-start-check-for-java.md) | done; see the [journal](../journal/2026-12-22-m9-2-start-check-for-java.md) |
| [M9.3 The Gradle plugin](m9-3-gradle-plugin.md) | done, before M9.2; see the [journal](../journal/2026-12-22-m9-3-gradle-plugin.md) |
| [M9.4 A staging repository and sample projects](m9-4-staging-and-sample-projects.md) | done; see the [journal](../journal/2026-12-22-m9-4-staging-and-samples.md) |

M3.1 comes first: it changes how every name is generated, and the expected files of the later specs depend on it. M3.2 comes second: it changes what `do` generates. M4.2 and M4.3 do not depend on each other.

M6.5 waits for its full mutation run only. M7.1 to M7.7 and M9.1 to M9.3 are built. Work that comes after the first release is in [After the prototype](../after-the-prototype.md).

What was found and what was chosen on the way is in the [journal](../journal/README.md): the [session note](../journal/2026-11-21-workspace-and-migql-parser.md), the [review](../journal/2026-11-21-review-of-m0-and-m1.md) the [note on M1.1, M2 and M3](../journal/2026-11-21-m1-1-m2-m3.md) the [second review](../journal/2026-11-22-review-and-next-specs.md) the [note on M3.1, M3.2 and M4.1](../journal/2026-11-22-m3-1-m3-2-m4-1.md) the [review of M3.1 to M4.3](../journal/2026-11-22-review-of-m3-1-to-m4-3.md), whose findings M4.4 corrects, the [note on the specs of 27 November](../journal/2026-11-27-specs-m4-5-and-m4-6.md), the [note on M4.4](../journal/2026-11-28-m4-4-corrections.md), the [note on M4.5](../journal/2026-11-28-m4-5-former-names.md), the [note on M4.6](../journal/2026-11-29-m4-6-install-and-replaceable-objects.md), the [note on mise, portable examples and mutation testing](../journal/2026-11-29-mise-portable-examples-and-mutation-testing.md), the [note on M4.7](../journal/2026-11-29-m4-7-data-parts.md), and the [review of M4.4 to M4.7](../journal/2026-11-29-review-of-m4-4-to-m4-7.md), with which the specs M4.8 to M5.3 were written.
