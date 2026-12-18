---
type: spec
status: open
milestone: M7.4
---

# M7.4 The fingerprint is the digest of the migration script

## Goal

The fingerprint that an application checks at its start is the digest of the migration script of its build. A script that ran without a failure leaves exactly the state that the application expects, so the digest of the script names that state. It changes with every change of a snippet, of `schema/` and of the script itself, a data repair included.

The hash of the schema model, which was the fingerprint until now, goes. Nothing has to build a database to learn a fingerprint.

## Non-goals

- Compatible fingerprints for an application of an older release that keeps running during an upgrade. They come with the phases.
- A check of the fingerprint inside an application. The Java runner gets it with the Gradle plugin.

## Builds on

- [Answers after M6.4](../decisions/answers-after-m6-4.md): the fingerprint is calculated from the migration script, saved and committed; each script carries its fingerprint. **[decided]**
- [Answers after M4.3](../decisions/answers-after-m4-3.md), 59: the script never computes a fingerprint on the server. **[decided]**
- [Execution and ledger](../architecture/execution-and-ledger.md): the meta table, the row of a run.
- [M7.1](m7-1-release-files.md): the release file.

## Choices of this spec

Each is **[direction]**.

1. **The digest is SHA-256 over the script as it is written, with the one line that carries the fingerprint left out.** It is written as `s1:<hex>`, so that a later way to compute it can be told apart.
2. **"Saved and committed" is the release file.** `mig release` writes the fingerprint of the script of the release into `releases/<version>.yaml`. The script itself is a product of the build and is not committed.
3. **A build gives the fingerprint to the application in a small JSON file** next to the script, `build/migace/migration-script-pg.json` **[decided]** that it is a format with a known form, not plain text. It is one object with the keys `fingerprint` (`s1:<hex>`), `script` (the file name of the script) and `format` (the number 1, the form of this file). JSON, because every language of a runner reads it without a library of its own choice.
4. **`mig compile` no longer builds a database.** It keeps the check that the files of `schema/` can be split into statements. Whether they run is shown by `mig test`.

## Acceptance criteria

- **M7.4-AC-01** The script has one line `-- @migace fingerprint s1:<hex>` near its start. The value is the digest of choice 1. A test computes it from the file with a few lines of code that do not use MIG-Ace.
- **M7.4-AC-02** A run without a failure stores this value in the meta table and in the row of the run, as today. A run with a failure does not store it. A run that had nothing to do stores it too, so that a new script with the same content of snippets is accepted by the application after one run.
- **M7.4-AC-03** `mig compile` prints the fingerprint and writes the JSON file of choice 3 next to the script, also with `--output`: the name of the script with `.json` in place of `.sql`. The file has the three keys in a fixed order, two spaces of indent, `\n` line ends and a line end at its end. A JSON Schema of the file is committed in `clients/contract/`, and a test checks the file against it. The same project gives the same fingerprint on Linux, Windows and macOS.
- **M7.4-AC-04** The fingerprint changes when a statement of a part changes, when a part or a snippet is added, when a file of `schema/` changes, and when a `doc` changes. A test shows each. It does not change when a snippet file changes only in white space or comments that do not reach the script.
- **M7.4-AC-05** `mig compile` starts no database. `mig test`, `mig make` and `mig baseline` work as before. The hash of the model stays in `core/` only where a test or the comparison uses it; no command prints it as the fingerprint.
- **M7.4-AC-06** The runners do not read the fingerprint line; it is a comment for them. The format of the script stays 1, and the client contract gets a case that shows it.
- **M7.4-AC-07** `mig release` writes `fingerprint: s1:<hex>` into the release file. `mig release --dry-run` prints it.
- **M7.4-AC-08** A committed fingerprint guards an upgrade of MIG-Ace: a test of `tools/` compiles the bookshop and compares its fingerprint with a committed value. When a change of MIG-Ace changes the script, the test fails, and the developer commits the new value on purpose. [Stable state and release](../engineering/stable-state-and-release.md) lists this, and the release notes of MIG-Ace say when the script of an unchanged project changes.
- **M7.4-AC-09** The notes [Desired schema and model](../architecture/desired-schema-and-model.md) and [Execution and ledger](../architecture/execution-and-ledger.md) describe the new fingerprint; the sentence about one fingerprint per major version goes. The website pages Running migrations and The proof loop are corrected; the status page says what is built.

## Open points

- After an upgrade of MIG-Ace alone, the application of the new build refuses to start until the new script ran once, though the script changes nothing. That is the usual order of a deployment; the page Running migrations says so.
