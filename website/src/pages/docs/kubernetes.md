---
layout: ../../layouts/Doc.astro
title: Rolling upgrades in Kubernetes
description: The chart of MIG-Ace for Kubernetes - the start phase before the rollout, the finish phase when you say so, and a check of the cluster that stops finish while an older pod is left.
lead: A rolling upgrade has a start phase before the new pods come and a finish phase when the old ones are gone. This page shows how the two phases attach to a rollout in Kubernetes, and how MIG-Ace makes sure that finish does not run too early.
---

Read [Zero-downtime changes](/docs/zero-downtime/) first. It explains the two phases and what belongs in each.

## What you get

MIG-Ace has a Helm chart to include in the chart of your application, a library chart named `migace`. It is in the repository of MIG-Ace, in `clients/kubernetes/chart/migace/`, with an example that uses it in `clients/kubernetes/example/bookshop/`.

| Piece | What it does |
|---|---|
| A Job for `start` | Helm runs it before it installs or upgrades your release, and waits for it. The first new pod finds a schema that has the start parts. |
| A CronJob for `finish` | It never runs by itself. You start the finish phase from it when the rollout is over. |
| A ServiceAccount, a Role, a RoleBinding | The two Jobs may list the pods, deployments and stateful sets of the namespace. Nothing else, and nothing for the whole cluster. |
| Three helpers | They write a label, an annotation and two variables into the pod template of your application. |

Projects without Helm find the same objects as plain YAML in `clients/kubernetes/plain/`.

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

**A pod proves its own marks.** In a cluster, the [start-up check](/docs/running-migrations/#the-check-at-application-start) of an application with rolling upgrades reads the two variables. The application does not start when one is missing, when the setup has another name, or when the fingerprint is not the one of the script in its own JAR. So a pod cannot carry the marks of another release, and a workload you forgot to mark shows at its first start.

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
| `migace.image` | The image of the two Jobs. It holds the runner, the JDBC driver and the script; the image of your application does. | required |
| `migace.command` | How the image starts the runner. | `java -cp /app/lib/* org.openbrod.migace.Main` |
| `migace.database.url`, `user`, `schema` | The database, as JDBC knows it. Give your application `autosave=conservative` in its address: see [why](/docs/zero-downtime/#which-changes-are-safe). | `url` and `user` required |
| `migace.database.passwordSecret` | The Secret with the password, and its key. The password is never an argument. | key `password` |
| `migace.namespaces` | More namespaces with pods that use the schema. | none |
| `migace.finish.run` | `true`: Helm runs `finish` after this upgrade. | `false` |
| `migace.clusterCheck` | `false`: `finish` does not ask the cluster. | `true` |
| `migace.strictSetup` | `true`: `start` fails when the setup is not ready for `finish`. | `false` |

One more file of your chart includes everything:

```yml
# templates/migace.yaml of your chart
{{ include "migace.resources" . }}
```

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

1. Helm creates the Job of `start` and waits for it. Old pods serve meanwhile.
2. Helm rolls out the new pods. Old and new pods run side by side on the started schema.
3. When the rollout is over, you start `finish`:

```text
$ kubectl rollout status deployment/bookshop
$ kubectl create job bookshop-finish-1 --from=cronjob/bookshop-migace-finish
$ kubectl wait --for=condition=complete job/bookshop-finish-1
```

Until you run `finish`, you can go back: `helm rollback` brings the old pods back, and the schema still works for them.

## What finish checks

The runner first marks the database as finishing. From then on an old pod that restarts fails its check and never gets ready. Then it reads from the cluster:

- every deployment and stateful set whose pod template has the label of your setup,
- every pod with that label,

in its own namespace and in those of `migace.namespaces`. It goes on only when each of these workloads is rolled out completely, and every pod that has not ended carries the fingerprint of the script. Pods that are pending, not ready or terminating count.

Otherwise it takes its mark back, so that old pods pass their check again, and ends with an error:

```text
The phase finish does not go on, and its mark is taken back: the cluster does not show that
every instance of the application runs this release.
These pods of the setup bookshop do not run the migration script of this run, s1:0ea3…:
  shop/bookshop-7c9d8-x2x4k  s1:8964…  running, terminating
```

**No information means no finish.** These stop it too: a pod of the setup without the annotation; no workload with the label at all; an answer of the cluster that cannot be read; a cluster that cannot be reached; a missing right, with the Role that grants it in the message.

Pods without the label, and pods with the label of another setup, do not count.

`start` makes the same reads and warns about what `finish` would refuse for a reason of the setup: a missing right, no workload with the label, a pod template without the annotation. With `migace.strictSetup: true` the warning is an error. On a first install there is no workload yet, so leave it off then.

## What finish does not see

The cluster knows its pods, and only those in the namespaces you named.

- An instance in another namespace that you did not name, in another cluster, or outside any cluster is not seen.
- A program that uses the schema without the start-up check of MIG-Ace, such as a report tool, carries no mark and is not seen.

Name every namespace in `migace.namespaces`. For what is left, `finish` stays what it is everywhere: a step that you start when you know that no older version is left.

`migace.clusterCheck: false` switches the check off, and the run says so in its first line. Outside a cluster there is no check, and the run says that nobody checked.

## The security of the Jobs

The Jobs run under the level `restricted` of pod security:

- any user id, and not root,
- no capability and no way to gain one,
- a root file system that is read only, with `/tmp` as the only place to write.

The runner is one Java program and needs nothing more. Your image must name a user that is not root, by its number: `USER 10001` in its Dockerfile. The chart names no user id itself, so that OpenShift can give the pod one of its own; plain Kubernetes then takes the one of the image, and refuses a pod whose image names none. The Role is in your namespace: `get` and `list` on pods, deployments and stateful sets. For another namespace of `migace.namespaces` the chart creates the same Role there, and you need the right to create it.

Helm creates the ServiceAccount, the Role and the RoleBinding before the Job of `start`, as hooks. `helm uninstall` leaves hooks behind; remove them with `kubectl delete serviceaccount,role,rolebinding bookshop-migace`.

See also [OpenShift](/docs/openshift/).
