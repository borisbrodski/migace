---
type: journal
date: 2026-12-31
---

# M7.35 A condition that asks for a column which is gone

By the coder. Spec: [M7.35](../specs/m7-35-two-versions-of-a-hibernate-application.md), part two, AC-05 and AC-06. The note before this one: [The values that the older version writes between the phases](2026-12-31-m7-35-values-between-the-phases.md). **Both are built.**

## AC-05 The rule of the script

`migace_begin` in `databases/postgresql/src/script.ts` reads the last try of a part with a condition before it decides, whatever the run is. Where that try is `skipped`, an earlier script left the part out by its condition, and the new function `migace_gone` asks the conditions of the part once, each in a block of its own. A condition that PostgreSQL refuses with `42703` or `42P01` before any that is untrue counts as not true:

- the part is recorded as `skipped`, with `when asks for something that is gone (column "stock" does not exist): <the condition>` as its message, and the log has the same;
- the run says `<snippet>, part <part>: left out as before: its condition asks for something that is gone (…): <the condition>`;
- a dry run says `would be left out as before: its condition …`, records nothing, and counts no part that would run. `status` of the Java runner reads the line by its first words, `would be left out`, as it reads the one of a condition that is not true.

The next run of the same script finds its own decision and says `left out by its condition, decided on <day>`, as before.

**What stays an error.** A part without a try in the ledger, which no script has decided: the error of PostgreSQL stops the run, so that a typing mistake is seen. Every other error of a condition, such as a division by zero, for every part. And a part whose last try failed or did not end: its last try counts, not an older decision.

**A dry run asks only as long as no part before it would run.** Behind such a part the database would be another one, and the line is `would be tried`, as for every condition.

**The run with `decide_again`** is judged the same way: it asks, PostgreSQL cannot answer, and the part stays left out.

## AC-06 The proof and the build

**The proof needed no change of its own.** Its second run asks every condition again with `decide_again`, and a walk and an upgrade from a release run a script with another fingerprint: both come to `migace_begin`, and the part is recorded as `skipped`, which the second run does not count as "did something". `cli/test/condition-on-what-goes.slow.test.ts` plays the three releases of the finding with `mig release` and `mig test`.

**The note of `mig compile`.** `conditionsOnWhatGoes` in `migql/generators/postgresql/condition-on-what-goes.ts` looks, for each part with a condition in a snippet that a release has, at every part behind it: a step that drops a table which the condition names, or that drops a column which the condition names together with its table. The first such part is named in a note at the part with the condition. The names are found by their words in the SQL of the condition, without its texts: a question about the schema (`column book.stock exists`) names the column in a text, can always be asked, and gets no note. A column that only gets another type gets none either.

**What the note cannot see.** It reads words, not the meaning of a statement. A condition that names a table by an alias, or a column of the same name in a second table that the condition also names, can give a note that is not needed; a drop in native SQL, which the plan does not know as a drop, gives none. The note changes nothing in a run: the rule of AC-05 is in the script and asks PostgreSQL.

## The pages

*Conditions* has the section "When a later release takes the column away", with the line of the run, the two errors that count, and the note of the build. *Moving columns to another table* names the case among the things to keep in mind. `tools/website/condition-on-what-is-gone.test.ts` holds the words of the line against the script.

## Tests and breaks

- `migql/test/script/behaviour.test.ts`, "Conditions that ask for a column or a table which is gone": five tests.
- `migql/test/plan/condition-on-what-goes.test.ts`: six tests of the note.
- `cli/test/condition-on-what-goes.slow.test.ts`: the proof and `mig compile` after three releases.
- `tools/break-series/breaks/m7-35-a-condition-on-what-is-gone.json`; four entries of `m7-28-a-condition-is-decided-once.json` follow the changed line.
