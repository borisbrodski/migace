---
type: architecture
status: mixed
---

# Upgrades without downtime: compatibility and phases

## Compatibility floor

- High availability is a requirement. **[decided]**
- The project defines the oldest application version that must keep working while an upgrade is in progress (`compatible-with`). The build detects changes that break such a version. **[decided]**
- The ledger records which application versions are supported in the current state. An application outside that set does not start. **[direction]**

## Two phases

During a rolling upgrade, old and new application versions run at the same time. Some changes are safe then, and some are not.

| Phase | Parts | Examples |
|---|---|---|
| `start` | Safe while older versions still run | add a table, add a nullable column, create a sync trigger, copy values |
| `finish` | Break older versions | drop a column, set `not null`, tighten a constraint, remove a sync trigger |

- A part is in phase `start` unless it is marked `phase: finish`. **[decided]**
- **A project can switch rolling upgrades off and keep its snippets** ([M7.13](../specs/m7-13-switching-rolling-upgrades-on-and-off.md)). Without `ha.enabled`, `phase: finish` is read and means nothing; the build says so once, for all such parts. The script without phases stops, before it changes anything, on a database that a rolling upgrade has started and not finished: such a database still holds what only the phase `finish` takes away. At its end it keeps the key `phase` of the meta table in step where a database has it, so that the project can switch on again. **[direction]**; the way was tried on three projects, see the [journal](../journal/2026-12-23-m7-13-switching-rolling-upgrades-on-and-off.md).
- **The first rolling upgrade needs a database that holds the fingerprint of a release of the range.** A database that ran another script, one from before the first release with rolling upgrades for example, gets one upgrade with the application stopped. The message of the refused phase `start` names the compatible releases.
- There is one migration script. The runner chooses the phase: `start`, `finish` or `all`. **[direction]**
- Without a phase the script does everything: start parts and finish parts. This is `all`. **[decided]**
- `start` and `finish` are given explicitly, for a rolling upgrade. An application that runs the script at its own start during a rolling upgrade must pass `start`. **[decided]**
- `start` never runs a finish part. Only `finish` declares that older versions are gone. **[decided]**
- There is no registry of running application instances, because the application has no way to sign off. **[decided]**
- A part that fails is retried on the next run. Nothing after the failed part runs. **[decided]**
- `finish` runs all pending finish parts, never a selection. It refuses while a start part is pending or failed. **[direction]**
- A failed `finish` must be completed before the next `start`. **[direction]**
- `all` is `finish` for what is pending, followed by the remaining snippets in order. **[direction]**

```text
migace-runner ...                 # everything, for an upgrade with the application stopped
migace-runner --phase start  ...   # rolling upgrade: before or while new instances roll out
migace-runner --phase finish ...   # rolling upgrade: when no old instance is left
```

## Who assigns the phase

- The zero-downtime check finds parts that break an older version. Such a part must be in phase `finish`. The build says so, and `mig make` writes the marker itself. **[direction]**
- Actions carry their phases. `column-rename: { table: customer, from: mail, to: email }` is one part in one snippet. The compiler generates start steps (add `email`, create the sync trigger, copy values) and finish steps (drop the trigger, drop `mail`). This replaces an expand snippet in one release and a contract snippet in the next. **[direction]**, built with [M7.12](../specs/m7-12-the-new-version-before-finish.md) for `column-rename` and for `drop column`: a step of a part can be of the phase `finish` while the part is of the phase `start`, and the ledger has the part once. What the rename does step by step, its names and its limits are in the [journal](../journal/2026-12-23-m7-12-the-new-version-before-finish.md) and in the note of the construct. Since [M7.17](../specs/m7-17-the-chart-after-the-report.md) the indexes and unique constraints of the new column are read from `schema/` at the build and built with `concurrently` while the column is empty, a column with a check constraint or a computed index is refused unless the author prepared the new column by hand, and every index of a `start` part is built without blocking writes; see the [journal](../journal/2026-12-25-m7-17-the-chart-after-the-report.md).

## State of a database

The state of a database is a pair: the release up to which start parts are applied, and the release up to which finish parts are applied.

```text
              started up to (L)
finished (K)    1       2       3       4
     1        (1,1) → (2,1) → (3,1) → (4,1)
     2                (2,2) → (3,2) → (4,2)
     3                        (3,3) → (4,3)
     4                                (4,4)
```

`start` moves right along a row. `finish` drops from anywhere in a column to the diagonal. With release lines, both values are releases in the graph that `based-on` describes.

