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
