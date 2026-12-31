---
layout: ../../../layouts/Doc.astro
title: The values of the chart
description: For the person who installs the releases of an application in Kubernetes - every value of the chart of MIG-Ace, what it decides, its default, and the two ready sets of values.
lead: The chart of your application has a group of values named migace. They say who runs the two steps of an upgrade, which database it changes, and how careful the last step is. This page lists them.
audience: host
---

How an upgrade goes in a cluster is on [Rolling upgrades in Kubernetes](/docs/host/kubernetes/). This page is the list to look things up in.

## Where they stand

```yml
# values.yaml of the chart of the application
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

You give them as every value of Helm: in a file with `--values`, or one at a time with `--set`.

## Every value

| Value | Meaning | Default |
|---|---|---|
| `migace.setup` | The name of the setup: the application and its schema. Every pod that uses the schema carries it. | required |
| `migace.fingerprint` | The fingerprint of the migration script that the image holds. It names the release exactly. The build of the release sets it. | required |
| `migace.image` | The image that runs the script: the image of the application. | required |
| `migace.start` | [Who runs `start`](/docs/host/kubernetes/#who-runs-start): `init-container`, `manual` or `job`. | `init-container` |
| `migace.rolling` | `false`: the application has no upgrades without downtime. The script runs whole, and there is no `finish`. | `true` |
| `migace.install` | Whether a run may [install into an empty database](/docs/host/kubernetes/#a-first-install): `auto`, `always` or `never`. | `auto` |
| `migace.command` | How the image starts the runner. The developers set it where their image needs another one. | `java -cp /app/lib/* org.openbrod.migace.Main` |
| `migace.database.url`, `user`, `schema` | The connection of the migration: the server that takes writes, as JDBC knows it, with the user that may change the schema. Never the address of a pooler in transaction mode. See [below](#the-address-of-the-database). | required |
| `migace.database.passwordSecret` | The Secret with the password of that user, and its key. The password is never an argument of a command. With `manual`, nothing of the chart reads it. | key `password` |
| `migace.wait.user`, `passwordSecret`, `timeout` | With `manual`: the user with which a pod waits, its Secret, and a limit of the wait in seconds. | required with `manual`; no limit |
| `migace.namespaces` | More namespaces with pods that use the schema. | none |
| `migace.finish.run` | `true`: Helm runs `finish` after this upgrade. | `false` |
| `migace.clusterCheck` | `false`: `finish` does not ask the cluster whether an older pod is left. | `true` |
| `migace.strictSetup` | `true`: `start` fails when the setup is not ready for `finish`. `always`: also on the first install with `migace.start: job`, see [What finish checks](/docs/host/kubernetes/#what-finish-checks). | `false` |

## What changes from release to release

Two values are new with every release: `migace.image` and `migace.fingerprint`. Both come from the build of the release, and they belong together: the fingerprint is that of the script inside the image. The application checks this itself. A pod whose fingerprint is not the one of its own script does not start, so a wrong pair shows at the first pod and not in the database.

Everything else you set once.

## The address of the database

Give the application `autosave=conservative` in its own address, as the example has it. When `start` adds a column, a statement that an older pod has prepared fails once for each connection, with `cached plan must not change result type`. With this setting the JDBC driver of PostgreSQL prepares the statement again and repeats it, and the pod loses no request.

The application and the migration have an address each. `migace.database.url` is the one of the migration, for the init container, the Job and `finish`: it must lead to the server that takes writes itself, because a run needs one session of its own there. The address of the application is a value of the chart of the application; in the example it is `database.url`.

Where PgBouncer or another pooler stands before the database, the application may use it, and the migration does not. The init container, the Job and the runner of a host take the address of PostgreSQL itself. Then the two addresses differ, and `database.pooler: true` tells the chart so:

```yml
database:
  pooler: true
  url: jdbc:postgresql://pgbouncer:6432/bookshop?autosave=conservative   # the application, through its pooler
migace:
  database:
    url: jdbc:postgresql://postgresql-rw:5432/bookshop                   # the migration, to the primary itself
```

The example has this as `values-pooler.yaml`. With `database.pooler: true`, `helm template`, `helm install` and `helm upgrade` fail when `migace.database.url` names the same server and port as `database.url`: you learn it before a pod exists. With `migace.start: manual` nothing is held, because no container of the chart migrates then. Why a migration needs an address of its own, and what a run says when its address is wrong, is on [Which address a migration takes](/docs/host/which-address/).

The user of `migace.database` is the one that may change the schema. The application can connect with another user, which has fewer rights: see [The rights that MIG-Ace needs](/docs/host/rights/).

## Two ready sets

The example chart of the bookshop has two files of values, for the two ends of the choice. A chart of your application may bring the same.

| File | Who runs `start` | Who may change the schema | `finish` |
|---|---|---|---|
| `values-automated.yaml` | Every pod, in an init container before the application starts. The first pod of a new release does the work, and the others find it done. | Every pod of the application. | One command of yours, when the rollout is over. The runner asks the cluster first and stops while a pod of an older release is left. |
| `values-manual.yaml` | You, at the time of your choice and without a time limit. A pod of a new release waits until you have. | No container. The application connects with a user of its own, and a pod waits with a user that may read one table of MIG-Ace and nothing else. | You, as `start`. |

The first is for a simple cluster, where nothing should have to be remembered. The second is for a complicated environment, or an application with high stakes.

```text
helm upgrade --install bookshop . --values values-automated.yaml --set image=… --set migace.image=… --set-string migace.fingerprint=…
```

## From the other side

How these values get into the chart of an application is a page for its developers: [MIG-Ace in the Helm chart of your application](/docs/helm-chart/).
