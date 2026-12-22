---
type: journal
date: 2026-12-22
milestones: [M7.8]
---

# M7.8 Phases in the script

The spec [M7.8](../specs/m7-8-phases-in-the-script.md) is built: a migration script of a project with `ha.enabled` runs in two steps, `start` while older instances of the application still run and `finish` when they are gone, and the database knows which step it is at. The two criteria that the [review of M9.2 and M9.3](2026-12-22-review-of-m9-2-and-m9-3.md) added, AC-16 and AC-17, are built too.

## Where the code is

| Part | Place |
|---|---|
| The setting `ha.enabled`, the option `--compatible` of `mig compile` | `cli/src/settings.ts`, `cli/src/compile-command.ts` |
| `phase: start` and `finish` on a part, the order inside a snippet | `PhaseEntry` in `migql/grammar/migql.langium`; `checkStartPartsComeFirst` in `migql/src/validation/migql-validator.ts` |
| The phase in the plan, and the compatible releases | `PlanPart.phase`, `PlanObject.phase`, `Plan.ha` in `core/src/plan/plan.ts`; `inPhase` in `migql/generators/postgresql/plan.ts` |
| The marker `-- @migace phase finish` on a trigger | `readSchemaFolder` in `migql/generators/postgresql/schema-folder.ts` |
| Everything that a run does with a phase | `databases/postgresql/src/script.ts`: every piece is written only for a plan with `ha`; `phasesFunction`, `takeBackFunctions`, `storedFingerprintOfPhase` |
| The statement that takes back, in the reference runner and in Java | `askTheCaller` in `databases/postgresql/src/runner.ts`; `MigAce.veto`, `Script.Statement.veto` |
| The calls of the Java runner | `migrateStart()`, `migrateFinish()` in `StartMigration`; `--phase` in `Main` |
| The start check with phases, and without a savepoint | `judge` and `savepointOf` in `MigAceCheck` |
| Tests | `migql/test/script/phases.test.ts` (31), `migql/test/server/phases-on-server.test.ts` (2), contract cases 53 to 59, the Java tests |

## How it works

- **Only a project with `ha.enabled` gets any of it.** The plan of such a project has `ha`, with the list of the compatible releases. The script writer adds its pieces for such a plan only. The script of the bookshop is byte for byte what it was, and its committed fingerprint did not change (M7.8-AC-15).
- **The phase of a run** is the parameter `phase`: `start`, `finish` or `all`. The script takes it only when the runner names it among its parameters: a value that an earlier run left in the session of a pooled connection does not count.
- **Which parts run.** The script says once per snippet where its finish parts begin, and after them that start parts follow again. `migace_begin` leaves a part of the other phase out. A run on a new database has no phases: nothing older runs there.
- **The state of an upgrade** is the key `phase` of the meta table: `started`, `finishing` or `finished` with the fingerprint of the script. `started` and `finished` are written by the statement that ends the run, so a killed run leaves the state before. `finishing` is written by the first statement of `finish`, in a transaction of its own.
- **The rules** are one function, `migace_phases`, called after the functions of the run exist. `start` runs on a database that is finished at a compatible release or that this script started; `finish` on one that this script started. A run without a phase has no rule. A database without the key `phase` was brought up to date by a script without phases: it counts as finished at the fingerprint it holds.
- **What the release before reads.** The check of M9.2 reads `fingerprint` and `run`. The phase `start` writes neither: `fingerprint` stays that of the release before until the mark `finishing`, and the state of a run of one phase goes to the key `phase-run` (M7.8-AC-16). So an older instance starts while `start` runs and after a part of it failed, and stops starting when `finish` begins (M7.8-AC-11). The new release passes when `fingerprint` is its own or `phase` is `started` with it; before that its message names the snippet and the part of the start that has not ended.
- **Taking the mark back** (M7.8-AC-12). Behind the statement of the rules the script has a guard and a statement with the new attribute `veto`. A runner sends that statement only when its caller refuses to go on: then the state is `started` again, `fingerprint` is that of the release before again, and the run ends with the reason of the caller as its error. The script keeps the fingerprint before under `fingerprint-before` for this. The caller is asked only by the run that made the mark, before any finish part ran. M7.10 will ask the cluster here.
- **The script format 2.** A runner that does not know the attribute would send the statement like any other and take every mark back. So a script with phases has the format 2, which an older runner refuses. A script without phases keeps the format 1.
- **Views, functions and triggers.** In `start`: a new one is created, a changed trigger is replaced, a changed view or function stays, nothing is dropped. In `finish`: the rest. A trigger with `-- @migace phase finish` above it waits for `finish`; the line is taken out of its text and does not count for its checksum.
- **The first check of a launcher** asks with the query of the script, which answers for the phase of the run: for `start` with the fingerprint that the database is started, finishing or finished at, for `finish` and for a run without a phase with the one it is finished at.

## What differs from the spec, and what is open

- **The compatible list** is the option `--compatible` of `mig compile`, a list of fingerprints, and empty without it, as the spec says for this milestone. With an empty list `start` runs only on a database that this script started. M7.9 will fill it from the release files.
- **The hook of AC-12** became part of the client contract: the attribute `veto`, six cases, and the rule in the README of the contract. The spec left the form open.
- **When the caller is asked.** Only the run that makes the mark asks. A `finish` that goes on after a failure, or after a run that was lost between the mark and the question, does not ask again: finish parts may have run, and then nothing can be taken back.
- **The state of a `finish` run** also goes to `phase-run`. The check of the release before fails from the mark on by its fingerprint, and the check of the new release passes at `finishing` whatever the run says, as M7.8-AC-10 asks.
- **A changed view or function in `start`** is left without a word. The proof of M7.9 will report such a change.
- **`mig test` proves a project with phases as before**: one run without a phase from each baseline. The proof of the two passes is M7.9.

## Tests

- **The script on PGlite**, 31 tests: the parts of each phase and their order; a failed part; the state after each phase and after a kill in the middle of each; every rule of `start` and `finish`; what the release before reads; the take-back through the runner; the first check per phase; the objects in the two phases.
- **On a real server**, 2 tests: two Java runners in the same phase at the same time, in `start` and in `finish`, with each part once; and a second session that reads and writes three tables all through a `start` run, with no statement waiting as long as the lock limit of a part. They ran here against PostgreSQL 14 with the version check of the stage left out, and passed; the workflow runs them on PostgreSQL 18.
- **The contract:** cases 53 to 59 for the format 2 and the attribute `veto`; both runners pass them. Case 19, the unknown format, names the format 3 now.
- **Java:** 162 tests; lines 96 %, branches 95 %; mutation score 98 %, 244 of 250.
- **Deliberate breaks:** `tools/break-series/breaks/m7-8-phases.json`. Of 52 breaks 47 were noticed at first. The five others:
  - Two were no gaps of the tests. The script asked in three places whether anything of the phase is left; a part that ran and an object that is up to date are left alone anyway, so the question is asked only where the state is written, and the other places are gone. And a comment never counts for the checksum of an object, so the marker of a trigger cannot change it.
  - Three were gaps: a database whose last run without phases failed must not count as finished; the first check of a `finish` that goes on after its mark must send the script, although the fingerprint is already that of the script; and the word `veto` inside a label is no attribute. Each has a test now, the last as case 59 of the contract.
  - The file has 50 breaks now, and all are noticed.
