# MIG-Ace in a cluster

What a project needs for rolling upgrades of its schema in Kubernetes and OpenShift. The guide for users is on the website: [Rolling upgrades in Kubernetes](https://migace.openbrod.org/docs/kubernetes/) and [in OpenShift](https://migace.openbrod.org/docs/openshift/).

| Folder | Content |
|---|---|
| `chart/migace/` | The Helm library chart: the Job of `start`, the CronJob and the Job of `finish`, the ServiceAccount, the Role and the RoleBinding, and the helpers `migace.podLabels`, `migace.podAnnotations` and `migace.env` for a pod template. |
| `example/bookshop/` | A chart of the bookshop that uses the library chart. The tests render it. |
| `plain/` | The same objects as plain YAML, for a project without Helm. They are the rendering of the example, written by `node tools/kubernetes/render.mjs`. |

The runner that asks the cluster is the Java runner, `clients/java/`: `ClusterCheck`, `ClusterAccess` and the options `--namespaces`, `--no-cluster-check` and `--strict-setup` of its program.

## Without Helm

1. Give the setup a name: `name: bookshop` in `migace.yaml`.
2. In the pod template of every workload that uses the schema, set the label `migace.openbrod.org/setup`, the annotation `migace.openbrod.org/fingerprint`, and the two variables that hand them to the container. `plain/deployment.yaml` shows all four.
3. Apply `plain/rbac.yaml` once.
4. For an upgrade: create the Job of `plain/start-job.yaml` with the new image, wait for it, roll out the new version, and wait for the rollout.
5. Then start the phase finish: `kubectl create job bookshop-finish-1 --from=cronjob/bookshop-migace-finish`, from the CronJob of `plain/finish-cronjob.yaml`.

In the files, replace the names, the image, the fingerprint and the address of the database with yours. The fingerprint is the value `fingerprint` of the JSON file that the build writes next to the migration script.

## Tests

- `npm run test:tools` renders the chart with Helm and checks what it gives: `tools/kubernetes/chart.test.ts`. A computer without Helm leaves these tests out.
- `npm run test:java` tests the reading of the cluster with recorded answers of its API, and the access over TLS against a local server.
- After a change of the chart, write the plain YAML again: `node tools/kubernetes/render.mjs`.
