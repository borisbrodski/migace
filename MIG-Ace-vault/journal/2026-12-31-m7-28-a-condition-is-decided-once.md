---
type: journal
date: 2026-12-31
---

# M7.28, part four: a condition is decided once

By the coder. Spec: [M7.28](../specs/m7-28-the-second-test-round.md), AC-08 to AC-10. The owner decided question 170 on 30 December: a script decides a condition once for a database.

## What is built

- **AC-08.** Before a part with a `when` is decided, the script looks at the last try of the part. If that try left the part out, and the run that made it had the fingerprint of this script, the part stays left out: `…, part …: left out by its condition, decided on 2026-12-30`, and nothing is recorded (`migace_begin` in `databases/postgresql/src/script.ts`). The fingerprint is in the row of every run since ledger format 4. A script with another fingerprint finds the decision of another script and asks again, as before. A part whose last try failed or did not end is not left out by an older decision.
- **A dry run** says the same line, with the phase behind it in a script with phases, and counts the part among what is done: the last line is "nothing is left to run". `status` of the Java runner lists such parts behind the parts that are left, with the day, and with the command that asks again; its JSON has the state `left out` with `decided`.
- **AC-09.** The run parameter `decide_again=yes` lets the script skip that look: every condition of a part that has not run is asked, and a part whose condition has become true runs. A value that is neither `yes` nor `no` stops the run. Both runners send the script with it also to a database that holds its fingerprint; that is rule 5 of the client contract, with case 86. The Java runner has `--decide-again` as an option of the program and of `migrate`, `start` and `finish`; the library has `migrateDecidingAgain()`, and `migrateIfRequired()`, `migrateStart()` and `migrateFinish()` never set the parameter. The chart has no value for it, and a test holds that.
- **In a project with rolling upgrades** the parameter changes nothing about the phases: a run of a phase leaves the parts of the other phase out before it looks at a decision.
- **AC-10.** `migql/test/server/psql.test.ts`, the group "A part that a run left out, and whose condition has become true since", on a real server: without the option a dry run, the reference runner, `psql` and the Java runner say the same line and run nothing; with the option the dry run says "would run", and each of the three runs the part. The tester's play is in `tests/field/`, which the coder does not read; this test is the coder's own.

## The second run of the proof asks again

`mig test` runs every script a second time and fails when that run does something: a script must be repeatable. A snippet whose part is left out because a later snippet of the same script makes its condition true was found that way. With the decision of AC-08 a plain second run would find nothing, and the part would run only with the next release, on real databases. So the second run of the proof has `decide_again` (`secondRun` in `databases/postgresql/src/proof.ts`). The whole slow stage found this: the test "A second run that does something" of `cli/test/test-command.slow.test.ts` failed until then.

## What changed for tests of before

Three tests ran the same script twice on a database that had changed in between, and expected the part to run the second time. Two of them now show the decision; the third, about a condition on the history, gives its second run `decide_again`.

## M4.1-AC-30 and the page

The criterion says the new rule and names the day of the change. The page [Conditions](https://migace.openbrod.org/docs/conditions/) has the section "A condition is decided once" in place of "Skipped is checked again". The page of the host for a command line has "A step that was not needed"; the page for `psql`, the page of running migrations and the README of the Java runner name the parameter.

## Tests

- `migql/test/script/behaviour.test.ts`, the group "Conditions": the decision, another fingerprint, the parameter, its values, a part that failed behind a decision.
- `migql/test/script/dry-run.test.ts`, the group "A dry run on a database where a run of the same script left a part out".
- Contract case 86, which both runners pass. `MainTest`, `MainCommandsTest`, `StartMigrationTest` of the Java runner.
- Deliberate breaks: `tools/break-series/breaks/m7-28-a-condition-is-decided-once.json`, nineteen, all noticed. Two were not noticed at first, and each showed a test that was missing: a part of several steps that was left out must stay left out with all its steps, and the library object must migrate plainly again after `migrateDecidingAgain()`. Six entries of older lists had lost their text by the new parameter and are repaired.
