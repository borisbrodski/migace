---
type: journal
date: 2026-12-22
milestones: [M7.10]
---

# M7.10 Rolling upgrades in a cluster

The spec [M7.10](../specs/m7-10-rolling-upgrades-in-a-cluster.md) is built. Its tests on a cluster ran on a Kubernetes in Docker, as the owner decided on 22 December: "Lets build a test kubernetes setup using docker with complete cleanup after test is finished." The section "The runs on a cluster" says what they found.

## Where the code is

| Part | Place |
|---|---|
| The setting `name`, and the key `name` of the fingerprint file | `cli/src/settings.ts`, `cli/src/compile-command.ts`, `clients/contract/fingerprint-file.schema.json` |
| The application proves the marks of its pod | `MigAceCheck.proveTheMarks`, `FingerprintFile` in `clients/java/src/startCheck/` |
| The reading of the cluster and its judgement | `ClusterCheck` in `clients/java/src/main/` |
| The access: HTTPS with the token and the certificate of the service account | `ClusterAccess`, behind the interface `ClusterApi` |
| A small reader of JSON | `Json` |
| The veto of `finish`, the look at the setup of `start`, the three options | `Main` |
| The Helm library chart | `clients/kubernetes/chart/migace/` |
| The example chart of the bookshop, which the tests render | `clients/kubernetes/example/bookshop/` |
| The plain YAML, and what writes it | `clients/kubernetes/plain/`, `tools/kubernetes/render.mjs` |

## How it works

- **The marks.** The pod template of every workload that uses the schema has the label `migace.openbrod.org/setup` with the `name` of `migace.yaml`, and the annotation `migace.openbrod.org/fingerprint`. The downward API hands both to the container as `MIGACE_SETUP` and `MIGACE_FINGERPRINT`.
- **A pod proves its marks** (AC-01). `MigAceCheck.verify()` looks at them before it asks the database: in a cluster (`KUBERNETES_SERVICE_HOST` is set) and with a fingerprint file that has the list `compatible`, which is the sign of a script with phases. Outside a cluster, and for a script without phases, nothing is asked.
- **What the runner reads** (AC-02). Per namespace three lists: all deployments, all stateful sets, and the pods with the label of the setup. A workload counts when its *pod template* has the label; its own labels are not looked at, because the helpers write the template. Lists are read in pages of 500.
- **The judgement** (AC-03 to AC-05). Two kinds of findings. Of the setup: a missing right (HTTP 401 and 403, with the rules of the Role in the message), an answer that is no JSON or has no list, another status, a cluster that cannot be reached, no workload with the label, a pod template without the annotation. Of the rollout: a workload that is not rolled out completely, and pods that do not carry the fingerprint of the script. A pod that has ended, `Succeeded` or `Failed`, does not count; every other one does.
- **Rolled out completely.** A deployment: the cluster has seen its newest form (`observedGeneration`), and `updatedReplicas`, `availableReplicas` and `replicas` of the status all equal the wanted number, which is 1 when the spec names none. A stateful set: the same with `readyReplicas`, and one revision.
- **The order of the pods** in the message: by the place of their fingerprint in the list `compatible` of the fingerprint file, which is the releases of the range, the oldest first; then a fingerprint that the list does not have; then a pod without the annotation.
- **`finish`** (AC-04, AC-06). The program gives the runner a veto, the hook of M7.8. It is asked behind the mark `finishing`; with a refusal the runner sends the statement that takes the mark back and ends with the reason. Outside a cluster and with `--no-cluster-check` there is no veto, and the first line of the run says so.
- **`start`** (AC-07) makes the same reads before it sends anything, and prints the findings of the setup as warnings, or as errors with `--strict-setup`. Findings of the rollout are not printed: during `start` the older pods run, as they should.
- **A run without a phase** asks the cluster nothing: it is the upgrade with the application stopped.
- **The access** is `java.net.http` of Java 11, with a trust store that holds only the certificate of the cluster, the token as a bearer, and time limits of 10 and 30 seconds. It reads the files of the service account once.
- **The chart.** A library chart: `migace.resources` gives the ServiceAccount, the Role and the RoleBinding (also in every namespace of `migace.namespaces`), the Job of `start` as a `pre-install` and `pre-upgrade` hook, and for `finish` a CronJob that is suspended and scheduled for the 31st of February. With `migace.finish.run` there is also a Job as a `post-install` and `post-upgrade` hook.
- **The security of the pods** (AC-10): no user id, `runAsNonRoot`, the seccomp profile of the runtime, no capability, no privilege escalation, a read-only root file system, one `emptyDir` at `/tmp`.

