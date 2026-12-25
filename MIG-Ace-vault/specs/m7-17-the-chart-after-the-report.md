---
type: spec
status: open
milestone: M7.17
---

# M7.17 The chart after the report

## Goal

The three choices of the chart that the owner decided on 24 December, after the report of M7.14, are built. **[decided]**, see [Answers after M7.5](../decisions/answers-after-m7-5.md).

## Acceptance criteria

- **M7.17-AC-01** The fingerprint file of the script names the release behind every fingerprint of its compatible list, and its own release where the build knows one (a new format of the file, and its schema). The message of a refused `finish` and of a refused `start`, and the list of pods of the check of the cluster, print `1.0.0 (s1:47522366…)` where a name is known, and the fingerprint alone where it is not: a build between two releases, a pod of an unknown build. Never the name alone.
- **M7.17-AC-02** In the way `job`, the chart leaves `--strict-setup` out on `helm install`, and a value can force it. The first install with `migace.strictSetup: true` passes in all three ways on a cluster.
- **M7.17-AC-03** In the ways `init-container` and `manual`, the ServiceAccount, the Role and the RoleBinding are ordinary objects of the release, and `helm uninstall` leaves nothing of the chart. With `job` they stay hooks, and the page keeps the command that removes them. Scenario 7 of the tests on a cluster lists what is left in each way.
- **M7.17-AC-04** The report in the journal of M7.14 gets the three blocks again, from a real run.

## `mig ha enable`

Decided by the owner on 24 December, after the trial of [M7.13](m7-13-switching-rolling-upgrades-on-and-off.md): the command is built, it asks before it writes, and `mig ha disable` is not built. **[decided]** The steps are those of the list "For the owner" in the journal of M7.13; names of options are provisional.

- **M7.17-AC-05** `mig ha enable` in a project without `ha.enabled`. It says first what stands in the way: no baseline of the dumps, so no walk; a release file of the form before. Then it asks for the name of the setup, and for every release file without a status whether instances of that release can still be running. Without a terminal: `--name <name> --relevant <release>,<release>`, and every other release gets `false`; without `--relevant` it stops and says so.
- **M7.17-AC-06** It proposes the oldest relevant release as the HA baseline, builds and runs the walks for it without writing anything, and when a snippet stops them, proposes the next relevant release with which they pass, with the snippet and the reason for each release it had to leave behind.
- **M7.17-AC-07** Before any file changes it prints the whole plan: the lines for `migace.yaml`, the status for each release file, the HA baseline, the relevant releases it leaves behind, and the triggers of `schema/` that a person has to read. It writes only after a yes; without a terminal only with `--yes`. `--dry-run` prints the plan and ends. Either every file is written or none.
- **M7.17-AC-08** After writing it runs the proof and ends with the steps that no command can take: check that every database holds the fingerprint of a release, and the link to the manual.
- **M7.17-AC-09** In a project that has `ha.enabled` already it changes nothing and says how to set a status or the HA baseline.
- **M7.17-AC-10** The acceptance test of the manual runs the command on the three projects of `tests/switching/`, and the manual gets the command as its first way, with the steps by hand kept behind it. The part "switching off" stays by hand.

## The rename in two phases, from question 129

Decided by the owner on 25 December. **[decided]**

- **M7.17-AC-11** A rename with `ha.enabled` of a column that a check constraint or an index on an expression uses is refused at its first step, like the columns of question 129 (a). The message names the constraint or the index and says how the author does it by hand: a part that adds the constraint or the index for the new column, written by the author, then the rename, which takes what exists already. No text of a constraint or an expression is changed by replacing a name. A check constraint that uses the column alone in a plain comparison is not an exception.
- **M7.17-AC-12** A unique constraint with an option that the copy does not keep (`deferrable`, `nulls not distinct`) is copied as a plain `unique`, and the build warns with the constraint and the option that is lost.
- **M7.17-AC-13** The guide for rolling upgrades says, in the part on a rename: which columns it refuses and what to do; that the default of the old column moves at `finish`, with the corner of question 129 (b); that the new column wins; and that the triggers of the table fire for every row of the copy, with the example of a trigger that records changes.
- **M7.17-AC-14** From question 130, decided by the owner on 25 December: the phase `start` of a rename with `ha.enabled` works in this order: the new column; the trigger that keeps both the same; the indexes and the unique constraints on the new column, while it is empty; the copy in portions; the mandatory rule. A test of the server stage measures the time in which a write of the older version waits, on a table of a million rows, before and after, and the journal has both numbers.
- **M7.17-AC-15** From question 130, the owner's word of 25 December: with `ha.enabled`, an index is built without blocking writes, by MIG-Ace itself. **[decided]** as the aim; the way is **[direction]**. Find out first, and write to the journal: can a script hold a statement that the runners send outside a transaction, with the contract as it is; if not, what the smallest change of the contract is. No runner is released, so the change is made now. Then build:
  - The indexes and unique constraints of the new column of a rename are taken at the build from `schema/`, and written into the script as statements of their own: `create index concurrently if not exists`, and for a unique constraint the constraint from that index. Nothing about them is found out at run time.
  - Every index that a part of the phase `start` creates is built the same way, whether a rename asked for it or an action of the author.
  - A try that failed leaves an index that is not valid; the next run drops it and builds again. A test of the server stage breaks a build in the middle and runs again.
  - Without `ha.enabled` nothing changes: the script is byte for byte what it was.
  - A test of the server stage on a table of a million rows: while the index is built, a second session writes rows and never waits longer than the lock limit of a part. The journal has the times next to those of M7.17-AC-14.
  - The proof of `mig test` runs these statements too; PGlite has one session, so what it shows is that they run, not that nothing waits. The journal says so.
- **M7.17-AC-16** Decided by the owner on 25 December: with `ha.enabled`, the editor tells the author where MIG-Ace makes something else than the part says. At a `column-rename`, at a `drop column` and at a statement that creates an index in a `start` part, a hint of the kind "information" says in one or two sentences what is generated instead (the steps of the two phases; the index built with `concurrently`, outside a transaction) and why, with a link to the page of the documentation. `mig compile` prints the same once for a part, as a note. The texts are in one place and the page has the same words.

