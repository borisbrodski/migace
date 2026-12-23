---
type: spec
status: open
milestone: M7.13
---

# M7.13 Switching rolling upgrades on and off

## Goal

A team can switch rolling upgrades on in a project that exists, and off again, by following a manual that was tried step by step.

## Builds on

- [Answers after M7.5](../decisions/answers-after-m7-5.md): it is not one command and done; it is tried, what goes wrong is written down, and a manual is made; the projects to try it on. **[decided]**
- Question 119: the commands `mig ha enable` and `mig ha disable` are a proposal, not a decision.

## How to work

First the trial, by hand, with the commands that exist. Then the journal. Then the manual. The commands of question 119 are built only after the owner has read the journal: write what a command would have saved in each trial, and stop there.

## Acceptance criteria

- **M7.13-AC-01** Three test projects in `tests/`, made by a script from the bookshop so that they can be made again: an empty project with `schema/` and no snippet; a busy project with a moved baseline, snippets in `archive/`, active snippets, and at least three releases after the baseline, of which the HA baseline will be the second; and the bookshop as it is, whose older snippets fail a walk from its first releases.
- **M7.13-AC-02** For each: switch on (`ha.enabled`, `name`, the status of every release, the HA baseline), run `mig test`, make one more release with a rename, run its `start` and `finish` on a real PostgreSQL with rows. The journal has every step, every message that did not help, and every place where a person had to know something that no message said.
- **M7.13-AC-03** Switch off again in the busy project, once with every database finished and once with a database that is started and not finished. `phase: finish` without `ha.enabled` is read and means nothing, with one note for a run, where it is an error today (M7.8, choice 1). The run of the second case stops and says that `finish` must run first.
- **M7.13-AC-04** Every message that the journal marks as not helping is corrected, each with a test.
- **M7.13-AC-05** The manual is a page of the website, in two parts, on and off, as numbered steps with the commands and what they print. An acceptance test runs the commands of the page on the busy project, so that the page cannot go stale.
- **M7.13-AC-06** The journal ends with the list for the owner: which steps a command should take over, and what it would ask.