## The tests on a cluster, and what was proven without one

- **`npm run test:cluster`** (AC-12) is `tests/cluster/`. Its setup reads `KUBECONFIG` and stops without it with one sentence; it checks that the file is there, that `kubectl`, `helm` and `docker` are, and that the cluster answers. Nothing of the file is read by the tests. No other stage and no workflow names the command; tests in `tools/kubernetes/cluster-stage.test.ts` hold that.
- **The tests themselves** (`rolling-upgrade.test.ts`, AC-13 to AC-18) build an image of each release of the sample, create a namespace that enforces the level `restricted`, start the official image of PostgreSQL there, install the first release with the chart, upgrade to the second while a pod reads and writes through the Service, and then go through the cases of `finish`. They were written before a cluster was there.
- **`npm run test:cluster:docker`** (`tools/cluster/`) builds the cluster for them: k3s 1.34.1 as one privileged container, with its API on a port of this computer and its kubeconfig in a temporary folder. The images of the tests go from Docker into its containerd. At the end, also after a failure and after a signal, it removes the container with its volumes, the images of the tests, the images it pulled that were not there before, and the temporary folder, which also holds the builds of the sample. No kubeconfig of the owner is read; the k3s of the owner was not used.

What was proven before a cluster was there, and still runs in `npm run test:samples`:

| What | Where | Result |
|---|---|---|
| The sample as a project with rolling upgrades: a name, `ha.enabled`, its release 1.0.0 written again as relevant, the HA baseline. Both releases build with Gradle, and the build of the second proves the walk from the first. | `tests/samples/rolling.test.ts`, in `npm run test:samples`, on every system | passes |
| The rolling upgrade of the sample on a real PostgreSQL, with the JARs: three runners ask for `start` at once and each part runs once; the first release serves through `start`; a pod of each release starts and both serve side by side; `finish`; then the first release does not start and names both fingerprints. | the same file, on Linux, as the other samples | passes |
| The application in the environment of a pod: without the two variables, and with the fingerprint of the other release, it does not start. | the same file, on Linux, as the other samples | passes |
| The image of the tests, by hand: the runner starts in it with a user id of 123456, a read-only root file system, `/tmp` as a tmpfs, no capability and no new privileges. | `docker run` once, images removed afterwards | it starts and goes as far as the connection to the database |

## The runs on a cluster

On 22 December 2026, on Linux, Docker 29.10, k3s `v1.34.1+k3s1`, Helm 4.3. Nine runs; the last one passes all seven tests in 3 minutes 20 seconds, and the whole command takes about ten minutes with the builds. Not run on OpenShift, and not on another Kubernetes.

What the runs found, in their order:

1. **A full disk.** Kubernetes counts free disk in percent and starts no pod below 10 %. The disk of the computer was 98 % full with 41 GB free. The cluster of the tests is started with limits of 1 %.
2. **`runAsNonRoot` and an image without a user.** Plain Kubernetes refuses the pod; OpenShift would give it a user id. The chart names no user id, on purpose. So the image must name one by its number, and the page for Kubernetes says so. The image of the tests has `USER 10001`.
3. **The Job of `start` failed its own closing check.** It migrated, and then the runner verified the schema as an application does, and that check asked for the marks of a pod, which a Job does not carry. The marks are a matter of an instance of the application. The runner as a program, with `--packed` and with `--check`, now says that it is none (`asAJob`), and an application that calls `migrateStart()` at its own start still proves its marks. Only a cluster could show this: no unit test had the program, a script with phases and the variables of a pod together.
4. **Writes of the old pods failed in the second after `start`** with HTTP 500 and `cached plan must not change result type`: question 121. The example chart has `autosave=conservative` in the address of the database, and the website explains it. This is the one finding that is about rolling upgrades themselves, and no comparison of schemas shows it.

