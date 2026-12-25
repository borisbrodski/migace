---
type: journal
date: 2026-12-23
milestones: [M7.14]
---

# M7.14 Ways to run `start` in a cluster

The spec [M7.14](../specs/m7-14-ways-to-run-start.md) is **done**. This note says what is built, and has the report for the owner from real runs on a cluster: [Report for the owner](#report-for-the-owner). Question 118 waits for the owner; nothing of its points was changed.

## What is built

**An install into an empty database is a decision of the caller** (AC-10, AC-11, AC-13, and AC-12 without the chart).

- The script has the parameter `install`. On a schema without a ledger and without a table, a run without `install=yes` changes nothing and stops: "The schema public of the database shop is empty: it has no ledger of MIG-Ace and no table. This run does not install a new schema there, and changes nothing. If this is the database that the application is to start on, allow the install: the parameter install=yes, which a runner takes as --install and the Java API as installIfEmpty()." A database with a ledger ignores the parameter; an install that failed in the middle goes on without it.
- The Java runner takes `--install`. `MigAce.forSchema(…).installIfEmpty()` allows the install for `migrateIfRequired()` and `migrateStart()`.
- The start check tells an empty schema from one that has tables and no ledger, with one question to the catalog as before, and says how an install is allowed.
- The proof of `mig test` installs as before: every database of the proof is built by the proof (`INSTALLS` in `databases/postgresql/src/proof.ts`).
- The samples say it: the Spring Boot sample installs with `bookshop.database=install`, the plain one with `./migrate.sh … --install`; the tests of the samples start on an empty database with it, and one test of each shows the stop without it. These tests need PostgreSQL 15 and the network and were **not run on this computer**; the workflow runs them.

**The runner can wait** (the runner part of AC-02). `--wait` runs the check of `--check` again and again, every two seconds, until the database suits the script; it prints one line when it starts to wait and one for each change of what it sees, also while the database cannot be reached. `--wait-timeout <seconds>` ends the wait with the exit code 1; without it there is no limit. It sends nothing but the select of the check.

The script of every project changed once more (the parameter), and with it its fingerprint.

**The chart has three ways to run the phase start** (AC-01, AC-02 for the chart, AC-04, AC-08, AC-12, AC-14 without the cluster). The value `migace.start`:

- `init-container`, the default: the helper `migace.initContainers` gives every pod of the application an init container `migace-start` with the runner and `--phase start`. The pod runs with the service account of the chart (`migace.serviceAccountName`), so the check of the setup at `start` asks the cluster from inside a pod of the application and finds its own workload, also on a first install. No Job of `start`.
- `manual`: an init container `migace-wait` that runs `--wait` with the access `migace.wait` (a user that may read the meta table). No Job and no CronJob: no object of the chart names the user that migrates or its Secret.
- `job`: the Job of M7.10, and no init container.
- `migace.rolling: false` is for a project without rolling upgrades: the script runs whole, and there is no phase finish.
- `migace.install` is `auto` (the default: `--install` on `helm install`, not on `helm upgrade`), `always` or `never`.
- The application of the example has an access of its own (`database.user`, `database.passwordSecret`).
- The example has `values-automated.yaml` and `values-manual.yaml`.
- The plain YAML is that of the default way: `rbac.yaml`, `finish-cronjob.yaml`, `deployment.yaml` with the init container.

**A long part shows its progress while it runs** (AC-03, the runner). The Java runner passed the notices of a statement on when the statement had ended: a copy in portions said nothing for an hour and then everything at once. Now it reads the notices of the running statement once a second. The driver of PostgreSQL hands them over when they arrive: a test of the server stage measures it.

**A phase that fails in the middle** (AC-07, and AC-09 in the server stage), with the Java runner and its check on a real server: after a failed `start` the release before starts and the new one is refused with the snippet and the part; after the cause is removed, `start` goes on at the part that failed. After a failed `finish` the new release starts and the one before does not. Two messages of the start check were wrong and are corrected:

- After a failed `finish` the release before was told "The phase start … failed: …, part finish-2 … run the phase start". Now: "The schema "public" is being finished at s1:…: the phase finish of that migration script has begun, and it failed: 20260302-0900-book-indexes, part finish-2. This build has s1:…. A release that is older than the one that is being finished does not start any more: the phase finish may already have removed what it needs."
- On a database that a script without phases left, a failed first `start` gave the new release only the two fingerprints. Now it gets the snippet and the part there too.

## The tests on a cluster

`tests/cluster/ways.test.ts` plays seven scenarios in each of the three ways, on a cluster, with three replicas of the Spring Boot sample and a client that reads and writes through every upgrade (AC-05, AC-06, AC-09, AC-14). It writes what a host types and what is printed into `build/cluster-report/<way>.txt`. Two more tests install with `migace.strictSetup: true`, with the Job and with the init container (AC-08). The sample got a third state for it (`third()` in `tests/samples/rolling.ts`): a snippet with three parts of the phase `start` and three of the phase `finish`, whose middle parts insert a customer with a fixed key. A row with that key makes the part fail, and without it the part passes.

`npm run test:cluster:docker` ran all of it on a throwaway Kubernetes in Docker (k3s v1.34.1): 30 tests passed, and the run removed its container, its images and its folder again.

Findings on the way:

- **The proof refused the first idea for the part that fails.** A partial unique index in the phase `start` was to fail on two rows. `mig test` did not let it through: "The table book has the new unique index ux_book_first_edition. A write of the application may break it." This is the proof of M7.9 doing its work. An insert of a new row breaks no version, so both phases may have it.
- **A pod that goes is not a pod that is left.** After `helm uninstall --wait` the pods of the application were still listed for some seconds, because a pod waits a moment before it stops. The test waits for them before it lists what is left.
- **The database of the tests was ready too early, once.** The image of PostgreSQL starts a first server while it sets the database up, and stops it again. The readiness probe asked over the socket, got an answer from that first server, and the test sent its statements into the shutdown. The probe asks over TCP now, which only the real server answers.
- **Two namespaces in the same millisecond.** The name of a test namespace came from the clock alone. `describe.each` makes three at once, so they got the same name. The name has the way in it now.

## Report for the owner

Everything in the grey blocks is from the transcripts of one run of `npm run test:cluster:docker`, the last of 2026-12-23: the commands as a host types them, and the output as it was printed. It is shortened in three places only, each marked with `…`: the status block that Helm prints after every command (`NAME`, `LAST DEPLOYED`, …), the same line from several pods, and the front of a line in which Spring repeats its own exceptions before the message. The transcript shortens every fingerprint to eight digits; the real ones have 64. A line that starts with `#` is a note of the test, not output. `runner-pod.yaml` is the pod of the guide, [Running start and finish by hand](https://migace.openbrod.org/docs/kubernetes/#running-start-and-finish-by-hand), with the name and the arguments that stand behind the command. The namespace of the test is written as `shop`.

The three releases of the sample: the first has the fingerprint `s1:47522366…`, the second adds a column to `book` (`s1:ca06ce66…`), the third adds four indexes and two customers (`s1:8add85c9…`). "Automated" is `values-automated.yaml` (`migace.start: init-container`), "by hand" is `values-manual.yaml` (`migace.start: manual`).

### 1. A first install

**Automated.** One command. The first pod installs; the two others find nothing to do.

```text
$ helm upgrade --install bookshop ./bookshop --values values-automated.yaml --set image=migace-test-bookshop:first --set migace.image=migace-test-bookshop:first --set-string migace.fingerprint=s1:47522366… --wait --timeout 15m
Release "bookshop" does not exist. Installing it now.

$ kubectl get pods
NAME                          READY   STATUS    RESTARTS   AGE
bookshop-56d6858f9b-8f7sj     1/1     Running   0          16s
bookshop-56d6858f9b-bssv4     1/1     Running   0          16s
bookshop-56d6858f9b-tpwjr     1/1     Running   0          16s
postgresql-744b4b7c95-szw4x   1/1     Running   0          39s

# From the creation of a pod, by the clock of the cluster:
# bookshop-56d6858f9b-8f7sj: init container ended after 2 s, ready after 14 s
# bookshop-56d6858f9b-bssv4: init container ended after 2 s, ready after 14 s
# bookshop-56d6858f9b-tpwjr: init container ended after 3 s, ready after 15 s

$ kubectl logs <a pod of the application> -c migace-start
[pod/bookshop-56d6858f9b-8f7sj/migace-start] Nothing to do.
[pod/bookshop-56d6858f9b-8f7sj/migace-start] The schema "public" is up to date: s1:47522366….
[pod/bookshop-56d6858f9b-bssv4/migace-start] install, part 101-generated.sql: done
[pod/bookshop-56d6858f9b-bssv4/migace-start] Installed. Every snippet is recorded as included.
[pod/bookshop-56d6858f9b-bssv4/migace-start] Done: 5 steps ran.
… (3 more lines: the same from the other pods)
```

**By hand.** Three steps: the release, the install, and the right to read the meta table for the user with which the pods wait. The pods say what they wait for at each step.

```text
$ helm upgrade --install bookshop ./bookshop --values values-manual.yaml --set image=migace-test-bookshop:first --set migace.image=migace-test-bookshop:first --set-string migace.fingerprint=s1:47522366…
Release "bookshop" does not exist. Installing it now.

$ kubectl apply -f runner-pod.yaml   # install: java … org.openbrod.migace.Main --url … --user bookshop --schema public --install --packed

$ kubectl logs -f install
install, part 101-generated.sql: done
Installed. Every snippet is recorded as included.
Done: 5 steps ran.
The schema "public" is up to date: s1:47522366….

(the pod ended: Succeeded)

$ psql -c "grant select on mig_meta to bookshop_reader"
GRANT

$ kubectl get pods
NAME                          READY   STATUS      RESTARTS   AGE
bookshop-756b876db4-4nw9l     1/1     Running     0          23s
bookshop-756b876db4-nmwt4     1/1     Running     0          23s
bookshop-756b876db4-rvn2m     1/1     Running     0          23s
install                       0/1     Completed   0          20s
postgresql-744b4b7c95-hx88l   1/1     Running     0          36s

# From the creation of a pod, by the clock of the cluster:
# bookshop-756b876db4-4nw9l: init container ended after 9 s, ready after 22 s
# bookshop-756b876db4-nmwt4: init container ended after 9 s, ready after 22 s
# bookshop-756b876db4-rvn2m: init container ended after 9 s, ready after 22 s

$ kubectl logs <a pod of the application> -c migace-wait
Waiting until the database suits this release. Now: The schema "public" is empty: it has no ledger of MIG-Ace and no table. Nothing is installed there unless the caller allows it: MigAce.forSchema(...).installIfEmpty().migrateIfRequired() in the application, or the runner with --install.
Still waiting. Now: The fingerprint of the schema "public" cannot be read: the user of the connection has no select on the table mig_meta. The check needs usage on the schema and select on its table mig_meta.
The schema "public" is up to date: s1:47522366….
```

**With the Job.** One command. The Job runs before the release, so no workload carries the label of the setup yet, and the run warns.

```text
$ helm upgrade --install bookshop ./bookshop --set migace.start=job --set image=migace-test-bookshop:first --set migace.image=migace-test-bookshop:first --set-string migace.fingerprint=s1:47522366… --wait --timeout 15m
Release "bookshop" does not exist. Installing it now.

$ kubectl get pods
NAME                          READY   STATUS      RESTARTS   AGE
bookshop-6574fb6b86-58lgg     1/1     Running     0          13s
bookshop-6574fb6b86-q2mvk     1/1     Running     0          13s
bookshop-6574fb6b86-w75zx     1/1     Running     0          13s
bookshop-migace-start-mf2v8   0/1     Completed   0          17s
postgresql-744b4b7c95-8xqdd   1/1     Running     0          30s

# From the creation of a pod, by the clock of the cluster:
# bookshop-6574fb6b86-58lgg: ready after 12 s
# bookshop-6574fb6b86-q2mvk: ready after 12 s
# bookshop-6574fb6b86-w75zx: ready after 12 s

$ kubectl logs job/bookshop-migace-start
[pod/bookshop-migace-start-mf2v8/migace] warning: the phase finish would stop for this: No deployment and no stateful set in the namespace shop carries the label migace.openbrod.org/setup: bookshop on its pod template. On a first install there is none yet.
[pod/bookshop-migace-start-mf2v8/migace] install, part 101-generated.sql: done
[pod/bookshop-migace-start-mf2v8/migace] Installed. Every snippet is recorded as included.
[pod/bookshop-migace-start-mf2v8/migace] Done: 5 steps ran.
[pod/bookshop-migace-start-mf2v8/migace] The schema "public" is up to date: s1:47522366….
```

What a person had to know:

- Automated: nothing beyond the values of the chart. The Secret with the password has to exist; the chart names a value that is missing.
- By hand, before the install: that the application user needs rights on the tables that the install creates. No message says it, and no page did. The page says it now, with the two statements of default privileges.
- By hand, after the install: the grant on the meta table. The waiting pod says exactly this ("has no select on the table mig_meta"), and the page says it now too: the table does not exist before the install, so the grant cannot be part of the preparation.
- With the Job: that the warning is expected. The message says so itself ("On a first install there is none yet.").

### 2. An upgrade that goes well

**Automated.** One command. The client got answers of both releases and no error.

```text
$ helm upgrade --install bookshop ./bookshop --values values-automated.yaml --set image=migace-test-bookshop:second --set migace.image=migace-test-bookshop:second --set-string migace.fingerprint=s1:ca06ce66… --wait --timeout 15m
Release "bookshop" has been upgraded. Happy Helming!

# A client read and wrote all the time: answers: old=135 new=97 errors=0

$ kubectl get pods
NAME                          READY   STATUS      RESTARTS   AGE
bookshop-85fcd784d9-6rv94     1/1     Running     0          42s
bookshop-85fcd784d9-bxljn     1/1     Running     0          27s
bookshop-85fcd784d9-w22m9     1/1     Running     0          56s
client                        0/1     Completed   0          61s
postgresql-744b4b7c95-szw4x   1/1     Running     0          101s

# From the creation of a pod of the new release, by the clock of the cluster:
# bookshop-85fcd784d9-w22m9: init container ended after 1 s, ready after 14 s
# bookshop-85fcd784d9-6rv94: init container ended after 2 s, ready after 15 s
# bookshop-85fcd784d9-bxljn: init container ended after 2 s, ready after 15 s
```

**By hand.** The new pod waits and says for what; the host runs `start`; the rollout goes on by itself.

```text
$ helm upgrade --install bookshop ./bookshop --values values-manual.yaml --set image=migace-test-bookshop:second --set migace.image=migace-test-bookshop:second --set-string migace.fingerprint=s1:ca06ce66…
Release "bookshop" has been upgraded. Happy Helming!

$ kubectl logs <a pod of the new release> -c migace-wait
Waiting until the database suits this release. Now: The schema "public" is not at the state of this application: the database holds the fingerprint s1:47522366…, and this build has s1:ca06ce66…. Run the migration script of this build first.

$ kubectl apply -f runner-pod.yaml   # start-second: java … org.openbrod.migace.Main --url … --user bookshop --schema public --phase start --packed

$ kubectl logs -f start-second
20261222-1051-book-language, part book-add-column-language: done
Done: 1 step ran.
The schema "public" is up to date: s1:ca06ce66….

(the pod ended: Succeeded)

# A client read and wrote all the time: answers: old=136 new=95 errors=0

$ kubectl get pods
NAME                          READY   STATUS      RESTARTS   AGE
bookshop-7654c7fd94-ctd5c     1/1     Running     0          55s
bookshop-7654c7fd94-qh652     1/1     Running     0          38s
bookshop-7654c7fd94-ttnp8     1/1     Running     0          25s
client                        0/1     Completed   0          58s
install                       0/1     Completed   0          78s
postgresql-744b4b7c95-hx88l   1/1     Running     0          94s
start-second                  0/1     Completed   0          52s

# From the creation of a pod of the new release, by the clock of the cluster:
# bookshop-7654c7fd94-ctd5c: init container ended after 5 s, ready after 17 s
# bookshop-7654c7fd94-qh652: init container ended after 1 s, ready after 13 s
# bookshop-7654c7fd94-ttnp8: init container ended after 1 s, ready after 14 s
```

What a person had to know:

- Automated: that the log of the migration is in the init container, `-c migace-start`. The page says it now in the part "An upgrade".
- By hand: not to give `--wait` to `helm upgrade`, because Helm would wait for the pods, which wait for the host. No message says it; the page says it now. And that a pod of the runner keeps its name until it is deleted: a second try needs another name. The page says it now.

### 3. `start` fails in the middle

A customer with the key 1000001 is in the way of the second part of the phase `start`.

**Automated.** `helm upgrade` without `--wait` says "upgraded" at once; the pod of the new release shows `Init:Error`. Kubernetes starts its init container again and again, so the log is that of the try that runs or, with `--previous`, of the try before. The three pods of the release before serve, one is deleted and its replacement becomes ready. After the row is removed, the init container goes on at the part that failed.

```text
$ psql -c "insert into customer (id, name) values (1000001, 'in the way')"
INSERT 0 1

$ helm upgrade --install bookshop ./bookshop --values values-automated.yaml --set image=migace-test-bookshop:third --set migace.image=migace-test-bookshop:third --set-string migace.fingerprint=s1:8add85c9…
Release "bookshop" has been upgraded. Happy Helming!

$ kubectl get pods
NAME                        READY   STATUS       RESTARTS   AGE
bookshop-578f5bd46b-v8rkn   0/1     Init:Error   0          3s
bookshop-85fcd784d9-6rv94   1/1     Running      0          82s
bookshop-85fcd784d9-bxljn   1/1     Running      0          67s
bookshop-85fcd784d9-w22m9   1/1     Running      0          96s

$ kubectl logs <the pod of the new release> -c migace-start
20261222-1051-book-language, part book-add-column-language: already done
20261223-0900-book-indexes, part by-language: done
20261223-0900-book-indexes, part shop-customer: FAILED: duplicate key value violates unique constraint "customer_pkey"
About this part:
The shop buys for itself as this customer.
Inserts one row under a ROW EXCLUSIVE lock, which lets others read and write the table. After a failure the transaction is rolled back and the row is not there.
Stopped. Nothing after the failed part was run.
ERROR: 20261223-0900-book-indexes, part shop-customer: duplicate key value violates unique constraint "customer_pkey"
  Where: PL/pgSQL function inline_code_block line 4 at RAISE

$ kubectl delete pod bookshop-85fcd784d9-6rv94
pod "bookshop-85fcd784d9-6rv94" deleted from shop namespace

$ kubectl get pods
NAME                        READY   STATUS     RESTARTS      AGE
bookshop-578f5bd46b-v8rkn   0/1     Init:0/1   2 (15s ago)   19s
bookshop-85fcd784d9-bxljn   1/1     Running    0             83s
bookshop-85fcd784d9-q2fvj   1/1     Running    0             16s
bookshop-85fcd784d9-w22m9   1/1     Running    0             112s

$ psql -c "delete from customer where id = 1000001"
DELETE 1

$ kubectl delete pod bookshop-578f5bd46b-v8rkn
pod "bookshop-578f5bd46b-v8rkn" deleted from shop namespace

$ kubectl logs <the pods of the new release> -c migace-start
[pod/bookshop-578f5bd46b-49w2x/migace-start] The phase start of this script has run on this database: s1:8add85c9…. The phase finish is a run of its own.
[pod/bookshop-578f5bd46b-49w2x/migace-start] The schema "public" is up to date: s1:8add85c9….
[pod/bookshop-578f5bd46b-pfbn2/migace-start] 20261222-1051-book-language, part book-add-column-language: already done
[pod/bookshop-578f5bd46b-pfbn2/migace-start] 20261223-0900-book-indexes, part by-language: already done
[pod/bookshop-578f5bd46b-pfbn2/migace-start] 20261223-0900-book-indexes, part shop-customer: done
[pod/bookshop-578f5bd46b-pfbn2/migace-start] 20261223-0900-book-indexes, part by-author: done
[pod/bookshop-578f5bd46b-pfbn2/migace-start] Done: 2 steps ran.
… (3 more lines: the same from the other pods)

# A client read and wrote all the time: answers: old=0 new=312 errors=0

# From the creation of a pod of the new release, by the clock of the cluster:
# bookshop-578f5bd46b-pfbn2: init container ended after 2 s, ready after 15 s
# bookshop-578f5bd46b-p992v: init container ended after 2 s, ready after 14 s
# bookshop-578f5bd46b-49w2x: init container ended after 2 s, ready after 14 s

$ kubectl get pods
NAME                        READY   STATUS    RESTARTS   AGE
bookshop-578f5bd46b-49w2x   1/1     Running   0          25s
bookshop-578f5bd46b-p992v   1/1     Running   0          39s
bookshop-578f5bd46b-pfbn2   1/1     Running   0          54s
```

**By hand.** The run of the host ends with the failure; the waiting pod of the new release names the snippet and the part.

```text
$ psql -c "insert into customer (id, name) values (1000001, 'in the way')"
INSERT 0 1

$ helm upgrade --install bookshop ./bookshop --values values-manual.yaml --set image=migace-test-bookshop:third --set migace.image=migace-test-bookshop:third --set-string migace.fingerprint=s1:8add85c9…
Release "bookshop" has been upgraded. Happy Helming!

$ kubectl apply -f runner-pod.yaml   # start-third: java … org.openbrod.migace.Main --url … --user bookshop --schema public --phase start --packed

$ kubectl logs -f start-third
20261222-1051-book-language, part book-add-column-language: already done
20261223-0900-book-indexes, part by-language: done
20261223-0900-book-indexes, part shop-customer: FAILED: duplicate key value violates unique constraint "customer_pkey"
About this part:
The shop buys for itself as this customer.
Inserts one row under a ROW EXCLUSIVE lock, which lets others read and write the table. After a failure the transaction is rolled back and the row is not there.
Stopped. Nothing after the failed part was run.
ERROR: 20261223-0900-book-indexes, part shop-customer: duplicate key value violates unique constraint "customer_pkey"
  Where: PL/pgSQL function inline_code_block line 4 at RAISE

(the pod ended: Failed)

$ kubectl logs <a pod of the new release> -c migace-wait
Waiting until the database suits this release. Now: The schema "public" is not at the state of this application: the database holds the fingerprint s1:ca06ce66…, and this build has s1:8add85c9…. Run the migration script of this build first.
Still waiting. Now: The phase start of a migration script on the schema "public" failed: 20261223-0900-book-indexes, part shop-customer. Repair what that run reported, then run the phase start of the migration script of this build.

$ kubectl delete pod bookshop-7654c7fd94-ctd5c
pod "bookshop-7654c7fd94-ctd5c" deleted from shop namespace

$ kubectl get pods
NAME                        READY   STATUS     RESTARTS   AGE
bookshop-575d6747d9-tzxzs   0/1     Init:0/1   0          20s
bookshop-7654c7fd94-6r7gw   1/1     Running    0          15s
bookshop-7654c7fd94-qh652   1/1     Running    0          93s
bookshop-7654c7fd94-ttnp8   1/1     Running    0          80s

$ psql -c "delete from customer where id = 1000001"
DELETE 1

$ kubectl apply -f runner-pod.yaml   # start-third-again: java … org.openbrod.migace.Main --url … --user bookshop --schema public --phase start --packed

$ kubectl logs -f start-third-again
20261222-1051-book-language, part book-add-column-language: already done
20261223-0900-book-indexes, part by-language: already done
20261223-0900-book-indexes, part shop-customer: done
20261223-0900-book-indexes, part by-author: done
Done: 2 steps ran.
The schema "public" is up to date: s1:8add85c9….

(the pod ended: Succeeded)

# A client read and wrote all the time: answers: old=0 new=318 errors=0

# From the creation of a pod of the new release, by the clock of the cluster:
# bookshop-575d6747d9-tzxzs: init container ended after 23 s, ready after 35 s
# bookshop-575d6747d9-qw4zx: init container ended after 1 s, ready after 14 s
# bookshop-575d6747d9-ll2gs: init container ended after 2 s, ready after 14 s

$ kubectl get pods
NAME                        READY   STATUS    RESTARTS   AGE
bookshop-575d6747d9-ll2gs   1/1     Running   0          25s
bookshop-575d6747d9-qw4zx   1/1     Running   0          39s
bookshop-575d6747d9-tzxzs   1/1     Running   0          74s
bookshop-7654c7fd94-qh652   0/1     Error     0          2m27s
```

What a person had to know:

- Automated: that `helm upgrade` without `--wait` reports success before a pod has migrated, where the log is, and that just after a restart of the init container the log is empty and `--previous` has the failure. In one run of this day the log was empty at that moment. The page says all three now. And that the init container tries again by itself, after a pause that grows, so a host who has repaired the cause either waits or deletes the pod; the page says it.
- By hand: nothing more. The failure is in the terminal of the host, and the pod says what to do ("Repair what that run reported, then run the phase start of the migration script of this build.").
- In both: the client saw no error, and the release before could be restarted. Nothing had to be rolled back.

### 4. `finish` is called too early

A deployment `straggler` still runs the first release.

**Automated.**

```text
$ kubectl create job finish-too-early --from=cronjob/bookshop-migace-finish
job.batch/finish-too-early created

$ kubectl logs job/finish-too-early
[pod/finish-too-early-kvg7x/migace] The phase finish was refused. The mark is taken back: the database is started at s1:ca06ce66… again.
[pod/finish-too-early-kvg7x/migace] The phase finish does not go on, and its mark is taken back: the cluster does not show that every instance of the application runs this release.
[pod/finish-too-early-kvg7x/migace] These pods of the setup bookshop do not run the migration script of this run, s1:ca06ce66…:
[pod/finish-too-early-kvg7x/migace]   shop/straggler-7f967d4975-nxvk4  s1:47522366…  running
```

**By hand.**

```text
$ kubectl apply -f runner-pod.yaml   # finish-too-early: java … org.openbrod.migace.Main --url … --user bookshop --schema public --phase finish --packed

$ kubectl logs -f finish-too-early
The phase finish was refused. The mark is taken back: the database is started at s1:ca06ce66… again.
The phase finish does not go on, and its mark is taken back: the cluster does not show that every instance of the application runs this release.
These pods of the setup bookshop do not run the migration script of this run, s1:ca06ce66…:
  shop/straggler-7f967d4975-mzftr  s1:47522366…  running

(the pod ended: Failed)
```

Then the old pod is gone, and `finish` runs. The second release has no part of the phase `finish`, so there is nothing to do but the mark:

```text
$ kubectl delete deployment straggler
deployment.apps "straggler" deleted from shop namespace

$ kubectl create job finish-second --from=cronjob/bookshop-migace-finish
job.batch/finish-second created

$ kubectl logs job/finish-second
[pod/finish-second-n2zn7/migace] Nothing to do.
[pod/finish-second-n2zn7/migace] The schema "public" is up to date: s1:ca06ce66….
```

What a person had to know: that every Job of `finish` needs a new name, because a Job that ended keeps its name. The page says it now. The refusal names the pod, its namespace, its fingerprint and its state; see the point (d) below for what it does not name.

### 5. `finish` fails in the middle

A customer with the key 1000002 is in the way of the second part of the phase `finish`.

**Automated.** The pods of the new release serve, one is deleted and its replacement becomes ready. A pod of the release before does not start, also after the failure. After the row is removed, a second Job goes on at the part.

```text
$ psql -c "insert into customer (id, name) values (1000002, 'in the way')"
INSERT 0 1

$ kubectl create job finish-third --from=cronjob/bookshop-migace-finish
job.batch/finish-third created

$ kubectl logs job/finish-third
[pod/finish-third-btjv9/migace] 20261223-0900-book-indexes, part by-price: done
[pod/finish-third-btjv9/migace] 20261223-0900-book-indexes, part archive-customer: FAILED: duplicate key value violates unique constraint "customer_pkey"
[pod/finish-third-btjv9/migace] About this part:
[pod/finish-third-btjv9/migace] Returned books go to this customer.
[pod/finish-third-btjv9/migace] Inserts one row under a ROW EXCLUSIVE lock, which lets others read and write the table. After a failure the transaction is rolled back and the row is not there.
[pod/finish-third-btjv9/migace] Stopped. Nothing after the failed part was run.
[pod/finish-third-btjv9/migace] ERROR: 20261223-0900-book-indexes, part archive-customer: duplicate key value violates unique constraint "customer_pkey"
[pod/finish-third-btjv9/migace]   Where: PL/pgSQL function inline_code_block line 4 at RAISE

$ kubectl delete pod bookshop-578f5bd46b-49w2x
pod "bookshop-578f5bd46b-49w2x" deleted from shop namespace

$ kubectl get pods
NAME                        READY   STATUS    RESTARTS   AGE
bookshop-578f5bd46b-p992v   1/1     Running   0          62s
bookshop-578f5bd46b-pfbn2   1/1     Running   0          77s
bookshop-578f5bd46b-zcz5r   1/1     Running   0          16s

$ kubectl logs <a pod of the release before>   # the line of the cause
[pod/late-5bcb5fc886-vtfpn/main] Caused by: org.openbrod.migace.SchemaOutOfDateException: The schema of the connection is being finished at s1:8add85c9…: the phase finish of that migration script has begun, and it failed: 20261223-0900-book-indexes, part archive-customer. This build has s1:ca06ce66…. A release that is older than the one that is being finished does not start any more: the phase finish may already have removed what it needs.

$ psql -c "delete from customer where id = 1000002"
DELETE 1

$ kubectl create job finish-third-again --from=cronjob/bookshop-migace-finish
job.batch/finish-third-again created

$ kubectl logs job/finish-third-again
[pod/finish-third-again-vvlc8/migace] 20261223-0900-book-indexes, part by-price: already done
[pod/finish-third-again-vvlc8/migace] 20261223-0900-book-indexes, part archive-customer: done
[pod/finish-third-again-vvlc8/migace] 20261223-0900-book-indexes, part by-title: done
[pod/finish-third-again-vvlc8/migace] Done: 2 steps ran.
[pod/finish-third-again-vvlc8/migace] The schema "public" is up to date: s1:8add85c9….

# A client read and wrote all the time: answers: old=0 new=187 errors=0
```

**By hand.**

```text
$ kubectl apply -f runner-pod.yaml   # finish-third: java … org.openbrod.migace.Main --url … --user bookshop --schema public --phase finish --packed

$ kubectl logs -f finish-third
20261223-0900-book-indexes, part by-price: done
20261223-0900-book-indexes, part archive-customer: FAILED: duplicate key value violates unique constraint "customer_pkey"
About this part:
Returned books go to this customer.
Inserts one row under a ROW EXCLUSIVE lock, which lets others read and write the table. After a failure the transaction is rolled back and the row is not there.
Stopped. Nothing after the failed part was run.
ERROR: 20261223-0900-book-indexes, part archive-customer: duplicate key value violates unique constraint "customer_pkey"
  Where: PL/pgSQL function inline_code_block line 4 at RAISE

(the pod ended: Failed)

$ kubectl logs <a pod of the release before>   # the line of the cause
[pod/late-5bcb5fc886-p65xx/main] Caused by: org.openbrod.migace.SchemaOutOfDateException: The schema of the connection is being finished at s1:8add85c9…: the phase finish of that migration script has begun, and it failed: 20261223-0900-book-indexes, part archive-customer. This build has s1:ca06ce66…. A release that is older than the one that is being finished does not start any more: the phase finish may already have removed what it needs.

$ kubectl apply -f runner-pod.yaml   # finish-third-again: java … org.openbrod.migace.Main --url … --user bookshop --schema public --phase finish --packed

$ kubectl logs -f finish-third-again
20261223-0900-book-indexes, part by-price: already done
20261223-0900-book-indexes, part archive-customer: done
20261223-0900-book-indexes, part by-title: done
Done: 2 steps ran.
The schema "public" is up to date: s1:8add85c9….

(the pod ended: Succeeded)
```

What a person had to know: that a rollback is no way out here. The message of the old pod says why ("the phase finish may already have removed what it needs"), and the page has it under "When a migration fails". A Spring application wraps the message in three exceptions; the line shown is the last `Caused by:` of its stack trace. See the findings below.

### 6. An old pod starts after `finish`

A pod of the first release is started when the second release is finished. It does not become ready.

```text
$ kubectl logs <the pod of the release before>   # the line of the cause
[pod/late-5475bb8f86-l99lj/main] Caused by: org.openbrod.migace.SchemaOutOfDateException: The schema of the connection is not at the state of this application: the database holds the fingerprint s1:ca06ce66…, and this build has s1:47522366…. Run the migration script of this build first.
```

By hand it is the same line:

```text
$ kubectl logs <the pod of the release before>   # the line of the cause
[pod/late-5475bb8f86-c4h67/main] Caused by: org.openbrod.migace.SchemaOutOfDateException: The schema of the connection is not at the state of this application: the database holds the fingerprint s1:ca06ce66…, and this build has s1:47522366…. Run the migration script of this build first.
```

What a person had to know: where the message is in the log of a Spring application, which is the last `Caused by:` of the stack trace. The message itself names both fingerprints and says what to run.

### 7. The application is removed again

The list leaves out what the test itself put into the namespace and what every namespace has: the database, the client, and the service account `default`.

**Automated.**

```text
$ helm uninstall bookshop --wait
release "bookshop" uninstalled

$ kubectl get deployments,cronjobs,jobs,pods,serviceaccounts,roles,rolebindings -o name
role.rbac.authorization.k8s.io/bookshop-migace
rolebinding.rbac.authorization.k8s.io/bookshop-migace
serviceaccount/bookshop-migace

$ kubectl delete serviceaccount,role,rolebinding bookshop-migace
serviceaccount "bookshop-migace" deleted from shop namespace
role.rbac.authorization.k8s.io "bookshop-migace" deleted from shop namespace
rolebinding.rbac.authorization.k8s.io "bookshop-migace" deleted from shop namespace

$ kubectl delete jobs,pods -l app.kubernetes.io/name=migace
No resources found

$ kubectl delete pods -l app=by-hand
No resources found

$ kubectl delete jobs --all
No resources found
```

**By hand.** The pods that the host started stay too, with their logs.

```text
$ helm uninstall bookshop --wait
release "bookshop" uninstalled

$ kubectl get deployments,cronjobs,jobs,pods,serviceaccounts,roles,rolebindings -o name
pod/finish-second
pod/finish-third
pod/finish-third-again
pod/finish-too-early
pod/install
pod/start-second
pod/start-third
pod/start-third-again
role.rbac.authorization.k8s.io/bookshop-migace
rolebinding.rbac.authorization.k8s.io/bookshop-migace
serviceaccount/bookshop-migace

$ kubectl delete serviceaccount,role,rolebinding bookshop-migace
serviceaccount "bookshop-migace" deleted from shop namespace
role.rbac.authorization.k8s.io "bookshop-migace" deleted from shop namespace
rolebinding.rbac.authorization.k8s.io "bookshop-migace" deleted from shop namespace

$ kubectl delete jobs,pods -l app.kubernetes.io/name=migace
No resources found

$ kubectl delete pods -l app=by-hand
pod "finish-second" deleted from shop namespace
pod "finish-third" deleted from shop namespace
pod "finish-third-again" deleted from shop namespace
pod "finish-too-early" deleted from shop namespace
pod "install" deleted from shop namespace
pod "start-second" deleted from shop namespace
pod "start-third" deleted from shop namespace
pod "start-third-again" deleted from shop namespace

$ kubectl delete jobs --all
No resources found
```

**With the Job.** The Job of `start` of the last upgrade stays with its pod.

```text
$ helm uninstall bookshop --wait
release "bookshop" uninstalled

$ kubectl get deployments,cronjobs,jobs,pods,serviceaccounts,roles,rolebindings -o name
job.batch/bookshop-migace-start
pod/bookshop-migace-start-wsv2v
role.rbac.authorization.k8s.io/bookshop-migace
rolebinding.rbac.authorization.k8s.io/bookshop-migace
serviceaccount/bookshop-migace

$ kubectl delete serviceaccount,role,rolebinding bookshop-migace
serviceaccount "bookshop-migace" deleted from shop namespace
role.rbac.authorization.k8s.io "bookshop-migace" deleted from shop namespace
rolebinding.rbac.authorization.k8s.io "bookshop-migace" deleted from shop namespace

$ kubectl delete jobs,pods -l app.kubernetes.io/name=migace
job.batch "bookshop-migace-start" deleted from shop namespace
pod "bookshop-migace-start-wsv2v" deleted from shop namespace

$ kubectl delete pods -l app=by-hand
No resources found

$ kubectl delete jobs --all
No resources found
```

What a person had to know: that `helm uninstall` leaves the three objects of the rights, in every way; with the Job also the Job of `start`; by hand also the pods of the host. Helm says nothing about it. The page names each with its command. The Jobs of `finish` that were made from the CronJob went away with it. The database is not touched by any of this.

## How long a pod of the new version waits

Measured by the clock of the cluster in the same run, from the creation of a pod. The application itself needs about 12 seconds to start.

| Way | When nothing is to do | While it waits | What a host sees |
|---|---|---|---|
| `init-container` | The init container ends after 1 to 3 seconds; the pod is ready after 14 to 15. | The first pod of a release runs `start` and takes as long as the parts take. The others find it done and say so. | `kubectl get pods`: `Init:0/1`. `kubectl logs <pod> -c migace-start`: every part as it ends, and the notices of a long part while it runs. |
| `manual` | The same: 1 to 2 seconds, ready after 13 to 14. | Until a host has run `start`, without a limit unless `migace.wait.timeout` is set. In the run, where the test was the host and did not pause: 5 seconds in the upgrade that went well, 23 in the one whose `start` failed first, and 9 on the first install. The check runs every 2 seconds, so a pod goes on at most 2 seconds after `start` has ended. | `Init:0/1`, no restart. `kubectl logs <pod> -c migace-wait`: one line when the wait begins, one for every change of what the check sees. |
| `job` | No init container: ready after 12 seconds. | No pod of the new release exists before the Job has ended: Helm waits for it. | `helm upgrade` does not return; `kubectl logs job/bookshop-migace-start` has the run. When the Job fails, `helm upgrade` fails and nothing of the release changes. |

## The points of question 118

Nothing of these points was changed. For each, what the runs show.

**(b) The rights are hooks, and `helm uninstall` leaves them.** Side by side, what is listed after `helm uninstall` in each way:

| `init-container` | `manual` | `job` |
|---|---|---|
| serviceaccount, role, rolebinding `bookshop-migace` | the same, and the pods that the host started | the same, and `job.batch/bookshop-migace-start` with its pod |

The command that removes them is in the blocks of scenario 7: `kubectl delete serviceaccount,role,rolebinding bookshop-migace`. The rights are hooks for one reason: the Job of `start` runs before the release and needs them. With `init-container` and `manual` nothing runs before the release. Helm creates a ServiceAccount, a Role and a RoleBinding before a Deployment in any case.

**(c) The check of the setup on a first install.** Without the strict check the Job warns and installs (scenario 1, with the Job); the init container and the run by hand do not warn, because the workload exists when they run. With `migace.strictSetup: true`:

With the Job, the first install fails:

```text
$ helm upgrade --install bookshop ./bookshop --set migace.start=job --set migace.strictSetup=true --set image=… --wait --timeout 5m
Release "bookshop" does not exist. Installing it now.
Error: failed pre-install: resource Job/shop/bookshop-migace-start not ready. status: Failed, message: Job Failed. failed: 1/1

$ kubectl logs job/bookshop-migace-start
[pod/bookshop-migace-start-mlqpj/migace] The setup is not ready for the phase finish: No deployment and no stateful set in the namespace shop carries the label migace.openbrod.org/setup: bookshop on its pod template. On a first install there is none yet.
```

With the init container, it passes:

```text
$ helm upgrade --install bookshop ./bookshop --set migace.start=init-container --set migace.strictSetup=true --set image=… --wait --timeout 5m
Release "bookshop" does not exist. Installing it now.

$ kubectl logs <a pod of the application> -c migace-start
[pod/bookshop-7d98c4855c-jtnfj/migace-start] Nothing to do.
[pod/bookshop-7d98c4855c-jtnfj/migace-start] The schema "public" is up to date: s1:47522366….
[pod/bookshop-7d98c4855c-tg467/migace-start] install, part 101-generated.sql: done
[pod/bookshop-7d98c4855c-tg467/migace-start] Installed. Every snippet is recorded as included.
[pod/bookshop-7d98c4855c-tg467/migace-start] Done: 5 steps ran.
… (3 more lines: the same from the other pods)
```

**(d) The refused `finish` lists pods by fingerprint.** As it is printed today:

```text
$ kubectl logs job/finish-too-early
[pod/finish-too-early-kvg7x/migace] The phase finish was refused. The mark is taken back: the database is started at s1:ca06ce66… again.
[pod/finish-too-early-kvg7x/migace] The phase finish does not go on, and its mark is taken back: the cluster does not show that every instance of the application runs this release.
[pod/finish-too-early-kvg7x/migace] These pods of the setup bookshop do not run the migration script of this run, s1:ca06ce66…:
[pod/finish-too-early-kvg7x/migace]   shop/straggler-7f967d4975-nxvk4  s1:47522366…  running
```

With the names of releases it would read like this. This block is written by hand, it is **not** output; the names are those that the sample gives its first two states:

```text
These pods of the setup bookshop do not run the release of this run, 1.1.0 (s1:ca06ce66…):
  shop/straggler-7f967d4975-…  1.0.0 (s1:47522366…)  running
```

The run could know the names: since M7.13 the script holds the names of the releases it is compatible with, for the message of a refused `start`. The fingerprint file, which the runner reads, does not have them. A build between two releases has no name, and a pod of an unknown build has none either; for those the fingerprint stays.

**(a), (e), (f)** were not changed and showed nothing new. (a) The CronJob that never runs works as the handle of `kubectl create job --from`, and its Jobs go away with it. (e) A workload counts by the label on its pod template; the deployment `straggler` of scenario 4 was found that way. (f) `DeploymentConfig` was not tried: the cluster of the tests is not OpenShift.

## The three points again, after M7.17

[M7.17](../specs/m7-17-the-chart-after-the-report.md) built what the owner chose for the points (b), (c) and (d) on 24 December. The blocks below are from the transcripts of `npm run test:cluster:docker` of 2026-12-25, all 33 tests of which passed; they are shortened as the blocks above, and the status block of Helm is left out. The blocks of the points above stay as they were printed on 23 December.

**(b) What `helm uninstall` leaves.** In the ways `init-container` and `manual` the service account, the role and the role binding are ordinary objects of the release now. With `job` they are hooks, under a name of their own, `bookshop-migace-hook`.

Automated (`init-container`): nothing is left.

```text
$ helm uninstall bookshop --wait
release "bookshop" uninstalled

$ kubectl get deployments,cronjobs,jobs,pods,serviceaccounts,roles,rolebindings -o name
```

By hand (`manual`): nothing of the chart, only the pods that the host started.

```text
$ helm uninstall bookshop --wait
release "bookshop" uninstalled

$ kubectl get deployments,cronjobs,jobs,pods,serviceaccounts,roles,rolebindings -o name
pod/finish-second
pod/finish-third
pod/finish-third-again
pod/finish-too-early
pod/install
pod/start-second
pod/start-third
pod/start-third-again

$ kubectl delete pods -l app=by-hand
pod "finish-second" deleted from shop namespace
pod "finish-third" deleted from shop namespace
pod "finish-third-again" deleted from shop namespace
pod "finish-too-early" deleted from shop namespace
pod "install" deleted from shop namespace
pod "start-second" deleted from shop namespace
pod "start-third" deleted from shop namespace
pod "start-third-again" deleted from shop namespace
```

With the Job: the rights, which are hooks, and the Job of `start` of the last upgrade with its pod.

```text
$ helm uninstall bookshop --wait
release "bookshop" uninstalled

$ kubectl get deployments,cronjobs,jobs,pods,serviceaccounts,roles,rolebindings -o name
job.batch/bookshop-migace-start
pod/bookshop-migace-start-ndvhx
role.rbac.authorization.k8s.io/bookshop-migace-hook
rolebinding.rbac.authorization.k8s.io/bookshop-migace-hook
serviceaccount/bookshop-migace-hook

$ kubectl delete serviceaccount,role,rolebinding bookshop-migace-hook
serviceaccount "bookshop-migace-hook" deleted from shop namespace
role.rbac.authorization.k8s.io "bookshop-migace-hook" deleted from shop namespace
rolebinding.rbac.authorization.k8s.io "bookshop-migace-hook" deleted from shop namespace

$ kubectl delete jobs,pods -l app.kubernetes.io/name=migace
job.batch "bookshop-migace-start" deleted from shop namespace
pod "bookshop-migace-start-ndvhx" deleted from shop namespace
```

**(c) The strict check of the setup on a first install.** `migace.strictSetup: true` passes in all three ways. With the Job the chart leaves `--strict-setup` out on `helm install`, so the Job warns and installs:

```text
$ helm upgrade --install bookshop ./bookshop --set migace.start=job --set migace.strictSetup=true --set image=… --wait --timeout 5m
Release "bookshop" does not exist. Installing it now.

$ kubectl logs job/bookshop-migace-start
[pod/bookshop-migace-start-sd7x9/migace] warning: the phase finish would stop for this: No deployment and no stateful set in the namespace shop carries the label migace.openbrod.org/setup: bookshop on its pod template. On a first install there is none yet.
[pod/bookshop-migace-start-sd7x9/migace] install, part 101-generated.sql: done
[pod/bookshop-migace-start-sd7x9/migace] Installed. Every snippet is recorded as included.
[pod/bookshop-migace-start-sd7x9/migace] Done: 5 steps ran.
[pod/bookshop-migace-start-sd7x9/migace] The schema "public" is up to date: s1:492ce37a….
```

`migace.strictSetup: always` forces the check there too, and the first install fails, as it did with `true` before:

```text
$ helm upgrade --install bookshop ./bookshop --set migace.start=job --set migace.strictSetup=always --set image=… --wait --timeout 5m
Release "bookshop" does not exist. Installing it now.
Error: failed pre-install: resource Job/shop/bookshop-migace-start not ready. status: Failed, message: Job Failed. failed: 1/1

$ kubectl logs job/bookshop-migace-start
[pod/bookshop-migace-start-m9fcf/migace] The setup is not ready for the phase finish: No deployment and no stateful set in the namespace shop carries the label migace.openbrod.org/setup: bookshop on its pod template. On a first install there is none yet.
```

With the init container:

```text
$ helm upgrade --install bookshop ./bookshop --set migace.start=init-container --set migace.strictSetup=true --set image=… --wait --timeout 5m
Release "bookshop" does not exist. Installing it now.

$ kubectl logs <a pod of the application> -c migace-start
[pod/bookshop-6f89494d5b-gsrbk/migace-start] install, part 101-generated.sql: done
[pod/bookshop-6f89494d5b-gsrbk/migace-start] Installed. Every snippet is recorded as included.
[pod/bookshop-6f89494d5b-gsrbk/migace-start] Done: 5 steps ran.
[pod/bookshop-6f89494d5b-gsrbk/migace-start] The schema "public" is up to date: s1:492ce37a….
[pod/bookshop-6f89494d5b-ntxqn/migace-start] Nothing to do.
[pod/bookshop-6f89494d5b-ntxqn/migace-start] The schema "public" is up to date: s1:492ce37a….
[pod/bookshop-6f89494d5b-z9f9n/migace-start] Nothing to do.
[pod/bookshop-6f89494d5b-z9f9n/migace-start] The schema "public" is up to date: s1:492ce37a….
```

By hand, where the host gives `--strict-setup` to the run that installs, while the pods of the release wait:

```text
$ helm upgrade --install bookshop ./bookshop --values values-manual.yaml --set migace.strictSetup=true --set image=…
Release "bookshop" does not exist. Installing it now.

$ kubectl apply -f runner-pod.yaml   # install: java … org.openbrod.migace.Main --url … --user bookshop --schema public --phase start --strict-setup --install --packed
$ kubectl logs -f install
install, part 101-generated.sql: done
Installed. Every snippet is recorded as included.
Done: 5 steps ran.
The schema "public" is up to date: s1:492ce37a….

(the pod ended: Succeeded)
```

**(d) The refused `finish` names the release with the fingerprint.** The pod of the first release is listed as `1.0.0 (s1:492ce37a…)`: the fingerprint file of the second build names the release behind that fingerprint. The second build itself stands between two releases, so the head of the list names its fingerprint alone, and so does the notice of the script, which never knows its own release.

Automated:

```text
$ kubectl create job finish-too-early --from=cronjob/bookshop-migace-finish
job.batch/finish-too-early created

$ kubectl logs job/finish-too-early
[pod/finish-too-early-ls488/migace] The phase finish was refused. The mark is taken back: the database is started at s1:d1acf3e8… again.
[pod/finish-too-early-ls488/migace] The phase finish does not go on, and its mark is taken back: the cluster does not show that every instance of the application runs this release.
[pod/finish-too-early-ls488/migace] These pods of the setup bookshop do not run the migration script of this run, s1:d1acf3e8…:
[pod/finish-too-early-ls488/migace]   shop/straggler-665548d468-jfqpq  1.0.0 (s1:492ce37a…)  running
```

By hand:

```text
$ kubectl apply -f runner-pod.yaml   # finish-too-early: java … org.openbrod.migace.Main --url … --user bookshop --schema public --phase finish --packed
$ kubectl logs -f finish-too-early
The phase finish was refused. The mark is taken back: the database is started at s1:d1acf3e8… again.
The phase finish does not go on, and its mark is taken back: the cluster does not show that every instance of the application runs this release.
These pods of the setup bookshop do not run the migration script of this run, s1:d1acf3e8…:
  shop/straggler-665548d468-kjf7d  1.0.0 (s1:492ce37a…)  running

(the pod ended: Failed)
```

## What the coder would choose

1. **(b) Make the rights ordinary objects of the release, except with `migace.start: job`.** Then `helm uninstall` leaves nothing of the chart in the two ways that the owner asked for, and the page loses a paragraph. With the Job they stay hooks, and the page keeps the command.
2. **(c) Keep the check as it is, and in the way `job` leave `--strict-setup` out on `helm install`.** On a first install there is no older pod that `finish` could miss, so the strict check can only fail for a reason that is no mistake. The default way does not have the problem at all, which is one more reason for that default.
3. **(d) Print the name with the fingerprint where a name is known: `1.0.0 (s1:47522366…)`.** A host thinks in releases; the fingerprint is what proves it. It needs the names of the compatible releases in the fingerprint file (a new format of that file). Never the name alone: two builds can carry the same version.
4. **`init-container` as the default.** It needed the fewest steps in every scenario, it has no time limit of Helm, a failed `start` showed up at the pod that could not start, and the strict check passes on a first install, which it does not with the Job. `manual` cost three steps for the install and two for every upgrade, and each of them told the host what the next one was.
5. **New, and question 138 (a):** in the way by hand the pods of the host stay after they ended. A Job with `ttlSecondsAfterFinished` from a template of the chart (`kubectl create job --from` works for a CronJob only) would clean up after itself, but then an object of the chart would name the user that migrates, which `manual` avoids on purpose. The coder would leave it: the page says to delete the pod.

## More findings of the runs

- **The message of the start check is hard to find in the log of a Spring application.** It is there three times at the end of a line of 700 to 1,200 characters, behind the exceptions of Spring, and once as a line of its own: the last `Caused by:` of the stack trace, which the blocks above show. The sample could log the message as a line of its own before it fails. Not changed in this milestone; question 138 (c).
- **The second release has nothing to do in `finish`, and the run says "Nothing to do."** (question 138 (b)) That is true for the parts, but the run did something that matters: it marked the database as finished. A line of its own for it would tell the host that the older release is locked out from now on. Not changed.
- **In the way by hand, a pod of the release before was listed as `Error` just after a rollout**, once in this run (scenario 3, the last list) and in two runs before it. It is a pod that the rollout was taking away: three pods of the new release were ready, and the client saw no error. Most likely it is the Java process that ends with a code other than 0 on the signal of Kubernetes, seen in the moment before the pod is removed. That is an assumption; it was not looked into, and the two other ways did not show it.

## The series of deliberate breaks

`tools/break-series/breaks/m7-14-ways-to-run-start.json`: 42 breaks in the script, the proof, the Java runner, the start check and the templates of the chart. The first run noticed 40. Two got a test: `--wait-timeout` without `--wait` is a mistake of the call, and a chart that names no way gets the init container (the default stood in the values of the example only as far as the tests saw). Both breaks are noticed now.

## Checks

- Lint: clean.
- The fast stage: core 120, migql 2,533, postgresql 301, cli 694, tools 168, acceptance 17.
- The slow stage: 314.
- Coverage: lines 99.1 %, statements 99.07 %, branches 94.73 %, functions 99.28 %.
- The server stage, as a dry run on the PostgreSQL 14 of this computer: 82 passed, 1 skipped.
- The Java runner: `npm run test:java` passed.
- The cluster: `npm run test:cluster:docker`, 30 tests passed; after the last corrections of the transcript the file `ways.test.ts` ran once more alone, 23 passed. The report is made from that last run.
- Not run on this computer: the tests of the samples (`npm run test:samples`), which need PostgreSQL 15. The workflow ran them for the first two parts of this milestone and passed on Linux, Windows and macOS.
