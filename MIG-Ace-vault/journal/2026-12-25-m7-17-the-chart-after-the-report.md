---
type: journal
date: 2026-12-25
milestones: [M7.17]
---

# M7.17 The chart after the report

[M7.17](../specs/m7-17-the-chart-after-the-report.md) is in work. This note grows with every group of criteria.

## The rename of a column in two phases (AC-11 to AC-16)

Built. What a project sees is in the guide, [Zero-downtime upgrades](https://migace.openbrod.org/docs/zero-downtime), parts "Renaming a column" and "What MIG-Ace generates instead"; what the generator does is in `migql/constructs/column-rename/construct.md`.

### Can a script hold a statement that the runners send outside a transaction? (AC-15)

Yes, with the contract as it is. A statement has the attribute `outside-transaction`, a runner with autocommit sends it like any other, and the guard of the statement decides whether it is sent. The script has used this since M4.2 for `create index concurrently` of MigQL and since M4.7 for a `batch`. The step of a plan has `cleanup` for it: a try that did not end leaves a row `started` in the ledger, and the next run drops the invalid index before it builds again. So no runner changed, and the contract has no new kind of statement.

What `create index concurrently` cannot be is a statement that code in the database puts together: PostgreSQL refuses it in a function and in a `do`. That is why the indexes are read from `schema/` when the script is built.

### What is built

- **The order of the phase `start`** (AC-14): the new column; the function and the trigger; the indexes and unique constraints; the foreign keys, not valid yet; the copy in portions; the validation of the foreign keys; the mandatory rule in its four steps. The phase `finish` is one step, as before.
- **Indexes and unique constraints from `schema/`** (AC-15): `migql/generators/postgresql/column-indexes.ts` reads the statements of an install with PostgreSQL's parser: `create index`, the constraints of `create table` and of `alter table … add constraint`. An index counts when the new column is among its columns, also those of `include`, and no expression and no condition of it uses the column. Its text is taken from the word `on` as the author wrote it. A name that the statement does not give is the one that PostgreSQL chooses (`<table>_<columns>_idx`, `_key`), shortened as PostgreSQL shortens it; tried against PGlite.
- **Names between the phases**: `<prefix>n_` and 24 characters of the MD5 digest of the name in `schema/`. The old column may still hold that name. The phase `finish` gives the names of `schema/`.
- **Every index of a part of the phase `start`** (AC-15): `create index` of MigQL gets `concurrently`, and `alter table … add constraint … unique` becomes the index, built with `concurrently`, and the constraint from it.
- **The refusals** (AC-11): a check constraint that uses the column, and an index that uses it in an expression or in its condition. The catalog keeps the expressions and the condition of an index as trees; the step looks for the number of the column in their text (`:varattno <n> `). Tried on PGlite 18 and PostgreSQL 14.
- **The warning of the build** (AC-12): for a unique constraint and for a unique index of `schema/` that is `deferrable` or `nulls not distinct`.
- **The hints** (AC-16): `migql/src/constructs/generated-instead.ts` holds the four texts. The editor shows them as information at the operation (`migql.generated-instead`), `mig compile` prints them as `note:` once for a part, and a test holds that the page of the guide has the same words.

### The times (AC-14, AC-15)

`migql/test/server/indexes-while-writing.test.ts`: a table of a million rows with an index and a unique constraint on the column; a second session updates one row after the other with the old name of the column while the phase `start` runs. A third session asks every 5 ms whether the writer waits for a lock, and behind which statement. Measured on PostgreSQL 14 of this computer, three runs each:

| | The phase `start` | The longest write | Behind what it waited |
|---|---|---|---|
| Before: the indexes after the copy, built under the ordinary lock | 12.3 to 13.6 s | 887, 943, 994 ms | the build of the index |
| After: the indexes on the empty column, built with `concurrently` | 12.9 to 14.5 s | 106, 110, 137 ms | one portion of the copy, which holds its rows until it commits |

The steps of one run after the change: the column and the trigger 3 ms; the index 688 ms and the unique index 330 ms, during which no write waited; the copy 11.7 s; the mandatory rule 62 ms. An index of the author on the same table (`create index` in a part of the phase `start`): 0.5 s, 6,000 writes meanwhile, the longest took 2 ms.

The test fails when a write takes as long as the lock limit of a part, 5 s. The numbers are printed as lines `MEASURED`, so the log of the workflow has them for PostgreSQL 18.

A run of the same test next to the whole server stage once showed a write of 1,044 ms that waited for no lock: the disk was busy. The watcher of locks is there to tell the two apart.

### A build that is broken in the middle (AC-15)

The same file: a session that holds an old view of the database makes the build wait before its last step, when the index is in the catalog and not valid; the session of the run is ended there. The index stays, not valid, and the step stays `started`. The next run marks the try `abandoned`, drops the index, builds it, and does the ten steps behind it. `if not exists` alone would have kept the invalid index: the cleanup is what makes the second run right.

### The proof on PGlite

`mig test` runs these statements too. PGlite has one session, so its proof shows that they run and what they leave, not that nobody waits. The editor, which runs the parts of a snippet in one transaction, takes `concurrently` out of the statement, as it did before (`part-states.ts`).

### Choices of the session

Each of them is in question 150.

1. **How the author does it by hand** (AC-11). The criterion says: "a part that adds the constraint or the index for the new column, written by the author, then the rename, which takes what exists already". A constraint for the new column needs the new column. So the author's part adds the column too, and the rename takes a column that is there. It takes it only when it has the type and the collation of the old one and holds no value in any row: a rename to the name of a column with data would overwrite that data with the copy. Before M7.17 a new name that was taken was always an error.
2. **What "the author did it" means.** The rename cannot compare two conditions. It stops when the old column has a check constraint and the new one has none, and the same for an index with an expression or a condition. With one of each kind on the new column it goes on. The comparison with `schema/` at the end of `mig test` shows a constraint that is missing or wrong.
3. **The steps of a part follow from `schema/`.** A rename has one more step for every index. So the script of a later release can give a part that a database has run more steps, or fewer, and a step that the ledger does not know as done would run: the phase `finish` a second time. In a script with phases a part now counts as done when its last step is done, whatever number that step had (`migace_begin`). The script without phases is byte for byte what it was. Found by the scenario of the switching manual, whose walk from 1.3.0 failed.
4. **The plan of a release has the plain forms.** The way to a release is the past and runs in one go with nobody writing (`stopped` in the options of the compiler). The rename there is `alter table … rename column`, which keeps every index and constraint exactly, also those that `schema/` no longer has. With choice 3 the script of the working tree takes such a database.
5. **A database that jumps over releases.** The rename builds what the `schema/` of the newest release gives the column. A later snippet may have made the same index; then the phase `finish` of the rename drops its own one and keeps that one. The other direction is not solved: a later snippet that drops an index which the `schema/` of today no longer has finds no such index after a rename in phases. The walk of `mig test` from the older release fails with that message, so it does not ship unseen.
6. **Foreign keys** are still copied from the catalog, now as `not valid` before the copy and validated behind it, under a lock that lets everybody write. A foreign key that the author left not valid stays so.
7. **What is not built this way:** the index of a primary key that a part adds, the index of `unique` in `add column`, and an index in native SQL, which is sent as written. The guide says so for native SQL.
8. **A note of `mig compile` is for a snippet that no release has.** A released snippet would print it with every build for ever.
9. **`nulls not distinct` on a unique index** is lost like on a constraint, with the same warning. The criterion names the constraint only.

### Checks of this group

Not run on PostgreSQL 15 or newer here: this computer has 14, so the tests of the server stage were dry-run on it, and the workflow runs them on 18.

The series of deliberate breaks, `tools/break-series/breaks/m7-17.json`, in a copy: 78 breaks for this group, of which the first run noticed 76. The two that it missed: a unique constraint of another table inside `create table` counted for the column (no test had such a table), and a foreign key that is added without `not valid` (the result is the same, only the lock differs). Both have a test now, and the second run noticed them.

## The fingerprint file names the releases (AC-01)

- **The file has the format 3.** One more key, `release`, behind the fingerprint: the release whose file holds the fingerprint of the script. Where two releases have the same script, it is the one that no other is built on. A script that is built between two releases has no such key. The entries of `compatible` are objects now, `{ "release": "1.2.0", "fingerprint": "s1:…" }`; the name is the newest release with that fingerprint, as the script has named it since M7.13.
- **Every project gets `release`,** not only one with rolling upgrades: the file is the same for both.
- **The script** names a compatible release with its fingerprint in the message of a refused `start`, and names the release at which the database is in the message of a refused `start` or `finish` where it is on its list. It embeds the names of its list only: the script of a release is written before the release has a file, so a name outside the list would give the same project two scripts. A test holds that, after the first try broke the test "at a release it is the script whose fingerprint the release file holds".
- **The script does not know its own release.** Its text is fixed before the release file exists. So the notice "the database is started at s1:… again" keeps the fingerprint alone; the runner, which reads the fingerprint file, names the release of the run in the head of the list of pods.
- **The Java reader** no longer reads the file with a pattern: the JSON reader of the runner moved into the source set of the check, so the small artifact `migace-check` has one class more. A file of the format 2 is refused with the two numbers.
- **The reference runner and the contract** follow: the cases have the format 3, the case 45 an unknown format 4, and the new case 61 a file with every key, which a runner reads over.

Not changed: the message of the start check of an application ("the database holds the fingerprint …, and this build has …"). The criterion names the refused phases and the list of pods.

## The chart (AC-02, AC-03)

- **The strict check on a first install.** The value `migace.strictSetup` takes `true`, `false` and now `always`. With `migace.start: job` and `true`, the chart leaves `--strict-setup` out on `helm install`, where the Job runs before a workload carries the label; the Job then warns and installs. `always` keeps it, and such a first install fails. In the two other ways `true` holds on a first install too: the runner finds its workload.
- **The rights** are ordinary objects of the release in the ways `init-container` and `manual`.
- **Choice of the session: with `job` they are hooks under a name of their own, `<release>-migace-hook`.** Helm does not record a hook as an object of the release. An ordinary object with the name of one that a hook left cannot be installed: Helm stops with "exists and cannot be imported into the current release". With one name for both, a release that changes its way, or that was installed with the chart of before, would stop at its next upgrade. The command of the page for the way `job` names the new name.

The tests on a cluster are adapted: scenario 7 lists what is left in each way, and the strict check is tried in all three ways and with `always`. They are run at the end of the milestone; the report of the journal of M7.14 gets its three blocks from that run (AC-04).

## `mig ha enable` (AC-05 to AC-10)

Built as `cli/src/ha-enable-command.ts`, the command `ha` with the one word `enable`. `mig ha disable` answers with the place of the manual.

- **It tries in a copy.** The command copies the project folder, without `.git`, `node_modules`, `build` and `.migace/state`, into the folder for temporary files, makes its changes there with the functions of the commands of the manual (`writeProjectSetting`, the change of `ha-relevant` of `mig release`), and runs `mig test` on the copy. That is how "builds and runs the walks without writing anything" holds, with the code of the proof as it is. The cost: a project whose settings name a folder outside the project folder cannot be tried, and the command says so and names the manual.
- **The HA baseline.** The relevant releases are tried as the HA baseline from the oldest on. The first with which the proof passes is proposed; each one before it is in the plan as "left behind", with what the proof said: the errors of the build, or the first step that failed with the lines below it.
- **When the proof passes with none,** the command prints the reason for each and ends with the code 1. Nothing is written.
- **Every file or none.** The new texts are written next to their files first (`<file>.new`) and take their places only when all of them are there. A test makes the folder of the release files read-only and finds the project file unchanged.
- **Without a baseline of the dumps** the copy is tried with the build alone, the plan says that nothing is proven, and the proof after writing ends with its own error: the command ends with the code 1 then, and the project is switched on.
- **The name of the setup** is asked for in a terminal only, and not in a project that has one. Without a terminal and without `--name` the project gets none: it matters in a cluster only.
- **`--relevant none`** says that no release can be running; the plan has no HA baseline then.
- **The manual** has "With one command" before "By hand". The block of the command runs in a project of its own (the line `<!-- in a project of its own -->` above it), so the steps by hand that follow still start from a project without rolling upgrades. The acceptance test runs the command on the three projects: in the empty one it writes the switch alone, in the busy one the HA baseline is 1.2.0 with three walks, and in the bookshop it leaves 1.1.0 and 1.1.1 behind, because `20260615-0900-order-total-bigint` takes two views away for a time, and proposes 1.2.0.

## The run on a cluster (AC-04)

`npm run test:cluster:docker` on 2026-12-25: 33 tests, all pass, and the cluster with its images is removed. The three blocks of the report are in the [journal of M7.14](2026-12-23-m7-14-ways-to-run-start.md#the-three-points-again-after-m717).

Three things were found on the way:

- **The disk.** The first two runs started no pod: the computer had 15 GB free on a disk of 1.5 TB, which is under one percent, and one percent was the limit that the cluster of the tests had for a full disk. Kubernetes then gives the node the mark `disk-pressure` and schedules nothing. The limit is 2 GB now, a number and not a share (`KUBELET` in `tools/cluster/docker-cluster.mjs`, with a test).
- **A race in a scenario.** "Start fails in the middle", in the way `init-container`: after the cause was removed, the test deleted the pod of the new release, so that nobody has to wait for the pause of Kubernetes. In one run the init container started again by itself in that same second, went on, and its log went with the pod. The scenario waits for the restart now and deletes nothing. The ledger showed the right thing in both runs: the part failed, then done.
- **The words of the tests.** Two expectations of the list of pods still had the fingerprint alone.

What the transcripts show of AC-01 without a test asking for it: the message of a `finish` whose `start` has not run names the release of the database, "The database is started at 1.1.0 (s1:d1acf3e8…)", because the third build knows the second as its release 1.1.0.

## The deliberate breaks of the whole milestone

`tools/break-series/breaks/m7-17.json` has 135 breaks: 78 for the rename and the indexes, 25 for the fingerprint file, the names in messages and the chart, 32 for `mig ha enable`. All are noticed; the two that the first run missed are named above.

## Checks at the end

Run on the computer of the session on 2026-12-25, on the state that was pushed:

| Check | Result |
|---|---|
| `npm run lint` | clean |
| `npm test`, the fast stage | core 124, migql 2,666, postgresql 343, cli 662, tools 190, extension 14, scenarios 22: all pass |
| `npm run test:coverage`, both stages of the packages | 4,399 tests pass; lines 99.08 %, statements 99.03 %, branches 94.51 %, functions 99.18 % |
| The slow scenario of the manual | 9 pass |
| `./gradlew check` in `clients/java` | 224 tests pass, with the coverage limits |
| `npm run test:package` | 20 pass |
| `npm run test:vscode` | 19 pass |
| `npm run test:samples` | 13 pass |
| `npm run test:cluster:docker` | 33 pass |
| The server stage | dry-run on PostgreSQL 14 for the files that changed; the workflow runs it on 18 |

