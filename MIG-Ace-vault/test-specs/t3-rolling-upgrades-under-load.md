---
type: test-spec
status: open
---

# T3 Rolling upgrades in Kubernetes under load

## Goal

To know what an application and its users feel while a database is upgraded without downtime, in each of the three ways to run `start`, and to find every case in which the promise does not hold: a request that fails, a request that waits, a pod that does not come back, a database that ends wrong.

## The setting

The sample application with three or more replicas on the cluster in Docker, the grown bookshop of T1 in a PostgreSQL in the cluster, the load of T1 running from before the upgrade until ten minutes after `finish`. Each scenario in each way: `init-container`, `manual`, `job`.

## What counts as a finding

- any request that fails during an upgrade which the manual calls safe;
- a write that waits longer than five seconds;
- durations at the 99th hundredth above three times those of the quiet system for longer than thirty seconds;
- a stretch without a successful write longer than five seconds;
- a pod that restarts, or is not ready for longer than its rollout needs, without the log saying why in words a host understands;
- a database that differs from an installed one after `finish`;
- a step in which a host had to know something that neither a message nor a page said.

Write the numbers down also when they are within these limits.

## Scenarios to start with

**The plain upgrade.** Each release of T1 to the next, at three rates of load. Then two releases in one go.

**The heavy changes, each on a table of a million rows:** a column renamed; a mandatory column dropped; a column added with and without a default; an index and a unique constraint added; a data part in portions over the whole table; a view replaced by a new one under a new name.

**Something holds a lock.** A report that reads a table for five minutes while `start` needs that table. A transaction that somebody left open. `start` with and without a limit of tries.

**Things die.** One at a time, in the middle of `start` and in the middle of `finish`: the pod that migrates is killed; all pods of the new version are killed; a pod of the old version is deleted and has to come back; the PostgreSQL pod is restarted; the node is restarted; the network between the application and the database is cut for thirty seconds.

**The order goes wrong.** `finish` is called while old pods run, in each way, with the check of the cluster on and off. `finish` is called twice at once. `start` of the next release is called before `finish` of this one. A rollback of the deployment after `start`, and after `finish`. An old pod is started by hand after `finish`. The deployment is scaled up during `start`. A second application with another setup shares the namespace.

**The rules are tight.** The same with the limits of OpenShift on the namespace, with a user of the database for the application that may only read and write rows, and with a network policy that keeps the pods from the API of the cluster.

**Long.** A load of two hours over four upgrades in a row, with nothing else done. Does anything grow: connections, locks, the ledger, the memory of a pod?

## What to write down

For every scenario one line in the table of what was played, with the numbers of the measure of T1. Every finding with the record of the requests around it. A chart is welcome and not needed; the numbers are.
