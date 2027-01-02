---
layout: ../../../layouts/Doc.astro
title: The rights that MIG-Ace needs
description: For the person who runs the database - which rights the user that migrates needs, which the user of the application needs, what a user that only looks may do, and what the pods of a cluster may ask the cluster.
lead: MIG-Ace needs few rights, and none that reaches beyond the schema of the application or beyond its namespace. This page lists them, for the database and for a cluster.
audience: host
---

## In the database

| Who | Needs | For what |
|---|---|---|
| The user that runs the migration script | To create and change objects in the schema of the application. Usually this user owns the schema. | Every change of a release, and the tables of MIG-Ace itself, `mig_…`, which lie in the same schema. |
| | The right for temporary objects in the database. PostgreSQL gives it to every user, unless somebody took it away. | The script makes temporary functions for its session. They are gone when the session ends. |
| The user of the application, if it is another one | To read `mig_meta`. | The application checks there, at its start, that the database fits its release. |
| | Its rights on the tables of the application, also on those that a later release creates. | Its own work. |
| A user that only looks | `usage` on the schema, `select` on its tables, and the right for temporary objects. | `status`, and a dry run of the script. |

No user of MIG-Ace has to be a superuser, and none needs a right on another schema, or the right to create a role or an extension. What MIG-Ace never does is on [the first page](/docs/host/#what-it-never-does).

That holds for what MIG-Ace does itself. A release can still ask for more: a statement or a function of the product that only a superuser may run stops the upgrade for an ordinary user. Four such things are known: `alter table … disable trigger all`, which also switches off the triggers that PostgreSQL keeps for foreign keys (`disable trigger user` is allowed); `set session_replication_role`, in a statement of the upgrade or in a function; and a function that is declared `leakproof`. The developers of the product do not see this in their proof, which runs with every right, and a dry run does not say it either. If an upgrade stops with "permission denied" at one of these, it is a matter for the makers of the product, not of your database.

## One user or two

The user that migrates and the user of the application can be the same one. Both ways are supported.

With two users the application cannot change its own schema, and a table that a release creates belongs to the user that migrates. So the user of the application needs its rights on every new table. Give them once, as default privileges of the user that migrates:

```sql
alter default privileges for role bookshop in schema public grant select, insert, update, delete on tables to bookshop_app;
alter default privileges for role bookshop in schema public grant usage, select on sequences to bookshop_app;
```

Here `bookshop` migrates and `bookshop_app` is the user of the application. PostgreSQL then gives the rights with every table and every sequence that `bookshop` creates in the schema.

## A user that only looks

To see what an upgrade would do, nobody needs the rights to make it. A user like this one is enough:

```sql
create role bookshop_reader login;
grant usage on schema public to bookshop_reader;
grant select on all tables in schema public to bookshop_reader;
```

With it, `status` and `--dry-run` of the runner work, and so does a dry run with `psql`: they say what the script would do and change nothing. See [Upgrading from a command line](/docs/host/command-line/) and [Running the script with psql](/docs/host/with-psql/).

The same user cannot make the upgrade. A run that changes something ends at its first write, where the database answers `permission denied`.

A dry run makes temporary functions for its session, as every run does. Where the right for temporary objects was taken away from everybody, it stops and says what is missing:

```text
A dry run cannot be made with the user bookshop_reader: it has no right for temporary objects in the database bookshop, and a dry run makes temporary functions for its session, as every run does. The owner of the database gives the right with: grant temporary on database bookshop to bookshop_reader
```

## The lock of a run

While a run works, it holds a lock of PostgreSQL on the schema, an advisory lock, so that two runs never work at the same time. Such a lock needs no right. The database takes it away when the session ends, however the session ends.

## In a cluster

The chart gives the pods that run the script an account of their own. It is the only thing of MIG-Ace that has rights in the cluster.

| Object | What it allows |
|---|---|
| A ServiceAccount, a Role and a RoleBinding, all named `bookshop-migace` for a release `bookshop` | `get` and `list` on pods, deployments and stateful sets of the namespace. Nothing else, nothing for the whole cluster, and nothing of the database. |

- **What it is for.** Before `finish` goes on, the runner asks the cluster whether an instance of an older version still runs. That is all it asks.
- **More than one namespace.** For every other namespace of `migace.namespaces` the chart creates the same Role there, and you need the right to create it.
- **They are objects of the release.** `helm uninstall` removes them with everything else that the chart created.
- **With `migace.start: job`** the Job of `start` runs before the release and needs the rights then. So Helm creates them as hooks, under the name `bookshop-migace-hook`, and Helm leaves hooks behind. After `helm uninstall` remove them with `kubectl delete serviceaccount,role,rolebinding bookshop-migace-hook`.
- **Without the question to the cluster.** A runner that you start yourself with `--no-cluster-check` asks the cluster nothing and needs no right there. Then you are the one who knows that no older instance runs.

## The pods

The Jobs and the init containers of the chart run under the level `restricted` of pod security:

- any user id, and not root,
- no capability and no way to gain one,
- a root file system that is read only, with `/tmp` as the only place to write.

The runner is one Java program and needs nothing more. More about the pods is on the pages for [Kubernetes](/docs/host/kubernetes/#the-security-of-the-jobs) and [OpenShift](/docs/host/openshift/).
