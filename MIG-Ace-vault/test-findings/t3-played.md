# T3 played — rolling upgrades under load

Node 22.22.2 · Temurin 21 · product as of commit c53057b (no product file differs up to 1c4d4e1) · **engine: rootless Podman 4.9.3, not Docker** · kind v0.33.0 with node v1.34.11, one node, 4 GB · PostgreSQL in the cluster

Script: `tests/field/t3/upgrade-under-load.sh <way> small 50`, images by `tests/field/t3/build-releases.sh`. The sample application with 3 replicas, 1.3.0 to 1.4.0 (one additive part in `start`), the small variant, the load of T1 at 50 requests a second.

## The plain upgrade, the three ways

Failed requests, 99th hundredth and longest stretch without a successful write, for each window:

| Way | before | start and rollout | between | finish | after | Result |
|---|---|---|---|---|---|---|
| `init-container` | 0 · 8 ms · 599 ms | 0 · 8 ms · 662 ms | 0 · 9 ms · 460 ms | 0 · 8 ms · 258 ms | 0 · 7 ms · 660 ms | **Passed** |
| `init-container`, application and runs through PgBouncer in transaction mode as the script sets it up | 0 · 9 ms · 601 ms | 0 · 10 ms · 659 ms | 0 · 9 ms · 443 ms | 0 · 9 ms · 457 ms | 0 · 8 ms · 658 ms | **Passed** |
| `job` | 0 · 8 ms · 603 ms | 0 · 8 ms · 659 ms | 0 · 8 ms · 460 ms | 0 · 8 ms · 402 ms | 0 · 7 ms · 659 ms | **Passed** |
| `manual` | 0 · 10 ms · 602 ms | 0 · 10 ms · 660 ms | 0 · 9 ms · 462 ms | 0 · 11 ms · 225 ms | 0 · 6 ms · 661 ms | **Passed** |

In all four: no pod restarted, a further run found nothing to do, and the schema is that of a fresh install except for the order of columns (in `manual` also the rights that the play itself grants to the two roles). The stretch of about 660 ms is no pause of the upgrade: the quiet windows before and after it have the same one, and it comes from the times at which the load writes.

`manual` was measured while another program built releases on the same computer; its times are therefore an upper bound.

One play each. The first plays of `manual` and `job` ended in mistakes of my script (roles that `manual` expects, an account that `job` takes away); they say nothing about MIG-Ace and are not counted.

### A million rows, and more requests, product as of e4461cf

The same upgrade in the same cluster, `upgrade-under-load.sh <way> <variant> <rate>`. The grown variant has 1,000,000 order items, 250,000 orders and 200,000 reviews. Failed requests, 99th hundredth and longest stretch without a successful write:

| Way, variant, requests a second | Requests | before | start and rollout | between | finish | after | Result |
|---|---|---|---|---|---|---|---|
| `init-container`, grown, 50 | 7,749 | 0 · 53 ms · 462 ms | 0 · 52 ms · 661 ms | 0 · 52 ms · 460 ms | 0 · 51 ms · 440 ms | 0 · 51 ms · 658 ms | **Passed** |
| `job`, grown, 150 | 22,871 | 0 · 50 ms · 219 ms | 0 · 49 ms · 228 ms | 0 · 49 ms · 195 ms | 0 · 48 ms · 129 ms | 0 · 49 ms · 199 ms | **Passed** |
| `manual`, grown, 150 | 23,094 | 0 · 48 ms · 223 ms | 0 · 48 ms · 226 ms | 0 · 49 ms · 170 ms | 0 · 52 ms · 151 ms | 0 · 49 ms · 202 ms | **Passed** |
| `init-container`, small, 200 | 30,995 | 0 · 7 ms · 166 ms | 0 · 7 ms · 166 ms | 0 · 6 ms · 156 ms | 0 · 8 ms · 110 ms | 0 · 7 ms · 161 ms | **Passed** |

No pod restarted, a further run found nothing to do, and the schema is that of a fresh install except for the order of columns. The upgrade cannot be seen in the numbers: the quiet windows have the same ones. With more requests the stretch without a write gets shorter, which confirms that it comes from the times at which the load writes. One play each. The change of this release is small, one additive part; the heavy changes on a million rows are below, without a cluster.

The first of these plays and a part of the second ran on a node without its memory limit: Podman forgets a limit given with `podman update` when the node is restarted, and the play that restarts the node had done so. The tools set it again now.

## What happens around the upgrade

`EVENT=<name> tests/field/t3/upgrade-under-load.sh <way> small 50`, everything else as above. The numbers are those of `start` and the rollout; in every other window of every play no request failed and the 99th hundredth was 25 ms or less.