After these, every case passed at once: `finish` refused for a pod of the first release and for a pod of the setup without a fingerprint, each named in the log of the Job; the mark taken back, so that a pod of the first release that restarts still gets ready; a pod of another setup that does not count; the Job without its RoleBinding, with the rules of the Role in its log; `finish` after the rollout; a pod of the first release after `finish`, which never gets ready and names both fingerprints; and a pod without the two variables.

Two things to know about the tests:

- The pods of the example wait ten seconds before they stop (`preStop`), so that the cluster takes them out of the Service first. It came in while the failed writes were hunted, and whether the test passes without it was not tried.
- AC-13 says that three pods ask for `start`. In the chart one Job asks; three runners at the same moment are tested on a real PostgreSQL in `tests/samples/rolling.test.ts`. Question 117.

## What differs from the spec, and what is open

Questions [117, 118 and 121](../questions/open-questions.md) are for the owner; 116, the cluster of the tests, is answered.

- **Who asks for `start`** (117). AC-13 says that three pods ask. In the chart the Job asks, once.

- **`kubectl create job --from` takes a CronJob only.** So the phase finish is there as a CronJob that never runs by itself. The spec speaks of a Job that is off by default.
- **The rights are hooks.** The Job of `start` runs before Helm installs the release, so the ServiceAccount, the Role and the RoleBinding must be there before it. As hooks they are, and `helm uninstall` leaves them behind; the page says how to remove them.
- **The first install.** No workload exists yet when `start` runs, so `start` warns that none carries the label. With `--strict-setup` a first install fails; the page says to leave it off then.
- **The names of the releases** are not in the fingerprint file. The pods are listed in the order of the releases, each with its fingerprint and without the name of its release.
- **Not built, and in no criterion:** the check that the image of a Job holds the script of the fingerprint that the values name, which the design lists among the checks of the setup; and the second look at `pg_stat_activity`.
- **A `DeploymentConfig` of OpenShift** is not read as a workload. Its pods count as pods.
- **Spring Boot.** The application is one JAR with its libraries inside, so `java -cp` with the class of the runner does not find the driver. The runner starts through the launcher of Spring Boot, `PropertiesLauncher` with `-Dloader.main=org.openbrod.migace.Main`. Tried by hand on the JAR of the sample: it starts, finds the driver and the packed script.

## Tests

- **Java:** 201 tests. The reading with recorded answers of the API: `ClusterCheckTest`, 11 tests, with a list in three pages and each error. The access over TLS: `ClusterAccessTest`, 5 tests against a local HTTPS server with a certificate that the keytool of the JDK makes for the test, and a server with another certificate, which is refused. The program in a pod: `MainInAClusterTest`, 12 tests. The marks: 6 tests in `MigAceCheckTest`. The reader of JSON: 5 tests. Lines 97 %, branches 96 %, mutation score 97 % (411 of 423).
- **The chart:** `tools/kubernetes/chart.test.ts`, 12 tests that render the example with Helm 4.3. A computer without Helm leaves them out, except the test of the version.
- **Deliberate breaks**, in a copy: `tools/break-series/breaks/m7-10-cluster.json`, 39 breaks: 28 of the chart and its plain YAML, 9 of the runner and the check, 2 of the name of the setup. Of the first 37, 35 were noticed at first; the two that came with the finding of the cluster were noticed. The two others showed weak tests, which are sharper now: the test of more namespaces counted each namespace once, so a namespace that was asked twice did not show; and the key `password` that a Secret has by default was never rendered without a key, because the values of the example name one.
