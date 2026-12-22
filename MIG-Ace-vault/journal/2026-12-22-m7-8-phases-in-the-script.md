---
type: journal
date: 2026-12-22
milestones: [M7.8]
---

# M7.8 Phases in the script, first part

The spec [M7.8](../specs/m7-8-phases-in-the-script.md) is started. This note is for the part that is built; the milestone is open.

## What is built

| Criterion | What | Place |
|---|---|---|
| Choice 1 | The setting `ha.enabled`, a project setting, default `false`. A part of the phase `finish` in a project without it is an error of the build that names the setting | `cli/src/settings.ts`; `inPhase` in `migql/generators/postgresql/plan.ts`; the option `ha` of the compiler |
| M7.8-AC-01 | A part takes `phase: start` and `phase: finish`. Another value is an error with both values | `PhaseEntry` in `migql/grammar/migql.langium`; the YAML schema and the completion follow |
| M7.8-AC-02, choice 3 | Inside a snippet the start parts come first: a start part after a finish part is an error at the start part that names both | `checkStartPartsComeFirst` in `migql/src/validation/migql-validator.ts` |
| Choice 2 | The phase counts for the checksum when it is written. Rule v1 of the checksum counts every key of a part that is not on its list of keys without content, so nothing had to change; a test shows it | `migql/test/plan/plan.test.ts` |
| The plan | A part of the phase `finish` has `phase: 'finish'` in the plan. A start part has no key, so the plan and the script of a project without phases are what they were | `PlanPart` in `core/src/plan/plan.ts` |

`start` is a new keyword of the language. It can be a name without quotes, as `finish` can: a column `start` in a statement reads as before, and its checksum is the same. The list of keywords in the vault has it.

## What is open

Everything that a run does with a phase: the parameter `migace.phase`, the state of the phases in the meta table and the rules of `start` and `finish` (M7.8-AC-03 to AC-08), the first check and the start check with phases (AC-09 to AC-12), views, functions and triggers in the two phases (choice 4), the compatible fingerprints (choice 5), `--phase` and the calls of the Java runner, and the tests on a real server (AC-13, AC-14).

One point to decide before the script is written: M9.2 lets the script write `running` into the meta table under the key `run` while it runs, and the start check of M9.2 refuses a database in that state. During a run of the phase `start` the older instances of the application must keep passing their check. So a `start` run of a project with `ha.enabled` cannot use that key as an `all` run does. The plan is to leave the key as it is during `start` and to keep the state of the phases under a key of its own, as M7.8-AC-05 says; AC-11 then holds for the check of M9.2 as it is published. This is a note of the plan, not yet built.