| Play | failed | p99 | longest stretch without a write | Result |
|---|---|---|---|---|
| A report has read the table that `start` needs and stays open for 45 s; `init-container`, 2 plays | 0 | 4099 and 3973 ms | 3654 ms in the first | **A finding:** [the application stands still every other five seconds](2026-12-31-start-behind-a-report-stops-the-application.md). The upgrade goes on by itself afterwards. |
| The same with `job` | 0 | 4044 ms | 3695 ms | The same finding |
| A transaction has changed a row of that table and stays open for 45 s; `init-container` | 0 | 4129 ms | 3500 ms | The same finding |
| A pod of the old version is deleted two seconds after `start` began | 0 | 15 ms | 661 ms | **Passed** |
| The deployment is scaled from 3 to 5 two seconds after `start` began | 0 | 11 ms | 660 ms | **Passed**, five pods, no restart |
| `finish` is called while old pods run | 0 | 13 ms | 660 ms | **Passed.** The job fails and names the deployment, each old pod with its release, and says that its mark is taken back. The real `finish` later goes through. |
| PostgreSQL is killed two seconds after `start` began and comes back | 6 of 3699 | 14383 ms | 15493 ms | **Passed** for MIG-Ace: the requests failed and waited while there was no database, for about 13 s. The kill met `start`: its init container ended with an error, Kubernetes started it again after 19 s, and it did its one part and went on. The rollout, `finish` and the comparison went through without a hand. |

All seven ended with the schema of a fresh install except for the order of columns, and with nothing left to do. One play each where nothing else is said.

### Again with the product as of c0b5d4a: things that die, and the way back

The same script and load, the images built anew, windows of 12 s before and after. One play each. **In all six no request failed.** At the end of each the schema was that of a fresh install, except for the order of columns, no pod of the application had restarted, and a further run found nothing to do.

| Play | Requests | failed | p99 in the window of the event | Result |
|---|---|---|---|---|
| `init-container`: the run waits for a table that a report holds, and its pod is killed | 7,097 | 0 | 3208 ms, by the report | **Passed.** The next pod says that the run before it ended without a word, goes on and ends the phase. |
| `job`: the same | 7,023 | 0 | 3644 ms, by the report | **Passed.** The Job is not started again by itself, and Helm ends with `BackoffLimitExceeded`; `helm upgrade` again goes on, as `host/kubernetes.md` says. |
| The pod of `finish` is killed as soon as it runs | 7,022 | 0 | 7 ms | **Passed.** The Job counts as failed, a second one ends the phase. Whether the first had begun its work was not looked at. |
| Two Jobs of `finish` at the same moment | 5,946 | 0 | 6 ms | **Passed.** One marks the database, the other says "Nothing to do." |
| Rollback of the deployment after `start`, 10 s of the old release alone, and forward again | 10,803 | 0 | 8 ms | **Passed** |
| Rollback of the deployment after `finish` | 7,552 | 0 | 7 ms | **Passed.** The old pod does not start; its log names both releases and says that there is no way back. The three new pods go on serving. |

The 99th hundredth of the first two is [the known finding](2026-12-31-start-behind-a-report-stops-the-application.md): the application stands still while `start` waits behind a report.

### The network and the node, product as of e4461cf

The images built anew. A report holds the table `book` for 20 s, so that `start` waits in the middle of its part when it happens. One play each.

| Play | Requests | failed | What `start` did | Result |
|---|---|---|---|---|
| The database is cut off for 30 s: every packet to it is lost, nothing is closed; `init-container` | 7,749 | 39, all during the cut | It kept its session, did its part after the cut and ended | **Passed.** The first write went through less than a second after the cut. |
| The same with `job` | 7,625 | 85, all during the cut | The same | **Passed** |
| The only node is restarted, and with it everything, also the database; `init-container` | 8,670 | 2,593, while there was no node and no database, for about 65 s | The pod came back by itself and said "The run before this one ended without a word […] This run goes on where it stopped" | **Passed.** The rollout went on without a hand. |
| The same with `job` | 8,540 | 2,522, for about 63 s | The Job failed with the node | **Passed.** `helm upgrade` went through at the fourth try, when the database was there again. |

In all four `finish` went through, the schema was that of a fresh install except for the order of columns, and a further run found nothing to do. After the restart with `init-container`, Helm itself refused every further `helm upgrade` with "another operation (install/upgrade/rollback) is in progress". That is the state of Helm and not of MIG-Ace; the pages do not mention it.

## The rules are tight

`TIGHT=1 tests/field/t3/upgrade-under-load.sh`, kind on rootless Podman, Kubernetes 1.34.11, three replicas, product as of e4461cf, 20 requests a second. All of this at once:

- the namespace enforces the level `restricted`;
- every pod runs with a user id that no image names, 54321, and has limits of memory and processor;
- the application is `bookshop_app`, which may only read and write rows, made with the statements of the page of the rights;
- a network policy lets the pods reach their namespace and the names, and not the API of the cluster; so `migace.clusterCheck` is `false`, as the page of OpenShift says.

| Way | Requests | Failed | Longest request | Result |
|---|---|---|---|---|
| `init-container` | 2,659 | 0 | 178 ms | **Passed** |
| `manual` | 2,659 | 0 | 186 ms | **Passed** |
| `job` | 2,739 | 0 | 154 ms | **Passed** |

