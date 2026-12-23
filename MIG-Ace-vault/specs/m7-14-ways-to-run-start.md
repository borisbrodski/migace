---
type: spec
status: done
milestone: M7.14
---

# M7.14 Ways to run `start` in a cluster

## Goal

A host chooses how the migration is started: by an init container in every pod, by hand, or by a Job. Each way is in the chart, tested on a cluster and documented. In each, a migration that fails leaves the older version able to start and to serve.

## Builds on

- [M7.10](m7-10-rolling-upgrades-in-a-cluster.md): the chart, the veto of `finish`, the tests on a cluster.
- [Answers after M7.5](../decisions/answers-after-m7-5.md), fourth round: the init container first, `start` by hand, the Job as an option; a failed migration with HA. **[decided]**

## Choices of this spec

Each is **[direction]**; names are provisional.

1. **One value of the chart** chooses the way, `migace.start`: `init-container` (the default), `manual`, `job`.
2. **Waiting without rights.** With `manual`, a pod of the new version has an init container that only waits: it runs the start check again and again until the database suits it, with a user of the database that may read the meta table and nothing else. So a new pod is not ready before somebody ran `start`, and does not restart in a loop.
3. **`finish` does not change:** it is always the deliberate call of M7.10.

## Acceptance criteria

- **M7.14-AC-01** `init-container`: every pod of the application has an init container with the runner and `--phase start`, with the access that may change the schema. The container of the application has an access of its own in the values, which can be one with fewer rights. Without HA the init container runs the whole script.
- **M7.14-AC-02** `manual`: no object of the chart has an access that may change the schema. The init container waits as in choice 2; the runner has `--wait` for it, with `--wait-timeout`, default none, and prints one line when it starts to wait and one for each change of the state it sees.
- **M7.14-AC-03** The guide for `manual` gives the commands a host runs, for `start` and for `finish`: as a pod started by hand in the cluster, and from a computer outside it with the JAR, the script and a connection. Neither has a time limit. The runner prints the progress of a long part.
- **M7.14-AC-04** `job`: as built in M7.10; the pods have no init container that migrates.
- **M7.14-AC-05** On a cluster, for each of the three ways: the rolling upgrade of the sample with three replicas, a client that reads and writes through the whole upgrade and sees no error, and `start` done once.
- **M7.14-AC-06** On a cluster, for each way: `start` of the second release fails in a part in the middle. The pods of the first release go on serving without an error; one of them is deleted and its replacement becomes ready; a pod of the second release does not become ready and its log names the snippet and the part. After the cause is removed, `start` goes on at that part and the rollout ends.
- **M7.14-AC-07** The same without a cluster, in the server stage: after a failed `start`, the check of each release of the range passes, and that of the new release refuses with the snippet and the part.
- **M7.14-AC-08** The check of the setup at `start` (M7.10-AC-07) knows the way: with `init-container` it runs in a pod of the application and finds its own workload.

A failed `finish`, and an empty database, from the owner's answers of 23 December:

- **M7.14-AC-09** On a cluster and in the server stage: `finish` of the second release fails in a part in the middle. The pods of the second release go on serving without an error; one of them is deleted and its replacement becomes ready. After the cause is removed, `finish` goes on at that part. A pod of the first release stays refused from the mark `finishing` on, because `finish` may already have removed what it needs; the guide says so.
- **M7.14-AC-10** The install into an empty database (no ledger and no objects, built with M4.6) is controlled by a parameter of the run, `migace.install`, which the runners take as `--install`. **[decided]** that there is a parameter; its values and default are **[direction]**: without it, a run on an empty database changes nothing and stops with a message that names the database, says that it is empty, and names the parameter; with it, the run installs. A database with a ledger ignores the parameter. The reason for this default: an upgrade that is pointed at a wrong, empty database must not quietly build a new schema that the application then starts on without its data.
- **M7.14-AC-11** The Java API has the same: `migrateIfRequired()` and `migrateStart()` do not install unless the caller allowed it, with `.installIfEmpty()` on the builder. The start check on an empty database says that the database is empty and how an install is allowed.
- **M7.14-AC-12** The chart passes `--install` on `helm install` and not on `helm upgrade`, and a value can force either. The samples and the tests that install say so explicitly.
- **M7.14-AC-13** The proof of `mig test` installs as before; this parameter is for runs on a database of a user.

## Scenarios for the owner

The owner decides the open choices of the chart (question 118) after seeing them in action, and wants two kinds of operation supported: an automated one for a simple cluster, and one where a host does every step by hand. **[decided]**

- **M7.14-AC-14** The chart has two ready sets of values, provisionally `values-automated.yaml` (the init container migrates, `finish` is one command, the veto of the cluster is on) and `values-manual.yaml` (no container may change the schema, the pods wait, a host runs `start` and `finish`). Both run the upgrade of the sample on a cluster in the tests.
- **M7.14-AC-15** A report for the owner in the journal, made from real runs on the cluster, not from memory. For each scenario it has the commands a host types and the output as it was printed, shortened only where it repeats. The scenarios: a first install; an upgrade that goes well; `start` fails in the middle; `finish` is called too early and is refused; `finish` fails in the middle; an old pod starts after `finish`; the application is removed again and what is left in the namespace. Each scenario once with the automated and once with the manual set, and the first install and the removal also with the Job.
- **M7.14-AC-16** For each open point of question 118 the report shows the ways side by side in that output: the refused `finish` with fingerprints and with the names of releases; the first install with and without the check of the setup; what stays after `helm uninstall` and the command that removes it. It ends with what the coder would choose and why, and changes nothing of these points before the owner answered.
- **M7.14-AC-17** The report says for every step whether a person had to know something that no message and no page told them.

## What to write down

How long a pod of the new version waits in each way, and what a host sees while it waits.
