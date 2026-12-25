---
layout: ../../../layouts/Doc.astro
title: Rolling upgrades in Kubernetes
description: The chart of MIG-Ace for Kubernetes - three ways to run the start phase, the finish phase when you say so, a check of the cluster that stops finish while an older pod is left, and what happens when a migration fails.
lead: A rolling upgrade has a start phase before the new pods come and a finish phase when the old ones are gone. This page shows how the two phases attach to a rollout in Kubernetes, and how MIG-Ace makes sure that finish does not run too early.
audience: host
---

An upgrade without downtime has two steps: `start` runs before the first pod of the new release comes, and `finish` when the last pod of the older release is gone. What MIG-Ace does to your database at all is on the [first page of this path](/docs/host/).

## What you get

MIG-Ace has a Helm chart to include in the chart of your application, a library chart named `migace`. It is in the repository of MIG-Ace, in `clients/kubernetes/chart/migace/`, with an example that uses it in `clients/kubernetes/example/bookshop/`.

| Piece | What it does |
|---|---|
| The phase `start`, in one of three ways | An init container in every pod of your application, a host by hand, or a Job of Helm. [You choose](#who-runs-start). |
| A CronJob for `finish` | It never runs by itself. You start the finish phase from it when the rollout is over. |
| A ServiceAccount, a Role, a RoleBinding | The runner in a pod may list the pods, deployments and stateful sets of the namespace. Nothing else, nothing for the whole cluster, and nothing of the database. |
| Helpers | They write a label, an annotation, two variables and the init container into the pod template of your application. |

Projects without Helm find the objects of the first way as plain YAML in `clients/kubernetes/plain/`.

## Who runs start

The value `migace.start` says who runs the phase `start`.

| `migace.start` | Who migrates | For whom |
|---|---|---|
| `init-container`, the default | An init container in every pod of the application. The first pod of a new release runs the phase; the others find the work done. | A simple cluster. Nothing to remember: a pod that starts has a database that suits it. Every pod carries the access that may change the schema; the pods are clones of each other anyway. |
| `manual` | Nobody in the cluster. A host runs `start` and `finish` at the time of their choice. A pod of a new release waits in an init container until `start` has run. | A complicated environment, or an application with high stakes. No object of the chart may change the schema, and no step has a time limit. |
| `job` | A Job that Helm runs before it installs or upgrades the release. | A pipeline that wants the migration as one step of `helm upgrade`. Helm waits for the Job, so its time limit is that of `helm upgrade`. |

The phase `finish` is the same in all three: it is always your deliberate call.

The example has two ready sets of values, `values-automated.yaml` for the first way and `values-manual.yaml` for the second.

### A pod that waits

With `manual`, the init container runs nothing but the check that the application makes at its start, again and again, until the database suits the release of the pod. It uses a user of the database that may read the meta table of the ledger and nothing else:

```sql
create role bookshop_reader login password '...';
grant select on mig_meta to bookshop_reader;
```

The meta table exists from the first install on, so the grant is a step after it. Until then the pod says that it may not read the table, and names the grant it needs.

So a new pod is not ready before somebody ran `start`, and it does not restart in a loop. Its log says what it waits for, with one line for every change:

```text
$ kubectl logs bookshop-7d9c5b6f4-x2x8k -c migace-wait
Waiting until the database suits this release. Now: The schema "public" is not at the state of this application: the database holds
the fingerprint s1:7a01…, and this build has s1:0ea3…. Run the migration script of this build first.
The schema "public" is up to date: s1:0ea3….
```

`migace.wait.timeout` gives the wait a limit in seconds. By default it has none.

## The marks of a pod

`finish` is the point of no return: after it, an older version of the application no longer works. So before it goes on, the runner asks the cluster which pods still run an older migration script. It can only do that when every pod that uses the schema says two things:

| Mark | Value | Meaning |
|---|---|---|
| The label `migace.openbrod.org/setup` | the `name` of `migace.yaml`, such as `bookshop` | This pod uses the schema of this setup. |
| The annotation `migace.openbrod.org/fingerprint` | the fingerprint of the migration script in the image | This is the release that the pod runs. |

Give your setup a name:

```yml
# migace.yaml
name: bookshop
ha:
  enabled: true
  baseline: 1.2.1
```

And use the helpers in the pod template of every workload that uses the schema:

```yml
# templates/deployment.yaml of your chart
  template:
    metadata:
      labels:
        {{- include "migace.podLabels" . | nindent 8 }}
      annotations:
        {{- include "migace.podAnnotations" . | nindent 8 }}
    spec:
      containers:
        - name: bookshop
          env:
            {{- include "migace.env" . | nindent 12 }}
```

`migace.env` hands the two marks to the application as the variables `MIGACE_SETUP` and `MIGACE_FINGERPRINT`. Kubernetes fills them from the label and the annotation; that needs no right.

**A pod proves its own marks.** In a cluster, the check at the start of an application with rolling upgrades reads the two variables. The application does not start when one is missing, when the setup has another name, or when the fingerprint is not the one of the script in its own JAR. So a pod cannot carry the marks of another release, and a workload you forgot to mark shows at its first start.

## The values

```yml
# values.yaml of your chart
migace:
  setup: bookshop
  fingerprint: "s1:0ea3383762bb8b9d6b7933fc89a0035e7889810f937f5a9f32dd8c8c4c9ca26d"
  image: registry.example.org/bookshop:1.3.0
  database:
    url: jdbc:postgresql://postgresql:5432/bookshop?autosave=conservative
    user: bookshop
    schema: public
    passwordSecret:
      name: bookshop-database
      key: password
```

| Value | Meaning | Default |
|---|---|---|
| `migace.setup` | The `name` of `migace.yaml`. | required |
| `migace.fingerprint` | The fingerprint of the migration script that the image holds: the `fingerprint` of the JSON file that the build writes next to the script. Your release build sets it. | required |
| `migace.image` | The image of the runner. It holds the runner, the JDBC driver and the script; the image of your application does. | required |
| `migace.start` | [Who runs the phase `start`](#who-runs-start): `init-container`, `manual` or `job`. | `init-container` |
| `migace.rolling` | `false`: the project has no rolling upgrades (`ha.enabled`). The script runs whole, and there is no phase `finish`. | `true` |
| `migace.install` | Whether a run may [install an empty database](#a-first-install): `auto`, `always` or `never`. | `auto` |
| `migace.command` | How the image starts the runner. | `java -cp /app/lib/* org.openbrod.migace.Main` |
| `migace.database.url`, `user`, `schema` | The database, as JDBC knows it, with the user that may change the schema. Give your application `autosave=conservative` in its address: without it, a few writes of the older pods can fail in the second after `start` added a column. | `url` and `user` required |
| `migace.database.passwordSecret` | The Secret with the password of that user, and its key. The password is never an argument. With `manual`, nothing of the chart reads it. | key `password` |
| `migace.wait.user`, `passwordSecret`, `timeout` | With `manual`: the user with which a pod waits, its Secret, and a limit of the wait in seconds. | required with `manual`; no limit |
| `migace.namespaces` | More namespaces with pods that use the schema. | none |
| `migace.finish.run` | `true`: Helm runs `finish` after this upgrade. | `false` |
| `migace.clusterCheck` | `false`: `finish` does not ask the cluster. | `true` |
| `migace.strictSetup` | `true`: `start` fails when the setup is not ready for `finish`. `always`: also on the first install with `migace.start: job`, see [What finish checks](#what-finish-checks). | `false` |

One more file of your chart includes everything:

```yml
# templates/migace.yaml of your chart
{{ include "migace.resources" . }}
```

And the pod template of your application gets the init container, and the service account with which it asks the cluster:

```yml
# templates/deployment.yaml of your chart
    spec:
      {{- with include "migace.serviceAccountName" . }}
      serviceAccountName: {{ . }}
      {{- end }}
      {{- with include "migace.initContainers" . }}
      initContainers:
        {{- . | nindent 8 }}
      {{- end }}
```

The pod needs a volume named `tmp` at `/tmp`. Your application has an access of its own to the database, which can be a user with fewer rights than the one that migrates. With `job` there is no init container.

A Spring Boot application is one JAR with its libraries inside. There the runner starts through the launcher of Spring Boot:

```yml
migace:
  command: ["java", "-cp", "/app/bookshop.jar", "-Dloader.main=org.openbrod.migace.Main", "org.springframework.boot.loader.launch.PropertiesLauncher"]
```

## An upgrade

```text
$ helm upgrade bookshop ./bookshop --set image=registry.example.org/bookshop:1.3.0 \
    --set migace.image=registry.example.org/bookshop:1.3.0 --set migace.fingerprint=s1:0ea3…
```

1. Helm rolls out the new pods. The init container of the first one runs `start`; old pods serve meanwhile. With `job`, Helm runs the Job of `start` first and waits for it. With `manual`, the new pods wait until you have run `start`.
2. Old and new pods run side by side on the started schema.
3. When the rollout is over, you start `finish`:

```text
$ kubectl rollout status deployment/bookshop
$ kubectl create job bookshop-finish-1 --from=cronjob/bookshop-migace-finish
$ kubectl wait --for=condition=complete job/bookshop-finish-1
```

Every Job needs a name of its own: `bookshop-finish-2` for the next try. The Jobs go away with the CronJob.

`helm upgrade` without `--wait` returns when the objects are changed, before a pod has migrated. Watch the rollout with `kubectl rollout status deployment/bookshop`, and read the run in the log of the init container: `kubectl logs <pod> -c migace-start`. With `manual`, do not give `--wait` to Helm: it would wait for the pods, which wait for you.

Until you run `finish`, you can go back: `helm rollback` brings the old pods back, and the schema still works for them.

### A pod that is taken away

A rollout stops an old pod in two steps. It first runs the `preStop` command of the pod template, which waits ten seconds, so that the pod serves the requests that still reach it. Then it sends the signal `TERM` to the first process of the container, and lists the container by the code with which that process ends.

Your application has to end with the code 0 on that signal. A Java process that just takes the signal ends with 143, and for a moment `kubectl get pods` lists the pod as `Error`, though nothing went wrong. The sample closes itself down in order and then ends with 0:

```java
SpringApplication application = new SpringApplication(BookshopApplication.class);
application.setRegisterShutdownHook(false);
ConfigurableApplicationContext context = application.run(args);
Runtime.getRuntime().addShutdownHook(new Thread(() -> {
    context.close();
    Runtime.getRuntime().halt(0);
}));
```

MIG-Ace does not need this: a pod that ends with 143 is taken away all the same, and `finish` counts the pods that run. It keeps the list of pods free of errors that are none, so that a real one stands out.

## A first install

A run on an empty database installs the schema only when it is told to. An upgrade that is pointed at a wrong, empty database must not quietly build a new schema, on which the application would then start without its data. Without the permission the run stops and changes nothing:

```text
The schema public of the database bookshop is empty: it has no ledger of MIG-Ace and no table. This run does not install a new schema
there, and changes nothing. If this is the database that the application is to start on, allow the install: the parameter install=yes,
which a runner takes as --install and the Java API as installIfEmpty().
```

The chart gives the permission on `helm install` and not on `helm upgrade`. `migace.install: always` or `never` is for a release that comes into the cluster in another way than its name says, such as an application that is installed over a database that exists. With `manual` you give it yourself: `--install` in the first run.

## Running start and finish by hand

With `migace.start: manual`, a host runs the two phases. Neither has a time limit, and a long step shows its progress while it runs: a copy of a column says so after each portion.

**From a pod that you start in the cluster.** The image of the application holds the runner and the script. The pod runs with the service account of the chart, so `finish` can ask the cluster:

```yml
# start-pod.yaml
apiVersion: v1
kind: Pod
metadata:
  name: bookshop-start-1-4-0
spec:
  restartPolicy: Never
  serviceAccountName: bookshop-migace
  securityContext:
    runAsNonRoot: true
    seccompProfile: { type: RuntimeDefault }
  containers:
    - name: migace
      image: registry.example.org/bookshop:1.4.0
      command: ["java", "-cp", "/app/lib/*", "org.openbrod.migace.Main"]
      args: ["--url", "jdbc:postgresql://postgresql:5432/bookshop", "--user", "bookshop", "--schema", "public", "--phase", "start", "--packed"]
      env:
        - name: MIGACE_PASSWORD
          valueFrom: { secretKeyRef: { name: bookshop-database, key: password } }
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities: { drop: ["ALL"] }
      volumeMounts:
        - { name: tmp, mountPath: /tmp }
  volumes:
    - { name: tmp, emptyDir: {} }
```

```text
$ kubectl apply -f start-pod.yaml
$ kubectl logs -f bookshop-start-1-4-0
```

For `finish`, the same pod with `--phase finish`. For the first install, without a phase and with `--install`.

A pod that you started stays in the namespace with its log when it has ended, also after `helm uninstall`. Delete it when you have read the log: `kubectl delete pod bookshop-start-1-4-0`. A name is free again only then, so a second try needs the pod deleted or another name.

**The user of the application.** With `manual` the application usually connects with a user that may not change the schema. That user needs its rights on every table that a migration creates. Give them once, as default privileges of the user that migrates:

```sql
alter default privileges for role bookshop in schema public grant select, insert, update, delete on tables to bookshop_app;
alter default privileges for role bookshop in schema public grant usage, select on sequences to bookshop_app;
```

**From a computer outside the cluster**, with the JAR of the runner, the JDBC driver, the script of the release and a connection to the database:

```text
$ export MIGACE_PASSWORD=...
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main --url jdbc:postgresql://db.example.org:5432/bookshop --user bookshop --phase start migration-script-pg.sql
```

Outside the cluster nobody asks whether an older pod is left, and `finish` says so in its first line. Make sure of it yourself: `kubectl rollout status deployment/bookshop`.

## When a migration fails

A migration that fails does not disturb the application that runs.

**`start` fails in the middle.** The pods of the older release go on serving. One of them that restarts, or a replacement of one that was deleted, starts and becomes ready: for the older release the database is as it was. A pod of the new release does not become ready, and its log names the step that failed. With `init-container` that log is the run that failed, in the container `migace-start`, and `kubectl get pods` shows the pod as `Init:Error`, with a count of restarts that grows. Kubernetes starts the container again and again; just after a restart its log is still empty, and `kubectl logs <pod> -c migace-start --previous` has the try before. With `manual` the pod that waits says it:

```text
Still waiting. Now: The phase start of a migration script on the schema "public" failed: 20261223-0900-book-indexes, part shop-customer.
Repair what that run reported, then run the phase start of the migration script of this build.
```

Remove the cause and run `start` again: it goes on at the step that failed. With `init-container` the init container of the new pod starts again by itself, after a pause that grows; delete the pod if you do not want to wait. With `job`, run `helm upgrade` again. With `manual`, run `start` again.

**`finish` fails in the middle.** The pods of the new release go on serving, and a replacement of one of them becomes ready. Remove the cause and run `finish` again. A pod of the older release does not start any more from the moment `finish` has begun, also when it failed: `finish` may already have removed what that release needs. So a rollback is no way out of a failed `finish`; repairing it is.

```text
The schema "public" is being finished at s1:0ea3…: the phase finish of that migration script has begun, and it failed:
20261223-0900-book-indexes, part archive-customer. This build has s1:7a01…. A release that is older than the one that is being
finished does not start any more: the phase finish may already have removed what it needs.
```

## What finish checks

The runner first marks the database as finishing. From then on an old pod that restarts fails its check and never gets ready. Then it reads from the cluster:

- every deployment and stateful set whose pod template has the label of your setup,
- every pod with that label,

in its own namespace and in those of `migace.namespaces`. It goes on only when each of these workloads is rolled out completely, and every pod that has not ended carries the fingerprint of the script. Pods that are pending, not ready or terminating count.

Otherwise it takes its mark back, so that old pods pass their check again, and ends with an error:

```text
The phase finish does not go on, and its mark is taken back: the cluster does not show that
every instance of the application runs this release.
These pods of the setup bookshop do not run the release of this run, 1.3.0 (s1:0ea3…):
  shop/bookshop-7c9d8-x2x4k  1.2.1 (s1:8964…)  running, terminating
```

A release is named with its fingerprint, and a build that has no release, such as one between two releases, by its fingerprint alone.

**No information means no finish.** These stop it too: a pod of the setup without the annotation; no workload with the label at all; an answer of the cluster that cannot be read; a cluster that cannot be reached; a missing right, with the Role that grants it in the message.

Pods without the label, and pods with the label of another setup, do not count.

`start` makes the same reads and warns about what `finish` would refuse for a reason of the setup: a missing right, no workload with the label, a pod template without the annotation. With `migace.strictSetup: true` the warning is an error.

You can leave the value on for a first install. In an init container, and next to pods that wait, the runner finds its own workload. Only the Job of `migace.start: job` runs before the workload exists, so the chart leaves the strict check out of that one run, on `helm install`; the Job then warns and installs. `migace.strictSetup: always` keeps the check there too, and such a first install fails.

## What finish does not see

The cluster knows its pods, and only those in the namespaces you named.

- An instance in another namespace that you did not name, in another cluster, or outside any cluster is not seen.
- A program that uses the schema without the start-up check of MIG-Ace, such as a report tool, carries no mark and is not seen.

Name every namespace in `migace.namespaces`. For what is left, `finish` stays what it is everywhere: a step that you start when you know that no older version is left.

`migace.clusterCheck: false` switches the check off, and the run says so in its first line. Outside a cluster there is no check, and the run says that nobody checked.

## The security of the Jobs

The Jobs and the init containers run under the level `restricted` of pod security:

- any user id, and not root,
- no capability and no way to gain one,
- a root file system that is read only, with `/tmp` as the only place to write.

The runner is one Java program and needs nothing more. Your image must name a user that is not root, by its number: `USER 10001` in its Dockerfile. The chart names no user id itself, so that OpenShift can give the pod one of its own; plain Kubernetes then takes the one of the image, and refuses a pod whose image names none. The Role is in your namespace: `get` and `list` on pods, deployments and stateful sets. For another namespace of `migace.namespaces` the chart creates the same Role there, and you need the right to create it.

The ServiceAccount, the Role and the RoleBinding are ordinary objects of the release, with the name `bookshop-migace`. `helm uninstall` removes them, and with them everything that the chart created: the Jobs of `finish` that you made from the CronJob go with the CronJob.

`migace.start: job` is the exception. Its Job runs before the release and needs the rights then, so Helm creates them as hooks, under the name `bookshop-migace-hook`, and Helm leaves hooks behind. After `helm uninstall` remove them with `kubectl delete serviceaccount,role,rolebinding bookshop-migace-hook`. The Job of `start` of the last upgrade is a hook too and stays with its pod and its log: `kubectl delete job bookshop-migace-start`. The two names differ so that a release can change its way: an object of the release could not be installed next to one of the same name that a hook left.

See also [OpenShift](/docs/host/openshift/).
