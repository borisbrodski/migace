---
type: spec
status: done
milestone: M7.9
---

# M7.9 The proof of rolling upgrades

## Goal

`mig test` proves that `start` removes nothing that an older application needs, for every release that can be running, and that `finish` then leaves exactly `schema/`.

## Builds on

- [M7.8](m7-8-phases-in-the-script.md).
- [Upgrade phases](../architecture/upgrade-phases.md), the sections "The proof with `<=`" and "Triggers".
- [Answers after M7.5](../decisions/answers-after-m7-5.md): the two passes, the enforced status of releases, the HA baseline, the settings for triggers. **[decided]**
- [M7.1](m7-1-release-files.md), [M7.2](m7-2-baselines-and-paths-from-git.md): release files, `mig baseline`.

## Choices of this spec

Each is **[direction]**; the names of keys, options and settings are provisional.

1. **The range** is the releases with `ha-relevant: true` from the HA baseline to the newest release. Each of them is a state a database can be finished at.
2. **One walk for each release R of the range:** from the baseline of the dumps, all snippets of the releases up to R with both phases; keep the model of this state; then the two passes over the later snippets.
3. **The limit counts the walks:** more releases in the range than `ha.max-releases` is a warning.
4. **The compatible list** of the script (M7.8) is the fingerprints of the releases of the range, from their release files.
5. **Digests of views and functions** are new in the release file. A release file without them is read; its views and functions are not checked, and `mig test` says so once.

## Corrections first

From the owner's answers of 22 December, see [Answers after M7.5](../decisions/answers-after-m7-5.md). **[decided]**

- **M7.9-AC-C1** The start check sets no savepoint at all; this replaces the way of M7.8-AC-17. It first asks the catalog whether the meta table is there, with a statement that does not fail when it is not, and reads the table only then. So a missing ledger leaves a transaction of the caller usable without a savepoint. A block of PL/pgSQL that catches the error was looked at and not taken: its `exception` part is a subtransaction, which is a savepoint inside the server; a `do` block returns no rows; and it needs the language, which a hardened server can take from a role. The question to the catalog is a plain `select`, such as `to_regclass` and `has_table_privilege`, and neither fails for a table that is not there. A test proves it on a real server inside an open transaction, and a connection that throws on every savepoint call passes all tests of the check. The runner and the launcher are looked through for savepoints as well; one that is found is reported in the journal with its reason.
- **M7.9-AC-C2** The Gradle plugin takes `nodeChecksum = "<sha256>"`. When it is set, the archive must have it, whatever the version and the address.
- **M7.9-AC-C3** `nodeDistUrl` together with a `nodeVersion` that is not the default of the plugin needs `nodeChecksum`: without it the build stops before any download and names the setting. The default version from a mirror is checked against the checksums of the plugin, as today.

## Acceptance criteria

Settings and commands:

- **M7.9-AC-01** `migace.yaml` takes `ha.baseline` (a release) and `ha.max-releases` (a whole number above 0, default 7). `mig config` shows them. With `ha.enabled` and without `ha.baseline`, every command that builds the script stops and names `mig ha-baseline`.
- **M7.9-AC-02** With `ha.enabled`, `mig release <version>` needs `--ha-relevant` or `--not-ha-relevant`; in a terminal it asks, without one it stops. The release file gets `ha-relevant: true` or `false`. `mig release <version> --ha-relevant` on an existing release changes the key and nothing else.
- **M7.9-AC-03** With `ha.enabled`, a release file from the HA baseline on without the key fails `mig test` and `mig release`, with the file and the command that sets the key. Nothing is assumed.
- **M7.9-AC-04** `mig ha-baseline <release>` writes `ha.baseline`. It stops when the release does not exist, is not `ha-relevant: true`, or is older than the baseline of the dumps. `mig ha-baseline` without an argument prints the HA baseline and the releases of the range.
- **M7.9-AC-05** `mig baseline` stops when it would move the baseline of the dumps behind the HA baseline.
- **M7.9-AC-06** More releases in the range than `ha.max-releases`: a warning in `mig test`, `mig release` and `mig ha-baseline`, with the number, the limit and the releases.

The proof:

- **M7.9-AC-07** For each release of the range, `mig test` makes the walk of choice 2. In the first pass it compares after every snippet: kept state `<=` state now, with the rules of the table in the design. A failure names the release of the walk, the snippet, the object and the rule, and says that the part belongs in `phase: finish`.
- **M7.9-AC-08** Each rule of the table has a test of its own with a bookshop snippet that breaks it: a dropped table, a dropped column, a changed type, a column that no longer accepts empty, a new mandatory column without a default, a renamed column. And tests that pass: a new table, a new column that accepts empty, a dropped constraint, a new index.
- **M7.9-AC-09** A `start` part that drops a column and a later `start` part that adds it again fail, although the state at the end of the pass would pass.
- **M7.9-AC-10** After the second pass the state is compared with `schema/` by `==`, as today. The proof without phases, `all` from the baseline, still runs once.
- **M7.9-AC-11** The output of `mig test` and the file of `--output` name the walks and their time. A walk is not repeated for a release whose kept state and later snippets are the same as in another walk.
- **M7.9-AC-12** `mig release` writes the name and the digest of the definition of every view and function of `schema/` into the release file. The digest does not change with white space and comments.
- **M7.9-AC-13** For each release of the range with digests: a view or function of the release that is not in the started state with the same digest fails the proof. The message says that an existing view or function is not changed in a project with rolling upgrades, and that the change needs a new name.
- **M7.9-AC-14** The script and its JSON file carry the compatible list of choice 4.

Triggers:

- **M7.9-AC-15** `ha.triggers.track` (default `true`), `ha.triggers.allowed` (names) and `ha.triggers.unknown` (`ignore`, `warning`, `error`; default `warning`). With tracking on, every trigger of `schema/` that is not on the list is reported with that severity in `mig compile` and `mig test`; `error` fails them.
- **M7.9-AC-16** The message is short, names the trigger and its table, gives the first reason of the design in one sentence, and points to the page of the documentation. The page has the whole text of the section "Triggers" of the design. A name on the list that no trigger has is a warning.
- **M7.9-AC-17** A statement of `schema/` with `-- @migace phase finish` in front that is not a trigger is an error.

Without HA:

- **M7.9-AC-18** Without `ha.enabled`, `mig test` and `mig release` of the bookshop do what they did, in the same time within the noise, and a release file has no new key.

## What to write down

How long the walks of the bookshop take, in the journal. The rules of `<=` that turned out wrong or missing, as questions.
