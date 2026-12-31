# MIG-Ace in a cluster

What a project needs for rolling upgrades of its schema in Kubernetes and OpenShift. The guide for users is on the website: [Rolling upgrades in Kubernetes](https://migace.openbrod.org/docs/host/kubernetes/) and [in OpenShift](https://migace.openbrod.org/docs/host/openshift/).

| Folder | Content |
|---|---|
| `chart/migace/` | The Helm library chart. The value `migace.start` says who runs the phase `start`: an init container in every pod of the application (`init-container`, the default), a host by hand while the pods wait (`manual`), or a Job that Helm runs before the release (`job`). Beside it: the CronJob and the Job of `finish`, the ServiceAccount, the Role and the RoleBinding (ordinary objects of the release, `<release>-migace`; with `job` hooks under the name `<release>-migace-hook`, which `helm uninstall` leaves), and the helpers `migace.podLabels`, `migace.podAnnotations`, `migace.env`, `migace.initContainers` and `migace.serviceAccountName` for a pod template. |
| `example/bookshop/` | A chart of the bookshop that uses the library chart, with two ready sets of values: `values-automated.yaml` (the pods migrate themselves) and `values-manual.yaml` (no container may change the schema). The tests render it. |
| `plain/` | The objects of the default way as plain YAML, for a project without Helm. They are the rendering of the example, written by `node tools/kubernetes/render.mjs`. |

The runner that asks the cluster is the Java runner, `clients/java/`: `ClusterCheck`, `ClusterAccess` and the options `--namespaces`, `--no-cluster-check` and `--strict-setup` of its program.

## Without Helm

1. Give the setup a name: `name: bookshop` in `migace.yaml`.
2. In the pod template of every workload that uses the schema, set the label `migace.openbrod.org/setup`, the annotation `migace.openbrod.org/fingerprint`, and the two variables that hand them to the container. `plain/deployment.yaml` shows all four.
3. Apply `plain/rbac.yaml` once.
4. For an upgrade: roll out the new version, and wait for the rollout. The init container of `plain/deployment.yaml` runs the phase start in the first new pod. On a first install it carries `--install`, which allows the run to install an empty database; take the option out for every later version.
5. Then start the phase finish: `kubectl create job bookshop-finish-1 --from=cronjob/bookshop-migace-finish`, from the CronJob of `plain/finish-cronjob.yaml`.

In the files, replace the names, the image, the fingerprint and the address of the database with yours. The fingerprint is the value `fingerprint` of the JSON file that the build writes next to the migration script.

## Tests

- `npm run test:tools` renders the chart with Helm and checks what it gives: `tools/kubernetes/chart.test.ts`. A computer without Helm leaves these tests out.
- `npm run test:java` tests the reading of the cluster with recorded answers of its API, and the access over TLS against a local server.
- After a change of the chart, write the plain YAML again: `node tools/kubernetes/render.mjs`.

## The tests on a cluster

The tests install the sample of `samples/spring-boot-bookshop/` into a cluster and upgrade it from its first release to its second, with the chart of this folder. They run on your hardware and in no other stage: not in `npm test`, and not in the workflow.

**The simple way: a cluster in Docker that goes again.**

```sh
npm run test:cluster:docker
```

- It starts Kubernetes as one container, k3s in a pinned version, runs the tests there, and removes everything: the container with its volumes, the images of the tests, the kubeconfig, the builds of the sample, and every image that Docker did not have before. Also after a failure and after Ctrl+C.
- It needs Docker, `kubectl`, `helm`, a JDK and the network, about 3 GB of memory, and about twenty-five minutes: the tests themselves take eighteen.
- It touches no kubeconfig of yours: the one of its cluster is in a temporary folder.
- A full disk is no problem as long as some gigabytes are free: the cluster is started with limits for the disk that fit the computer of a developer.
- Arguments go to the test runner: `node tools/cluster/in-docker.mjs -t "finish"`.
- `tests/cluster/ways.test.ts` plays a first install, an upgrade, a `start` and a `finish` that fail, the refusals and the removal in each of the three ways, and writes what a host types and what is printed into `build/cluster-report/<way>.txt`.
- `tests/cluster/pooler.test.ts` plays the sample behind PgBouncer in transaction mode, with `values-pooler.yaml`: the application connects through the pooler, its init container to PostgreSQL itself, and an upgrade whose migration would take the address of the pooler is refused by the chart.

**On a cluster of your own:**

```sh
KUBECONFIG=/path/to/a/kubeconfig npm run test:cluster
```

- **The cluster** is the one of the file that `KUBECONFIG` names. Without the variable the command stops and says so. Use a cluster for tests: the tests read nothing of the file themselves, and `kubectl` and `helm` act with the rights it gives.
- **What they need here:** `kubectl`, `helm`, `docker`, a JDK, and the network for the images `postgres:18`, `eclipse-temurin:21-jre`, `curlimages/curl` and `registry.k8s.io/pause`.
- **What they need there:** about 3 GB of memory for the pods: PostgreSQL, up to five pods of the application at a time, the Jobs and a client.
- **What they leave:** nothing. They work in a namespace of their own, `migace-test-<number>`, which they create and remove. The namespace enforces the level `restricted` of pod security, so every pod runs under the limits of OpenShift.
- **Where they ran:** on k3s 1.34.1 in Docker, on Linux, on 22 December 2026. See the journal of M7.10 for what the first runs found.

The tests build one image for each release of the sample. How an image gets into a cluster depends on the cluster:

| Cluster | What to set |
|---|---|
| kind | Nothing. The tests see the context `kind-<name>` and call `kind load docker-image`. |
| k3d | `MIGACE_CLUSTER_LOAD='k3d image import {image} -c <name>'` |
| k3s | `MIGACE_CLUSTER_LOAD='docker save {image} \| sudo k3s ctr images import -'` (the `\|` is a plain `|`) |
| Any cluster that reads a registry | `MIGACE_CLUSTER_REGISTRY=registry.example.org/tests`, a registry that you may push to |

**On kind:**

```sh
kind create cluster --name migace --kubeconfig ~/migace-kind.kubeconfig
KUBECONFIG=~/migace-kind.kubeconfig npm run test:cluster
kind delete cluster --name migace
```

**On k3s:** k3s writes its kubeconfig to `/etc/rancher/k3s/k3s.yaml`, which only root reads. Copy it to a file of your own, then:

```sh
KUBECONFIG=~/migace-k3s.kubeconfig MIGACE_CLUSTER_LOAD='docker save {image} | sudo k3s ctr images import -' npm run test:cluster
```