Each time the schema was that of a fresh install except for the order of columns, and a further run found nothing to do. The statements of the page were enough: the application of the new release worked at once.

**The same policy with the question to the cluster left on:** `finish` was refused after about 15 seconds, took its mark back and said "The API of the cluster cannot be reached: HTTP connect timed out." The old release could go on. As the page says: no information means no finish.

What this does not show: the long user ids of OpenShift, which a cluster without root cannot give; for `job`, the Job of `start` with the foreign user id, because the hooks of Helm do not pass the filter that writes it in; and OpenShift itself. The network of kind lets a new pod reach everything for up to a second before the policy holds. In the first of these plays `finish` asked in that second and got its answer, so `finish` now waits five seconds there.

## The heavy changes on tables of a million rows

`tests/field/t3/heavy.mjs`, no cluster: rootless Podman, the server writing to the disk as in production, product as of e4461cf. Every table of the tree of T7 with a million rows (577 MB), and the mock application of the old and of the new release, each with its rate. For each upgrade 10 s of the old one, `start`, 8 s of both, `finish`, 10 s of the new one. **141,688 requests, 0 failed, and no stretch without a write above 0.8 s.** After each of the 16 upgrades the untouched rows, every written value and the schema were right, and nothing was left behind.

| PostgreSQL | Way | Requests a second, each | Longest `start` | Longest request | Longest stretch without a write |
|---|---|---|---|---|---|
| 18 | 1.0.0 → 1.1.0 → 2.0.0 → 2.2.0 → 2.3.0 → 3.2.0 → 3.3.0 | 60 | 13 s | 704 ms | 231 ms |
| 15 | the same | 300 | 14 s | 1085 ms | 92 ms |
| 17 | several releases in one go: 1.0.0 → 2.3.0 → 3.3.0 | 150 | 22 s | 981 ms | 238 ms |
| 16 | the same | 300 | 22 s | 1004 ms | 801 ms |

| Change | Time of the part |
|---|---|
| A column renamed, in 11 steps with the copy | 6 to 18 s |
| A data part over the whole table, in portions of 5000 | 5 to 6 s |
| Empty rows filled by one statement, 250,000 rows | 1.3 to 3.3 s |
| An index, a reference, a check, NOT NULL, a column with a default, a column or a table dropped | at most 1.7 s |

- **In quiet and in `start` the 99th hundredth is the same** (43 to 56 and 45 to 57 ms), but for three jumps over several releases: 72 ms in one from 1.0.0, 191 and 701 ms in the two from 2.3.0.
- **The longest requests have one cause that the script names itself:** `mig make` wrote the filling of `customer.email` as one `update` without `batch`. It holds every changed row until it commits. On a table ten times as large that would be ten times as long; the comment in the script and the page on data migrations say what to do.
- **Not in these plays:** an application that changes several rows in one transaction. That one [runs into deadlocks](2026-12-31-start-and-the-application-end-in-deadlocks.md).
- The view `v_top_customers` needs more than 100 ms on such tables and was left out of the load. One play of each way.

### Seven minutes in each state

The same way 1.0.0 → 1.1.0 → 2.0.0 → 2.2.0 → 2.3.0 → 3.2.0 → 3.3.0 on PostgreSQL 18, 100,000 rows in each table, 60 requests a second from each release, and seven minutes instead of ten seconds before `start`, between the phases and after `finish` (`LONG=420`): two hours and ten minutes. **605,998 requests, 0 failed, the longest 230 ms.** Rows, written values, schema and leftovers were right after each of the six upgrades.

What could grow was looked at 18 times, at the end of each window:

- **Sessions:** 2 to 4 while one release runs, 6 to 8 while two do, and back again each time. No idle session held a lock.
- **The ledger:** 368 kB after the install, 448 kB after six upgrades. It grows with an upgrade and not with time.
- **Memory of the server:** 11 to 16 MB with one release, 20 to 25 MB with two, the same at the end as at the start.
- **No transaction stayed open:** the oldest snapshot was at most 5 transactions old.
- **The 99th hundredth** stayed at 63 to 69 ms in the long windows, before, between and after.

## What was left out, and why

- **In the cluster: a node that dies while others go on (this cluster has one), and the heavy changes of the tree of T7.**

# Rows in portions and transactions with several rows, 31 December 2026

Rootless Podman, PostgreSQL 15 to 18, product as of 0c224df, no cluster: `migace-runner` and an application of Node with `pg`.

| Play | Result |
|---|---|
| `start` changes a table in portions, and the application changes three rows of it in each transaction; 48 plays with four loads, 14 with 800,000 rows | **A finding:** [both sides end in deadlocks](2026-12-31-start-and-the-application-end-in-deadlocks.md). At the highest load `start` fails ten times in a row |
| Somebody holds one row for 14 s during the copy of a rename, on four versions of PostgreSQL | **A finding:** [the copy gives up for good after 5 s](2026-12-31-copy-of-a-rename-fails-at-a-row-that-is-held.md) |
| The same at a data part with `batch` | **Passed:** it waits, names the session, and goes on |
