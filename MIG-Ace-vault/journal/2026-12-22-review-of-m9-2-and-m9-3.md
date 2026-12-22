---
type: journal
date: 2026-12-22
milestones: [M9.2, M9.3]
---

# Review of M9.2 and M9.3

A review by the second session, in a fresh clone of `candidate` at `a026df8`, on Linux with PostgreSQL 16.15 and a JDK 21.

## What was run

| Check | Result |
|---|---|
| `npm ci`, `npm run build`, `npm run lint` | pass |
| `npm test` | pass |
| `npm run test:slow` | pass, 288 tests |
| The script of the bookshop on a real PostgreSQL 16, sent with `runScript` | see below |
| The Java sources of the check and of the runner, compiled with `javac --release 11` | compile; the check needs nothing of the runner |
| The workflow at `0064da0` | Linux and macOS pass; Windows was still running when this note was written |

On the real server, with a script of the bookshop and two changed copies of it:

- After an install the meta table holds the fingerprint and `run: done`.
- A role with `usage` on the schema and `select` on the meta table reads the two rows with the statement of the check, and can neither read the ledger nor write the meta table.
- A part that fails leaves `run: failed: <snippet>, part <part>`, the fingerprint of the script before, and the query of the launcher gives no fingerprint, so the script is sent again. This addition of the coder is right: without it a launcher would send nothing after a failure.
- While a part runs the state is `running: <snippet>, part <part>`.

## What could not be run here

- **The tests of the Java runner and of the Gradle plugin.** This computer reaches neither the distributions of Gradle nor its plugin portal nor Maven Central. So the 144 tests of the runner, the 86 unit tests and 20 TestKit builds of the plugin, and the four tests of the check on a real server are known from the workflow alone. The code of the check and of the download was read instead.
- **The six checksums of Node 22.22.2** in the plugin were not compared with nodejs.org from here. The nightly job `node-download` does it with the real archives.

## Findings

1. **The state `running` and older instances in a rolling upgrade.** The check of M9.2 refuses the start while the key `run` says `running` or `failed`. With an upgrade that stops the application that is right. In a rolling upgrade, an instance of the older release that starts again while `start` of the next release runs, or after it failed, must still start: its schema is whole. The check of the older release is code that is already built, so the script must not show it such a state in the phase `start`. This is a gap of the design, not of the coder's work. [M7.8](../specs/m7-8-phases-in-the-script.md) has it as M7.8-AC-16.
2. **A savepoint in a managed transaction.** `MigAceCheck` sets a savepoint when the connection is not in auto-commit. A connection of an application server inside a transaction of the container usually refuses a savepoint with an `SQLException`; then the check reports that the fingerprint cannot be read, on a database that is fine. Read in the code, not run: this computer has no application server. The check should read without a savepoint when it cannot set one. M7.8-AC-17.
3. **A checksum for another version of Node.** For the default version the checksums are part of the plugin. For another version the list comes from the same server as the archive, as the spec says; that finds a broken download, not a mirror that was changed. Question 109.
4. **A mistake of the review.** The review gave the number 107 to a question while the coder had given it to the question of the Gradle plugin, and then wrote over the coder's text. It was found in this review, the text was taken back from git, and the question is 108 now. A script of the review that changes a question now checks that the number is there once.

## What was good

- The coder found three things that the spec did not see and solved them well: the launcher after a failed run, `mig test` writing into the project folder, and npm installing into the folder above.
- The plugin holds no logic of MIG-Ace, and one place installs and downloads, so the offline mode is one rule.
- The mistake with the staged file and the push without the whole `check` are written down with the rule that follows.
