---
type: spec
status: open
milestone: M7.8
---

# M7.8 Phases in the script

## Goal

One migration script can be run in two steps: `start` while older instances of the application still run, `finish` when they are gone. The database knows which step it is at, and refuses a step that is out of order.

## Non-goals

- The proof that `start` breaks no older application: [M7.9](m7-9-proof-of-rolling-upgrades.md).
- Kubernetes: [M7.10](m7-10-rolling-upgrades-in-a-cluster.md).
- Actions that carry their own phases, such as a rename with a sync trigger. After these three milestones.

## Builds on

- [Upgrade phases](../architecture/upgrade-phases.md), the sections "Two phases", "State of a database" and "In a cluster".
- [Answers after M7.5](../decisions/answers-after-m7-5.md), third round.
- [M7.6](m7-6-fingerprint-in-the-run-and-the-launcher.md) and [M9.2](m9-2-start-check-for-java.md): the fingerprint in the run, the check of the launcher, the start check.

## Choices of this spec

Each is **[direction]** unless marked.

1. **The setting `ha.enabled`** in `migace.yaml`, default `false`. Without it `phase: finish` is an error, and nothing of this spec changes a script.
2. **`phase` counts for the checksum** when it is written. A released part that moves to the other phase is an edit.
3. **Inside one snippet** the `start` parts come before the `finish` parts.
4. **Views, functions, triggers.** In `start` the script creates the views and functions that are new and replaces the triggers that changed. In `finish` it drops what `schema/` no longer has, replaces a view or function whose definition changed (the proof of M7.9 reports such a change; the script stays safe without it), and replaces the triggers marked `-- @migace phase finish`.
5. **Compatible fingerprints.** The script and its JSON file carry a list: the fingerprints of the releases from which `start` may run. M7.9 fills it; here it comes from a parameter of the build and is empty by default.

## Acceptance criteria

- **M7.8-AC-01** A part takes `phase: finish`. `phase: start` is allowed and is the default. Another value is an error with the two values in the message.
- **M7.8-AC-02** A `finish` part before a `start` part in one snippet is an error that names both parts.
- **M7.8-AC-03** The run parameter `migace.phase` takes `start`, `finish` and `all`; without it the run is `all` and does what it does today. The launcher and the Java runner take `--phase`; the Java API has `migrateStart()`, `migrateFinish()` and, as today, `migrateIfRequired()` for `all`.
- **M7.8-AC-04** `start` runs the pending `start` parts of all snippets in the order of the snippets, and no `finish` part. `finish` runs all pending `finish` parts in the same order. A part that fails stops the run; the next run goes on there.
- **M7.8-AC-05** The meta table holds the state of the phases under a key of its own: `started <fingerprint>`, `finishing <fingerprint>` or `finished <fingerprint>`. It is written in the transaction that ends the step. A run that is killed leaves the state before; a test kills a run in the middle of each phase and reads the state.
- **M7.8-AC-06** `start` of a script N runs when the database is finished at a fingerprint of N's compatible list, or started at N (it goes on), or finished at N (nothing to do). Otherwise it stops before the first part. The message names the state of the database and the two ways out: finish the upgrade before, or upgrade with the application stopped.
- **M7.8-AC-07** `finish` of N runs when the database is started at N, finishing at N, or finished at N (nothing to do). Otherwise it stops and says that `start` of N has not run.
- **M7.8-AC-08** `all` keeps no such rule: it finishes what is pending and runs the rest, as the design says.
- **M7.8-AC-09** The first check of the launcher and of `migrateStart` sends nothing when the database is started or finished at the fingerprint of the script; that of `migrateFinish` when it is finished at it.
- **M7.8-AC-10** The start check of N (`MigAceCheck.verify()`) passes when the database is started, finishing or finished at N. Otherwise it throws as today.
- **M7.8-AC-11** The start check of an older release R, with the code of R, passes while the database is started at N and not further, and fails from `finishing N` on. A test proves it with the published check of the version before this milestone, or with a copy of its query: what that query reads is the fingerprint of R until `finishing`, and another value from then on. How the value is kept is the coder's choice; the journal says which.
- **M7.8-AC-12** `finish` can take its mark back: a hook between the mark `finishing` and the first part can stop the run, and then the state is `started N` again and the check of R passes again. M7.10 uses the hook.
- **M7.8-AC-13** Two runners with `--phase start` at the same time, and two with `--phase finish`: each part runs once. A test with real processes in the server stage.
- **M7.8-AC-14** During a `start` run on a real PostgreSQL, a second session reads and writes a table that the run does not touch, and one that it adds a column to, without an error and without waiting longer than the lock limit of a part.
- **M7.8-AC-15** The script of the bookshop without `ha.enabled` is byte for byte what it was; its committed fingerprint does not change.

From the [review of M9.2 and M9.3](../journal/2026-12-22-review-of-m9-2-and-m9-3.md):

- **M7.8-AC-16** With `ha.enabled`, a run in the phase `start` never shows the check of an older release a state that stops it: while `start` of N runs, and after a part of it failed, the start check with the code of M9.2 and the fingerprint of R passes. The state of such a run is kept where that check does not read it. The check of N reads it and refuses while `start` of N has not ended, with the snippet and the part. A run without a phase behaves as today.
- **M7.8-AC-17** `MigAceCheck` on a connection that is in a transaction and refuses a savepoint (it throws on `setSavepoint`) reads without one and judges as usual. A test plays such a connection.

## What to write down

The format of the ledger and of the JSON file when they change, in [Execution and ledger](../architecture/execution-and-ledger.md). The website page on upgrades without downtime follows the tool.
