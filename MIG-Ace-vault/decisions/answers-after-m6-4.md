---
type: decision
status: decided
date: 2026-12-18
---

# Answers after M6.4

## Context

The [review of 18 December](../journal/2026-12-18-review-of-m5-5-to-m6-4.md) asked question 90: `mig make` repeats the whole text for administrators in every generated part.

## Decision

Decided by the project owner on 18 December 2026:

- The `doc` that `mig make` writes is **short by default**.
- It is **customizable**. The choice can be checked in with the project, or made by one user for all their projects, as `git config` and `git config --global` do.
- Flexible configuration as a whole is to be discussed with the owner; nothing more is decided yet.

## Releases

Decided by the project owner on 18 December 2026:

- MIG-Ace must know which parts were released with which checksums. `mig release <version>` writes this into a file, in YAML. It runs in the release process of a project, for example in its release pipeline.
- Release branches that are never merged back come later: MIG-Ace could search the git history for the patterns of release branches. So `mig release` works with the release files in the tree (question 87, way b). A snippet that an older release in the tree shipped and that is gone still fails; a hotfix that was never merged is not found yet.
- "Short" in the answer to 90 means a general description of a few words, such as `Adds the column customer.phone`.

Second round, the same day, on the draft [M7.1](../specs/m7-1-release-files.md):

| Topic | Decision |
|---|---|
| 88 The order of snippets | By the time stamp in the file name. To move a snippet, the author changes its time stamp. A snippet is tracked by the `uid` inside, which never changes. A wider solution may come later. |
| Checksums in the release file | With their rule, shortened to 12 digits: `v1:9f3e21ab77c0`. |
| `based-on` | Found by the tool: the releases in the tree that no other release builds on. |
| The form of a version | Not restricted. Projects use many forms. MIG-Ace neither reads nor compares versions; the review added the one limit that a version must be usable as a file name. |
| `mig release` and the proof | `mig release` compiles and does not prove. `mig release --dry-run` does all checks and writes nothing, so that a release does not stop half way. |
| The guard of released snippets | A warning during compilation, with a quick fix that adds the key of the reason without a text; without a text it is still a warning. `mig test` turns it into an error. The review added: `mig release` too. The key keeps its decided name `changed`. |

Third round, the same day:

- **89.** A baseline for every release is too much: large files without a purpose. `mig release` makes no baseline. A project keeps **a single baseline** for now. It stands at the oldest version in production, so that the proof covers every upgrade path that can still happen, and it is moved by hand with `mig baseline`, rarely. In the framework that MIG-Ace replaces it moved about once in two years.

- **91, moving the baseline.** `mig test` always starts from the baseline, applies all snippets, and compares the result with the schema made by the create scripts. `mig baseline` starts the same way, applies only the snippets between the old and the new baseline, with their test data, then stops and saves the dump. Which snippets lie between the two is in the release files of M7.1. The details are in question 91.

Fourth round, the same day:

| Topic | Decision |
|---|---|
| The project at a git revision | `mig baseline` and a new test mode use the project as it was at a tag or a commit: its snippets in the text of that time and its `schema/` of that time. So a changed part runs in the version that was released. The git history is needed; a pipeline usually runs only `mig test` and does not need it. |
| Replaying a path | A test mode replays one concrete path, such as 1.2 to 1.3 to 1.4, or commit by commit. Migration problems are hard to trace, most of all when a first correction failed, and the number of cases grows with every change of a part. |
| Views, functions and triggers in a baseline | They stay. |
| The commands | `mig baseline <name> --at <revision>` and `mig test --path <revision>,…`; the names are provisional. |
| Fingerprints across versions | PostgreSQL changes, and a checksum of a schema may not stay the same from one version to the next. MIG-Ace relies on its own model, always. Even the model can differ after an upgrade of PostgreSQL; such differences are tracked and corrected as new versions of databases appear. |
| Snippets in folders | First: snippets in `<year>/`. Replaced in the fifth round below. |

Fifth round, 19 December 2026:

| Topic | Decision |
|---|---|
| Where snippets are | One folder for all active snippets. An archive folder for the old ones, sorted by `<year>/<name>`. The folder shows which snippets are in the script; that moved files make the git history harder to read is accepted. The file ending stays `.migql.yaml` for now. Spec: [M7.3](../specs/m7-3-archive.md). |
| The fingerprint | It is calculated from the migration script, saved and committed, and never calculated again for that script. Each migration script carries its fingerprint. A script that ran without a failure leaves exactly the wanted state, so nothing depends on the version of the database or on the model. The price is known: a change of MIG-Ace that changes the text of the script changes the fingerprint. Spec: [M7.4](../specs/m7-4-fingerprint-of-the-script.md). |

