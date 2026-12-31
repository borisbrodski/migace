---
layout: ../../layouts/Doc.astro
title: MIG-Ace in the Helm chart of your application
description: For the developer of an application with rolling upgrades in Kubernetes - how the library chart of MIG-Ace gets into your chart, what your pod template needs, and which values your release build sets.
lead: Your application runs in Kubernetes, and its schema is upgraded while its pods are replaced. MIG-Ace brings a library chart for that. This page shows what you add to your own chart, once.
audience: developer
---

The person who installs your releases reads another page: [Rolling upgrades in Kubernetes](/docs/host/kubernetes/). It says how an upgrade goes and what each value means. This page is about the chart that you hand over.

## What the library chart brings

The chart is named `migace` and has the type `library`: it installs nothing by itself, and your chart includes it. It is in the repository of MIG-Ace under `clients/kubernetes/chart/migace/`, and `clients/kubernetes/example/bookshop/` is a chart of the bookshop that uses it.

| It brings | For what |
|---|---|
| An init container, or a Job of Helm | The phase `start` of an upgrade, in the way that the value `migace.start` names. |
| A CronJob that never runs by itself | The phase `finish`, which somebody starts from it when the rollout is over. |
| A ServiceAccount with a Role | The runner asks the cluster before `finish` whether a pod of an older release is left. |
| Helpers for your pod template | The two marks by which that question is answered, and the two variables that hand them to your application. |

## Three additions to your chart

**The dependency,** in `Chart.yaml`:

```yml
dependencies:
  - name: migace
    version: 0.1.0-dev
    repository: file://../../chart/migace
```

**One template that includes every object of the library chart:**

```yml
# templates/migace.yaml
{{ include "migace.resources" . }}
```

**The pod template of every workload that uses the schema.** It gets a label, an annotation, two variables, the service account, and the init container:

```yml
# templates/deployment.yaml
  template:
    metadata:
      labels:
        {{- include "migace.podLabels" . | nindent 8 }}
      annotations:
        {{- include "migace.podAnnotations" . | nindent 8 }}
    spec:
      {{- with include "migace.serviceAccountName" . }}
      serviceAccountName: {{ . }}
      {{- end }}
      {{- with include "migace.initContainers" . }}
      initContainers:
        {{- . | nindent 8 }}
      {{- end }}
      containers:
        - name: bookshop
          env:
            {{- include "migace.env" . | nindent 12 }}
```

Give the pod a volume named `tmp` at `/tmp`: the init container writes there and nowhere else. With `migace.start: job` the helper for the init containers gives nothing, and the template stays as it is.

## The name of the setup

Every pod that uses the schema says which schema that is. The name comes from your project file:

```yaml
# migace.yaml
name: bookshop
ha:
  enabled: true
  baseline: 1.2.1
```

The same name is the value `migace.setup` of your chart. A second workload on the same schema, such as a worker beside the web application, uses the same helpers and so carries the same name.

## The image

The image of your application is also the image of the runner: `migace.image` names it. It needs three things on its class path: the Java runner of MIG-Ace, the JDBC driver, and the JAR of your application, which holds the migration script and its fingerprint file under `META-INF/migace/`. The [Gradle plugin](/docs/gradle-plugin/) puts the two files into your JAR; the runner and the driver are dependencies of your application.

The chart starts the runner with `java -cp /app/lib/* org.openbrod.migace.Main`. Where your image is laid out another way, the value `migace.command` says how. A Spring Boot application is one JAR with its libraries inside, and the runner starts through the launcher of Spring Boot:

```yml
migace:
  command: ["java", "-cp", "/app/bookshop.jar", "-Dloader.main=org.openbrod.migace.Main", "org.springframework.boot.loader.launch.PropertiesLauncher"]
```

Name a user that is not root in the image, by its number: `USER 10001` in the Dockerfile. The chart names no user id itself, and Kubernetes refuses a pod whose image names none.

## What your release build sets

Two values change with every release, and the build knows both:

| Value | Where it comes from |
|---|---|
| `migace.image` | The image that the build has just pushed. |
| `migace.fingerprint` | The value `fingerprint` of the JSON file that `mig compile` writes next to the migration script. |

The example sets them on the command line of Helm: `--set migace.image=… --set-string migace.fingerprint=…`. A fingerprint in the chart that is not the one of the script in the image does not go unseen: see the next section.

## Your application checks its own marks

With rolling upgrades, the check at the start of your application reads the two variables `MIGACE_SETUP` and `MIGACE_FINGERPRINT` when it runs in a cluster. It does not start when one is missing, when the setup has another name than the project, or when the fingerprint is not that of the script in its own JAR.

So a pod cannot claim to be another release than it is, and a workload whose template you forgot shows at its first start, long before somebody runs `finish`. How the check gets into your application is on [Running migrations](/docs/running-migrations/).

## Defaults that you choose for your users

Your `values.yaml` decides what a person gets who sets nothing. The example has the choices of a simple cluster, and two files beside it for the two ends:

- `values-automated.yaml`: every pod runs the phase `start` in its init container, and `finish` is one command.
- `values-manual.yaml`: no container may change the schema. A person runs both phases, the pods of a new release wait until `start` has run, and the application connects with a user of its own.
- `values-pooler.yaml`: the application connects through a pooler, and its init container and `finish` connect to the primary itself.

Where PgBouncer or another pooler stands before the database, the application may use it, and the migration does not. The init container, the Job and the runner of a host take the address of PostgreSQL itself. A migration needs one real session on the server that takes writes; the page of the host [Which address a migration takes](/docs/host/which-address/) says why.

The library chart helps your users with this, if your chart keeps two names of the example: `database.url` for the address of the application, and `database.pooler` for the word that this address leads through a pooler. With `database.pooler: true` the rendering fails when `migace.database.url` names the same server and port as `database.url`. A chart that names the address of its application in another way gets no such check.

Ship such files with your chart when your users differ in this. What every value means for them is on their page, [The values of the chart](/docs/host/chart-values/).

## Without Helm

`clients/kubernetes/plain/` has the objects of the default way as plain YAML: the rendering of the example. Take them as a start, and replace the names, the image, the fingerprint and the address of the database.

## Try it

`helm template` renders your chart without a cluster, and shows whether the marks, the init container and the CronJob are there. The tests of MIG-Ace render the example in the same way.
