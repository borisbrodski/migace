---
type: spec
status: open
milestone: M7.18
---

# M7.18 A release with a mistake

## Goal

A release shipped a part that fails on some data or some configuration. The team repairs it in a later release. Every kind of installation then gets the right upgrade, the proof shows it before the repair ships, and a set of scenarios proves it on a real PostgreSQL. A new scenario is a new file, not new code.

## Builds on

- [Answers after M7.5](../decisions/answers-after-m7-5.md), fifth round, the row "137 A release with a mistake". **[decided]**
- The guard of released snippets with `changed: <reason>` ([M7.1](m7-1-release-files.md)), `retired` parts, conditions with `when`, the release files with their snippets ([M7.11](m7-11-releases-keep-what-they-shipped.md)), the phases ([M7.8](m7-8-phases-in-the-script.md)) and the walks ([M7.9](m7-9-proof-of-rolling-upgrades.md), [M7.12](m7-12-the-new-version-before-finish.md)).

## The installations

R is the release with the mistake, F the release with the repair.

| Installation | What it is | What it gets **[decided]** |
|---|---|---|
| never there | at a release before R | the rolling upgrade to F, smoothly |
| lucky | upgraded to R, and the part did not fail on its rows | the rolling upgrade to F, as expected |
| broken | the upgrade to R failed at the part; the instances of the release before go on serving | the rolling upgrade to F is refused; with the application stopped, a full run of the script of F brings it to F |

Without rolling upgrades the three exist as well: every upgrade is a full run, and each must end at `schema/`.

## How to work

First write the scenarios and run them against the tool as it is. The journal gets the table of what passes and what does not, before anything is corrected. Then correct, one scenario at a time. Where the right behaviour is a choice that this spec does not make, ask.

## Choices of this spec

Each is **[direction]**.

1. **A scenario is data.** A folder under `tests/mistakes/scenarios/<name>/` with one file that says: the project (made from the bookshop by steps, as `tests/switching/make.mjs` does it), the part with the mistake, the rows that make it fail, the repair, the installations to play, and for each what is expected. One runner plays every folder. A scenario without an expectation for an installation fails, so that nothing is left out without a word.
2. **The proof plays the broken installation by itself.** For every part of a release that the working tree changed or retired, `mig test` makes one more upgrade: from a database as that release left it up to the part before, with the part recorded as failed, a full run of the script of the working tree, compared with `schema/`. The author declares nothing.
3. **Rows that show the mistake** belong to the repair: to the test data of the changed part or of the new snippet. They do not go into an older snippet or into the baseline, where they would make the state of R impossible to build. When the state of a relevant release cannot be built from its release file on the baseline, the message says this, and says where such rows belong.
4. **A broken installation is known by its ledger:** a part of the script that the ledger records as failed, or a run of a phase that did not end, for another script than this one.

## Acceptance criteria

The scenarios:

- **M7.18-AC-01** The runner and the form of a scenario of choice 1, with a page in `tests/mistakes/README.md` that shows how to add one in ten minutes. The scenarios run on a real PostgreSQL in the server stage; the part of each that needs no server (the proof of `mig test`) runs in the slow stage.
- **M7.18-AC-02** Kinds of mistake, each at least once: a mandatory rule on a column with empty values; a unique constraint on rows that repeat; a check constraint that rows break; a foreign key without its row; a change of a type that a value does not fit; a data part that divides by zero or casts a text that is no number; `expect-rows` with a bound that the real number breaks; a part that needs a right or an object that this installation lacks (the configuration, not the data); a part that waits for a lock longer than its limit.
- **M7.18-AC-03** Places of the mistake, each at least once: the first part of a snippet; a part in the middle, so that earlier parts of the same snippet ran; a part of the phase `start`; a part of the phase `finish`; a part of a snippet in a project without rolling upgrades.
- **M7.18-AC-04** Kinds of repair, each at least once: the part is edited, with `changed: <reason>`; the part is retired and a new part does it right; a new snippet repairs the rows first, under a `when` condition that is true only where the mistake can happen, and the edited part follows; the repair comes two releases later, with a release in between that did not know of the mistake.
- **M7.18-AC-05** Installations, for each scenario where they make sense: never there; lucky; broken; broken and then repaired by hand by an administrator, who corrected the rows and ran the script of R again, so that the part is recorded as done with its old text; one that skips R and comes from two releases before.
- **M7.18-AC-06** For each played installation the scenario checks: what the phase `start` of F does (runs, or is refused with the message of M7.18-AC-09); that instances of the release before go on serving while it is refused; what a full run does; that the result equals an installed database of F; and the rows that the scenario names.

The behaviour:

- **M7.18-AC-07** Never there and lucky: with `ha.enabled`, `mig test` proves the walks from the releases before R and from R, and the rolling upgrade runs on the server. A part that was edited is not run again on a database where it ran with its old text; the script says so in one line that names the part and the reason of `changed`.
- **M7.18-AC-08** The proof of choice 2: the extra upgrade for every changed or retired part of a release, named in the report as `broken at <snippet>, part <part>`. A repair that works on a new database and not on a broken one fails here.
- **M7.18-AC-09** Broken: the phase `start` of F is refused before its first part. The message names the part that failed and when, says that the instances that run now are not touched and go on, and says what to do: stop the application and run the script without a phase. The start check of an instance of the release before still passes. After the full run the database is finished at F and the next rolling upgrade is a normal one.
- **M7.18-AC-10** The message of choice 3, when the state of a relevant release cannot be built. The project can still be proven: the walks from the other releases run, and this one is reported as not proven with its reason, and fails `mig test` only while the release is `ha-relevant: true` and no changed or retired part explains it. With such a part, the extra upgrade of M7.18-AC-08 stands in for it, and the report says so.
- **M7.18-AC-11** The guide gets a page for developers, "A release shipped a mistake", with the three installations, the kinds of repair and where the rows go, and a page for hosts, "An upgrade failed", with what they see, that the old version goes on, and the two steps of the later upgrade. The commands of both pages are run by the scenarios.

## What to write down

The table of the first run against the tool as it was. Every scenario that showed a behaviour nobody had decided, as a question.