- **The file of the fingerprint** (19 December): not plain text, which nobody knows how to read. A format with a known form: JSON, YAML or `.sha256`. The review chose JSON. Once a commit is final its fingerprint is final, and nobody computes it again.

Sixth round, 19 December 2026, on editors:

- The JSON and YAML schemas are put into one folder of the project, so that any editor can pick them up offline and give support and validation.
- The language server completes and validates the names of tables and columns against the exact state that a part meets: the baseline with every earlier snippet and part applied. Because that is costly, the state per snippet should be cached, so that only parts are replayed. The language server should always use PostgreSQL in memory, also for a project on another database, where the latency would make it impossible.

The design is in [Editor support](../architecture/editor-support.md).

Seventh round, 19 December 2026:

- **The functions of MigQL.** The list of functions is not aligned with PostgreSQL, since more databases will be added. It is a concise list of functions that can be mapped to functions, native or written, on every supported database. The names follow what is common in SQL. Functions get aliases, to make snippets easier to read for people who know other databases. Recorded in [Functions](../migql/functions.md).
- This is about the functions of MigQL statements. Question 94 is about the other list: the functions that a *native* PostgreSQL part may call, which must follow PostgreSQL itself.

Eighth round, 19 December 2026:

| Topic | Decision |
|---|---|
| 94 The lowest version | A project names in its configuration the lowest version of PostgreSQL that it supports, and MIG-Ace should use that version for its checks. The setting is `postgresql.version`. In the prototype MIG-Ace has one PostgreSQL, that of PGlite, so the committed lists of functions stand in for the lowest version, and the proof runs on the version of PGlite with a warning. Proving on a server of the lowest version comes with a database outside the process. The lists of functions stay static for good: a release of MIG-Ace supports a fixed range of lowest versions and ships one list for each (decided the same day). |
| 95a The quick fix | It adds the line `changed: `. The cursor stands behind it where that is possible. |
| 95b A released snippet that is gone | It fails the build of the migration script. A snippet is marked as retired, never deleted. |
| 95c | Five snippets, agreed. |
| 96 A settled baseline | A baseline is a stable state. It does not lie in the middle of a series of corrections; it is one or two years back, when the problems are solved. MIG-Ace checks this where it can and warns, asks or stops, with an option to confirm. |

Ninth round, 19 December 2026, on the fingerprint (question 97):

- The fingerprint is made as in the framework that MIG-Ace replaces: the script is generated, its digest is calculated, and the statement that stores the new fingerprint is added to the script. That added text is what the digest leaves out.
- The first check of the fingerprint can be done by the launcher, such as the Java runner: it reads the fingerprint from the file of metadata next to the script and compares it with the one in the database, before the script is sent. The script itself, once started, looks at every snippet and does only what is needed.

Tenth round, 19 December 2026, the rest of question 97:

- **Older runners and formats.** Nothing of MIG-Ace was ever used on real data. Until the first release anything may change as needed.
- **The row of a run** saves the fingerprint.
- **A check of the real schema in production** is not part of a run. Later, a special tool could check a database: it would run MIG-Ace with Node on the client's computer and look at the real data.

Eleventh round, 19 December 2026, question 98:

| Topic | Decision |
|---|---|
| The checksum of an alias | The addition to rule `v1` is too much trouble and could bring more defects than good. It goes. An alias is written as it is and counts as written. |
| `mig make` and aliases | While all snippets are read, MIG-Ace counts which spelling of each function the project uses, and `mig make` writes the most common one. |
| Where a baseline stands | There is one baseline, one or two years old. When it moves, it moves to a later released state, never to a commit that is not released. The one exception, a project with the support of releases switched off as a whole, is for after the prototype. |
| The name of a released snippet | A released snippet is tracked by its name too: a change of the name changes the order, and can have effects like a change of the content. The name stands in the release file, which also gives better messages. This narrows the answer to question 88: a snippet may still be moved by its time stamp, but a released one only with a reason. |
| `not in any release` | Agreed. |

## Working assumptions of the review

**[direction]**, specified in [M6.5](../specs/m6-5-corrections.md):

- The setting is provisionally `make.doc`, with `short` (the sentence of the change) and `full` (the sentence and the text for administrators of the construct, as today). It is a machine setting, so it may stand in `migace.yaml` as the default of the team, and in the local file, the user file, a variable or an option for one user.
- With `short`, the migration script adds the text for administrators of the construct to the comment of the part, after the `doc`, so the administrator loses nothing. A `doc` that an author or an LLM wrote stands as written.

## Rejected alternatives

| Rejected | Instead |
|---|---|
| The whole text of the construct in every generated part, always | Short by default, with a setting |