Whether `start` refuses when the last finished release is older than `compatible-with` is **[open]**. With the limit, a customer with an old unfinished upgrade must run `finish` first. Without it, every supported release needs its own deferred test chain.

## The proof with `<=`

**[decided]** by the project owner on 22 December 2026, see [Answers after M7.5](../decisions/answers-after-m7-5.md): the proof compares after `start` with `<=` and after `finish` with `==`. The check is made on the schema that the script really leaves, so it holds for native DDL too, and no analysis of statements has to guess what a statement does.

`old <= started` means: an application that was written for the schema `old` still works on the schema `started`. The rules are **[direction]**:

| In `old` | In `started` | |
|---|---|---|
| a table, a column | must exist, the column with the same type | reading and writing still work |
| a column that may be empty | must still accept empty | an old insert may leave it empty |
| a mandatory column | may be mandatory or not | |
| | a new table | allowed |
| | a new column | must accept empty or have a default: an old insert does not know it |
| a constraint | may be gone | |
| | a new check, unique or foreign key constraint on a table of `old` | not allowed in `start`: an old write may break it. It belongs in `finish`. |
| a value of an enum | must exist | new values are allowed |
| an index | anything | an index changes no result |

- A difference that breaks a rule fails the proof, with the part that caused it when the proof can tell, and the advice: mark the part `phase: finish`.
- The check of statements that the older design had (question 100, layer b) becomes a help for the author and for `mig make`, which marks the parts it knows. The proof with `<=` is what decides.
- The proof shows that the structure fits. It does not show that the data fits: when a new instance writes `email` and an old one reads `mail`, the two columns must be kept equal between `start` and `finish`. That is the work of the actions that carry both phases.
- `old` is the last state on which `finish` ran. **[decided]**
- **The proof builds `old` itself.** **[decided]** as the way, **[direction]** in the steps. No older `schema/` is kept. `mig test` goes from the baseline through the snippets anyway, and the release files say which snippets a release has. At the last release that went out, the proof keeps the state: the baseline of the `<=` check. From there it runs only the `start` parts of the later snippets and compares after every snippet: `kept state <= state now`. A failure names the snippet. Comparing after every snippet and not only at the end matters: older instances run during the whole `start`, and a part that drops something which a later part brings back would pass a check at the end. Then the `finish` parts run, and the result is compared with `schema/` by `==`, as today.
- **Views and functions are not in snippets,** so the walk does not give those of an older release. The release file records the name and the digest of the definition of every view and function. The proof checks that each of them is in the started state with the same digest. This is the rule that a view or function never changes in place, without a copy of a file. Since [M7.11](../specs/m7-11-releases-keep-what-they-shipped.md) the release file also keeps the text of the views, functions, procedures and triggers of its release, and the snippets as they were shipped (**[decided]**, [Answers after M7.5](../decisions/answers-after-m7-5.md), fourth round): a walk builds the state of its release from them, so it runs the released text of a snippet that was changed since, and it has the objects of that release, also one that `schema/` no longer has. The digests stay the check that none of them changed in place.
- **A view or function that goes for a time fails the proof.** **[direction]**, [M7.15](../specs/m7-15-corrections.md). A run drops the views and the functions with a body in SQL that use a column before the part that drops the column or changes its type, and brings back what `schema/` has at its end. With `ha.enabled` the application runs meanwhile: the build of the script reports such a part as an error, from the objects of `schema/`, for the snippets that a rolling upgrade can run, which are those that the HA baseline does not have (question 135); and a walk reads from the ledger what the run of a phase took away, also of what only the release had, and fails. In practice the walk finds it in the phase `start`: a change of a type or a drop of a column there breaks the release anyway, and in the phase `finish` another check stops the walk first (see the journal of M7.15).
- **The two passes.** **[decided]** From the HA baseline on: first pass, every snippet runs its `start` parts, and after each snippet `kept state <= state now` is checked. Second pass, from the first of these snippets again, every snippet runs its `finish` parts. After the last one the result is compared with `schema/` by `==`. (A state in the middle of the second pass cannot be equal to `schema/`, so `==` is checked once, at the end.) No part runs twice.
- **The new version before `finish`.** **[decided]** At the end of the first pass the proof also compares the other way: what `schema/` has must be in the started state (`schema/ <= started`, the owner's `>=`). So between `start` and `finish` both versions are proven: the old one after every part, the new one when `start` has ended. A plain rename fails this in either phase, which is right: for a time both columns are needed. Built with M7.12, with rows: the snippets up to the release of a walk insert their test rows on the way there, and the rows of `testdata` of the later snippets are inserted at the end of the first pass, written with the columns of `schema/` only. A row that the database refuses fails the walk.
- **A pair of columns that a trigger of MIG-Ace keeps the same** does not count against either version. **[direction]**, M7.12 choice 2. The reader reports the pair from the trigger; the comparison looks at the schema as an application meets it that knows one of the two names.
- **A rename with HA is several actions.** **[decided]** With `ha.enabled`, a rename of a column in MigQL becomes: at `start` the new column, a copy of the data, and a trigger that keeps the two the same for the writes of both versions; at `finish` the trigger and the old column go. A change of a type is made the same way, with a new column. The trigger belongs to MIG-Ace, is in no `schema/`, and is not reported by the tracking of triggers.
- **No silent default.** **[decided]** With `ha.enabled`, two things must be known, and a missing one is an error, never a guess:
  - the status of every release: the key `ha-relevant: true` or `false` in the release file (the name is provisional). `mig release` asks for it with HA enabled; a release file without it fails `mig test`. `true` means: instances of this release can be running when the next upgrade starts. A release that only reached a test environment is `false`.
  - the HA baseline: the setting `ha.baseline`, the oldest release from which a rolling upgrade is proven. `mig ha-baseline <release>` moves it. **[decided]**
- **One walk for each release in the range.** **[direction]** A database can be finished at any release with `ha-relevant: true` from the HA baseline on, and each gives another path: other `start` parts are still to run. So the proof makes the two passes once for each of them. That is why the range has a limit: more of them than `ha.max-releases` (default 7 **[decided]**) is a warning that tells the author to move the HA baseline.
- An existing view or function is never changed in a project with rolling upgrades; a change is a new one under a new name. **[decided]** The proof enforces it: a view or a function of `old` must be in `started` with the same definition. A new one is created at `start`; one that `schema/` no longer has is dropped at `finish`. A changed trigger is replaced at `start`; a statement of `schema/` with `-- @migace phase finish` in front is replaced at `finish`. **[decided]** for the prototype, to be looked at again.
- The simple checks of statements stay as warnings of the language server and as help for `mig make`: a drop, a rename, `not null`, a narrower type. **[decided]** that they stay small.

## What is proven

See [Upgrade-path simulation](../testing/upgrade-path-simulation.md). In short: after `start` the schema works for every supported older version and for the new one; after `finish` it equals the desired schema.

## Rollback

Until `finish` runs, the older application version can be started again, because the database is proven to work with it. **[direction]** There are no down migrations.

## Lock safety

PostgreSQL DDL takes table locks, and a waiting DDL statement blocks later queries. The compiler therefore uses lock timeouts with retries and the safe multi-step forms, for example for `set not null`. A lint rule flags statements that rewrite a table. **[direction]**

## In a cluster

The owner requires **[decided]**: `start` and `finish` attach easily to the states of a rollout in Kubernetes; `finish` is chosen correctly while containers of several versions run; two scripts never run at the same time; a run locks only where it must. What follows is the design of the review, **[direction]**.

**What exists.** The lock of a run is an advisory lock per schema, tried in a loop (see [Execution and ledger](execution-and-ledger.md)). It stops a second run and nothing else: the application reads and writes while a run works. Every part is its own transaction and takes the locks of its statement only; a part that waits for a lock gives up after `lock_timeout`, pauses and tries again, so that the queries of the application do not queue behind a waiting DDL statement. A second runner waits for the lock and then finds the fingerprint and does nothing.

**The state of the phases is in the database.** The meta table holds the fingerprint that was started last and the one that was finished last. The rules of the script:

| Call | Runs when | Otherwise |
|---|---|---|
| `start` of N | the database is finished at a state that N names as compatible, or is started or finished at N (then nothing is left) | stops: the upgrade before is not finished, or the path is not supported |
| `finish` of N | the database is started at N, or finished at N (nothing is left) | stops: `start` of N has not run |

So a container of an older version can never finish for a newer one, and a `finish` that is called twice or by several containers does its work once.

**How the calls attach.**

| State of the rollout | Call | Ways |
|---|---|---|
| before the first new pod serves | `start` | an init container with the runner; or a Job before the rollout (a `pre-upgrade` hook of Helm, a `PreSync` hook of Argo CD); or `migrateStart()` at the start of the application. Each is safe with many pods: the lock and the fingerprint decide. |
| while old and new pods run | the start check | an old pod accepts the started state of N, because N names its state as compatible. A new pod accepts it too. |
| after the last old pod is gone | `finish` | one Job after the rollout (`post-upgrade` hook, `PostSync` hook, or a step of the pipeline after `kubectl rollout status`). Not a pod at its start: a pod does not know whether older pods are left. |
| after `finish` | the start check | an old pod that starts now fails its check and never gets ready; the cluster does not send it requests. |

**What the database records, and what not.** The meta table holds the state of the *schema*: which script was started and which was finished. The script writes it in the transaction that ends the phase, so a killed run leaves the state before. It says nothing about which containers run. **[decided]** The database is never asked that, and there is no list of instances with a heartbeat.

**Which versions run: Kubernetes is asked.** **[decided]** for the principle, **[direction]** for the steps:

1. The pod template carries the fingerprint of the script that the image holds, as a label, provisionally `migace.openbrod.org/fingerprint`. The build writes the value; the Gradle plugin offers it.
2. `finish` of N first writes the state `finishing N` into the meta table, in a transaction of its own. From then on the start check of an older version fails, so no older pod can become ready behind the back of the next step.
3. It lists the pods of the application through the API of the cluster, by a label selector, in the namespaces that the project names. Every pod counts that is not ended: pending, running, not ready, terminating.
4. It goes on only when every such pod carries the fingerprint of N. A pod with another fingerprint, a pod without the label, an answer that cannot be read and a missing right each stop it: no information means no `finish`. The message names the pods and their versions, the lowest first. The state goes back to `started N`.

**Which pods count.** **[decided]** that unrelated pods and the pods of another setup do not count; the names are **[direction]**.

- Every workload that uses the schema carries the label `migace.openbrod.org/setup: <name>`, on its pod template. The name is the name of the setup in `migace.yaml`, such as `bookshop`. `finish` selects by this label alone. A pod without it is unrelated. A pod of another application has another name.
- Among the selected pods the rule of no information holds: one without a fingerprint stops `finish`.
- The fingerprint is an annotation, `migace.openbrod.org/fingerprint`, not a label: the value of a label has at most 63 characters and no colon, and `s1:` with 64 hex digits has more.
- **A pod proves its own marks.** **[direction]** The pod template hands the label and the annotation to its container as environment variables, with the downward API of Kubernetes (`fieldRef` on `metadata.labels[…]` and `metadata.annotations[…]`); that needs no right. The start check of the application reads them. In a cluster (the variable `KUBERNETES_SERVICE_HOST` is there) and with rolling upgrades, the application does not start when a variable is missing, when the setup has another name, or when the fingerprint is not the one of the script in its own JAR. So every workload that has the start check is marked, and marked with the truth. The helper of the chart writes the variables.
- The weak point that is left is a workload that uses the schema without the start check, such as a report tool in another language. Nothing in the cluster shows it. A second look can: the sessions of the database (`pg_stat_activity`) show the address of every client, and an address that is no selected pod is a client nobody named. This works only without a connection pooler in between, and is an option, not the rule.

**What others do.** Looked up on 22 December 2026:

- `start` as a Job in a `pre-upgrade` hook of Helm is the common way; Helm waits for the Job before it rolls out pods. An init container in every pod is the other common way.
- For the second phase there is no common tool. Flagger calls a webhook after the promotion. The operator of OpenStack Keystone is the full form: expand, migrate, rolling update, contract, moved on by the end of each Job and by the readiness of the Deployment.
- Kubernetes recommends the labels `app.kubernetes.io/name`, `instance`, `version` and `part-of`; Helm sets `instance` to the name of the release. They name a chart, not a schema: two charts can share one schema. So the selection uses a label of its own.
- Nobody was found that reads the versions of the running pods before the second phase. The usual sign is the state of the Deployment. MIG-Ace reads both: every workload with the label must be rolled out completely (`observedGeneration`, `updatedReplicas` equal to `replicas`), and no other pod may be left.

**OpenShift and tight rules.** **[decided]** as a requirement:

- The Jobs run under the default rule of OpenShift (`restricted-v2`): any user id from the range of the namespace, no root, no capability, a file system that is read only except `/tmp`. The runner is a JAR and needs none of it. `npm run test:cluster` sets the same limits on every cluster, so that a breach shows without OpenShift.
- The rights are in the namespace alone: a ServiceAccount for the Job, a Role with `get` and `list` on pods, deployments and stateful sets, a RoleBinding. No right for the cluster.
- A project that may not grant even this, or whose pods may not reach the API of the cluster, uses the way of the pipeline (question 106 b).

**What MIG-Ace delivers and checks.**

- A Helm chart to include (a library chart) with the two Jobs, the ServiceAccount, the Role, the RoleBinding, and a helper that writes the label and the annotation into a pod template. The same as plain YAML for projects without Helm. The sample project of M9.4 uses it.
- The check of the setup runs at `start` already, so that a mistake shows before `finish` needs it: the right to list; at least one workload with the label of the setup; the annotation on every pod template; the image of the Job has the script of the fingerprint it names. Each failure names the object and the line of the instructions.

The limit: the cluster knows its pods only. An instance that runs elsewhere, in another cluster or outside any, is not seen; the project names what to ask, and the documentation says so.

**`finish` is a deliberate call.** **[direction]**, from the owner's idea. Nothing finishes by itself: the people who run the application say that the older version is gone, by starting the Job, by a step of their pipeline, or by a call into the application that runs `migrateFinish()`. This works on every platform. The look at the cluster is a veto on top of it, on by default in a cluster, and a project that cannot grant the rights switches it off; question 106.

**Who runs `start` in a cluster.** **[decided]** that all three ways are supported, [Answers after M7.5](../decisions/answers-after-m7-5.md), fourth round; the names are **[direction]**, [M7.14](../specs/m7-14-ways-to-run-start.md). The value `migace.start` of the chart: `init-container` (the default: an init container with the runner in every pod of the application; the pods are clones, and each may change the schema), `manual` (no object of the chart may change the schema; a host runs `start` and `finish` at the time of their choice, without a time limit, and a pod of a new release waits in an init container that runs the start check again and again with a user that may read the meta table only), and `job` (the Job of M7.10 that Helm runs before the release). `finish` is the same deliberate call in all three.

**A migration that fails with rolling upgrades disturbs no application that runs.** **[decided]**, same round. After a failed `start` the releases of the range start as before, because the state of a run of one phase has a key of its own; the new release is refused with the snippet and the part, and `start` goes on at that part when the cause is removed. After a failed `finish` the new release starts, since the fingerprint is its own from the mark of the phase on; an older release does not start any more, also after the failure, because `finish` may have removed what it needs. The start check says each of these in its own words. Tested on a real PostgreSQL in the server stage and, for each of the three ways, on a cluster.

**Tests.** The rules of the table, two runners at the same time, and a run next to a writing application are tested with several processes on a real PostgreSQL, in the stage of `npm run test:server`; that needs no cluster. The attachment to a rollout is tested on a real cluster with `npm run test:cluster`, which reads a kubeconfig. **[decided]** It may need Docker, it does not run in the workflow, it runs on the hardware of a developer; the owner's k3s is one such cluster.

## Triggers

**[decided]** MIG-Ace cannot prove that a changed trigger is compatible. It relies on the author, and it recommends to have no triggers. The mechanics stay: a changed trigger is replaced at `start`, the marker `-- @migace phase finish` moves it to `finish`.

Settings, names provisional:

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `ha.triggers.track` | boolean | `true` | MIG-Ace looks at every trigger in `schema/`. |
| `ha.triggers.allowed` | list of names | empty | Triggers the project has looked at and accepts. They are not reported. |
| `ha.triggers.unknown` | `ignore`, `warning`, `error` | `warning` | How a trigger that is not on the list is reported, in `mig compile`, `mig test` and the editor. |

The text of the message, short in the terminal and whole in the documentation:

**Why a trigger can break a rolling upgrade.**
- A trigger exists once. It fires for the writes of the old and of the new instances alike, and cannot exist in two versions side by side as a view or function can.
- Its change takes effect at one moment for all instances, not with the version of the application that expects it.
- Replaced at `start`, the new logic meets rows written by old instances that know nothing of new columns. Replaced at `finish`, the old logic meets the writes of new instances until then.
- No comparison of schemas shows whether its body is right for both. Only the author knows.

**Other reasons against triggers and business logic in the database.**
- The effect is hidden: nothing in the code of the application shows that a write does more than it says.
- The logic lives in two places and two languages, and the tests of the application do not cover the half in the database.
- Hibernate does not see what a trigger changed. An entity in memory is stale until it is read again.
- Data migrations and bulk writes fire triggers row by row: slow, and with effects the migration did not ask for.
- Triggers that fire other triggers, and their order, are hard to follow and to debug.
- The code is bound to one database product and is released apart from the application.

A trigger can still be the right tool, for example an audit record that must not depend on the application, or a rule for several applications on one schema. The list of allowed triggers is for these.
