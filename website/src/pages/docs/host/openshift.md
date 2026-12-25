---
layout: ../../../layouts/Doc.astro
title: Rolling upgrades in OpenShift
description: The chart of MIG-Ace under the default rules of OpenShift - any user id, no root, no capability, a read-only file system, and rights in the namespace only.
lead: OpenShift is Kubernetes with tighter defaults. The chart of MIG-Ace was written for those defaults, so everything on the Kubernetes page holds here too. This page says what is different.
audience: host
---

Read [Rolling upgrades in Kubernetes](/docs/host/kubernetes/) first.

> The chart is tested on Kubernetes, in a namespace that enforces the level `restricted` of pod security, which sets the same limits as the default rule of OpenShift. It was not yet tested on OpenShift itself.

## The default rule, restricted-v2

A pod without a special permission runs under the security context constraint `restricted-v2`:

| Rule of OpenShift | The containers of the chart: the init container and the Jobs |
|---|---|
| The user id comes from the range of the project. A pod cannot choose it. | They name no user id. They only say `runAsNonRoot: true`. The user of your image is replaced. |
| No root. | The runner needs none. |
| No capability, no privilege escalation. | `capabilities: drop: ["ALL"]`, `allowPrivilegeEscalation: false`. |
| The seccomp profile of the runtime. | `seccompProfile: RuntimeDefault`. |
| Only some kinds of volumes. | One `emptyDir` for `/tmp`, and the root file system is read only. |

So the init container and the Jobs need no SecurityContextConstraints of their own, and no administrator of the cluster.

**Your image must fit too.** They use the image of your application. An image that expects one fixed user, or writes outside `/tmp`, fails under these rules, whatever MIG-Ace does. A Java image usually fits; set `-Djava.io.tmpdir=/tmp` if a library writes elsewhere.

## Rights

The chart creates a ServiceAccount, a Role and a RoleBinding in the project of the release. The Role allows `get` and `list` on pods, deployments and stateful sets. The user who installs the chart needs the right to create a Role in that project; the role `admin` of a project has it.

- There is no ClusterRole and no right outside the project.
- With `migace.start: init-container`, the default, the pods of your application run with this ServiceAccount, because their init container asks the cluster. With `manual` and `job` they keep the ServiceAccount they had.
- For every project in `migace.namespaces` the chart creates the same Role there. You need `admin` in that project too.

## DeploymentConfig

The check of `finish` reads deployments and stateful sets. It does not read the `DeploymentConfig` of older OpenShift versions. Pods of a `DeploymentConfig` with the label of the setup still count as pods, each with its fingerprint; only "rolled out completely" is not checked for them. Use a Deployment.

## Starting finish

`oc` takes the same call as `kubectl`:

```text
$ oc rollout status deployment/bookshop
$ oc create job bookshop-finish-1 --from=cronjob/bookshop-migace-finish
```

## When you may not grant the right

A project whose pods may not reach the API of the cluster, or that may not create a Role, sets `migace.clusterCheck: false`. Then `finish` asks nobody, says so in its first line, and the step of your pipeline that starts it is the only guard: start it after `oc rollout status` has ended, and only then.
