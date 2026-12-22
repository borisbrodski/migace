---
type: spec
status: done
milestone: M7.10
---

# M7.10 Rolling upgrades in a cluster

## Goal

A project deploys with a chart that MIG-Ace gives it. `start` runs before the rollout, `finish` runs when an operator says so, and `finish` refuses while the cluster still shows an older or unmarked pod. It works under the default rules of OpenShift.

## Builds on

- [M7.8](m7-8-phases-in-the-script.md), [M9.2](m9-2-start-check-for-java.md), [M9.4](m9-4-staging-and-sample-projects.md): the sample application is the one of M9.4.
- [Upgrade phases](../architecture/upgrade-phases.md), the section "In a cluster".
- [Answers after M7.5](../decisions/answers-after-m7-5.md): Kubernetes is asked, never the database; no heartbeat; `finish` is a deliberate call with the veto of the cluster on by default; pods of other setups do not count; OpenShift; `npm run test:cluster` on the hardware of a developer. **[decided]**

## Choices of this spec

Each is **[direction]**; names are provisional.

1. **Where it lives:** `clients/kubernetes/`, with the chart, the plain YAML and the tests of the cluster.
2. **The runner asks the cluster with plain HTTPS of Java,** the token and the certificate of its service account, no library. It only reads.
3. **The marks:** the label `migace.openbrod.org/setup` and the annotation `migace.openbrod.org/fingerprint` on the pod template; the environment variables `MIGACE_SETUP` and `MIGACE_FINGERPRINT` from them by the downward API. The name of the setup is the new setting `name` of `migace.yaml`, and it is in the JSON file of the script.
4. **Secrets.** The access to a cluster of a developer is a kubeconfig that the developer places; its path comes from `KUBECONFIG`. No test prints it, and nothing of it is committed.

## Acceptance criteria

The application proves its own marks:

- **M7.10-AC-01** In a cluster (`KUBERNETES_SERVICE_HOST` is set) and with the JSON file of a project with `ha.enabled`, `MigAceCheck.verify()` throws when `MIGACE_SETUP` or `MIGACE_FINGERPRINT` is missing, when the setup has another name, or when the fingerprint is not the one of the JSON file. Each message names the variable and the helper of the chart. Outside a cluster and without `ha.enabled` nothing changes.

The veto of `finish`:

- **M7.10-AC-02** `--phase finish` in a cluster, after the mark `finishing` (the hook of M7.8-AC-12): the runner reads the deployments, stateful sets and pods with the label of its setup in its namespace, and in the namespaces of `--namespaces`.
- **M7.10-AC-03** It goes on only when every such workload is rolled out completely and every such pod that has not ended carries the fingerprint of the script. Pending, not ready and terminating pods count.
- **M7.10-AC-04** It stops, takes the mark back and ends with an error for: a pod with another fingerprint; a pod without the annotation; no workload with the label at all; an answer it cannot read; a missing right; an API it cannot reach. The message lists the pods with their fingerprints, the oldest release first where the release is known, and for a missing right the Role that grants it.
- **M7.10-AC-05** Pods without the label of the setup and pods with the label of another setup do not count, also when they carry a fingerprint.
- **M7.10-AC-06** `--no-cluster-check` switches the veto off and the run says so in its first line. Outside a cluster there is no veto, and the run says that nobody checked for older instances.
- **M7.10-AC-07** `--phase start` in a cluster makes the same reads as a check of the setup and reports what `finish` would refuse for a reason of the setup (no right, no workload, a template without the marks) as a warning; `--strict-setup` makes it an error.
- **M7.10-AC-08** Unit tests cover the reading with recorded answers of the API, including a list in several pages and each error. They are in the fast stage and need no cluster.

What a project gets:

- **M7.10-AC-09** A Helm library chart: the Job of `start` as a `pre-install` and `pre-upgrade` hook; the Job of `finish`, off by default and started by a value or by `kubectl create job --from`; a ServiceAccount, a Role with `get` and `list` on pods, deployments and stateful sets, a RoleBinding; a helper that writes the label, the annotation and the two variables into a pod template. The same as plain YAML with a short guide. No right for the whole cluster.
- **M7.10-AC-10** Every pod of the chart runs with any user id, without root, without a capability, with a read-only root file system and `/tmp` as the only place to write, and passes the `restricted` level of pod security. The namespace of the tests enforces that level.
- **M7.10-AC-11** The guide has one page for Kubernetes and one for OpenShift, and says what the veto does not see: instances outside the namespaces it was given.

Tests on a cluster, `npm run test:cluster`:

- **M7.10-AC-12** The command reads `KUBECONFIG`, stops with a clear message without it, works in a namespace of its own that it creates and removes, and is not part of any other stage nor of the workflow. PostgreSQL in the cluster is the official image. The README of `clients/kubernetes/` says how to run it on kind and on k3s.
- **M7.10-AC-13** A rolling upgrade of the sample from one release to the next with three replicas: `start` runs once though three pods ask for it; old and new pods serve requests at the same time; a client that reads and writes through the whole upgrade sees no error.
- **M7.10-AC-14** `finish` while one old pod is left is refused and names the pod; the old pod still passes its check afterwards. `finish` after the rollout runs.
- **M7.10-AC-15** After `finish`, a pod of the old release that is started does not become ready, and its log names the two fingerprints.
- **M7.10-AC-16** A deployment with the label of another setup and an old fingerprint in the same namespace does not stop `finish`. A deployment with the label of the setup and without the annotation does.
- **M7.10-AC-17** The Job of `finish` without its Role fails with the message of M7.10-AC-04.
- **M7.10-AC-18** A pod of the application without the two variables does not start (M7.10-AC-01).

## What to write down

Which clusters the tests ran on, with their versions, in the journal. What differed on OpenShift, if a developer has one; until then the page for OpenShift says that it was tested against the same limits on Kubernetes and not on OpenShift itself.
