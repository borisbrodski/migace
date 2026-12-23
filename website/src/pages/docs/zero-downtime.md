---
layout: ../../layouts/Doc.astro
title: Zero-downtime changes
description: Changing the schema while the application keeps running - compatibility between versions, the start and finish phases, renaming a column, and table locks.
lead: If your application must stay available during an upgrade, old and new versions run at the same time for a while. MIG-Ace checks that your schema changes allow this.
---

## The situation

Without downtime, an upgrade has two phases:

1. **Start.** The migration script runs its start phase. The application, still the old version, keeps serving customers. New application instances start, old ones stop, one after the other.
2. **Finish.** When no old instance is left, the script runs its finish phase.

Between the two phases, **old and new application versions work on the same schema**. So the start phase may only contain changes that the old version can live with. Everything else waits for the finish phase.

If you stop the application for every upgrade, you can skip this page. Started without a phase, the script does everything in one run.

## Which changes are safe

| Change in the start phase | Old version keeps working? |
|---|---|
| Add a table | yes |
| Add an optional column | yes, when the old version survives a [prepared statement whose result changes](#a-prepared-statement-whose-result-changes) |
| Add a mandatory column with a default value | yes, with the same condition |
| Add an index that is not unique | yes |
| Remove a constraint | yes |
| Make a mandatory column optional | yes |
| Add a value to an enum | yes |
| Add a mandatory column without a default | **no**, the old version cannot insert rows |
| Make an optional column mandatory | **no**, the old version may write an empty value |
| Take the default from a mandatory column | **no**, an insert of the old version may rely on it |
| Add a check, a unique constraint, a unique index or a foreign key to an existing table | **no**, a write of the old version may break it |
| Rename a column or a table | **no**, the old version uses the old name |
| Remove a column, a table, a sequence or a value of an enum | **no** |
| Change the type or the length of a column | **no** |

A change with **no** is still possible. It belongs in the finish phase, when the old version is gone.

Two of them MigQL splits over the two phases by itself, so that you write them once and without a phase: [`column-rename`](#renaming-a-column) and [`drop column`](#dropping-a-column).

The new version has a table of its own. It runs before the finish phase too, so what it needs must be there after the start phase:

| After the start phase | New version works? |
|---|---|
| A table, a column, a value of an enum or a sequence of `schema/` is still missing | **no**, the part that brings it belongs in the start phase |
| A column has another type than in `schema/` | **no** |
| A mandatory column without a default that `schema/` no longer has is still there | **no**, the new version cannot insert a row |
| A constraint that `schema/` no longer has is still there | **no**, a write of the new version may break it |
| A column, a table or an index that `schema/` no longer has is still there, and nothing forces a write to know it | yes |

### A prepared statement whose result changes

One thing the old version must be ready for when the start phase adds a column. PostgreSQL refuses a statement that a running instance has prepared and that returns all columns of the table, once per connection: `ERROR: cached plan must not change result type`. Hibernate runs into it with an `insert` into a table whose key the database generates, because the JDBC driver reads the key with `RETURNING *`; a `select *` does the same.

The test of MIG-Ace on a cluster found this: a few writes of the old pods failed in the second after the start phase. No comparison of schemas can show it, and the start-up check of MIG-Ace does not look at the settings of your connection. There are three cures. Choose one for every application that upgrades while it runs.

| Cure | How | What it costs |
|---|---|---|
| `autosave=conservative`, the one to try first | A setting of the JDBC driver, in the address of the database. The driver prepares the statement again and repeats it, and no request fails. | Inside a transaction the driver sets a savepoint before every statement, to be able to repeat it. That is one more round trip per statement in a transaction. |
| `prepareThreshold=0` | A setting of the driver too. No statement is prepared on the server, so no plan can go stale. | Every statement is planned again each time it runs. |
| Keys from a sequence | The application takes the key from a sequence before the insert, in place of an identity column. The driver then needs no `RETURNING *`. | A change of the entities and of the schema. A `select *` of your own can still fail. |

```text
jdbc:postgresql://postgresql:5432/bookshop?autosave=conservative
```

MIG-Ace itself sets no savepoint, in the script or in its checks. What your application or its driver does with savepoints is yours to decide.

## MIG-Ace proves this for you

Three things in the project say which versions can be running during an upgrade.

```yaml
# migace.yaml
ha:
  enabled: true
  baseline: 1.2.1
```

- `ha.enabled` turns the phases on.
- `ha.baseline` is the **HA baseline**: the oldest release from which a rolling upgrade is proven. `mig ha-baseline 1.2.1` writes it; `mig ha-baseline` alone shows it with the releases after it.
- Every release file says whether instances of the release can be running when the next upgrade starts: `ha-relevant: true` or `false`. `mig release 1.3.0 --ha-relevant` writes the key, and `--not-ha-relevant` is for a release that only reached a test environment. In a terminal `mig release` asks. On a release that exists, the same options change the key.

MIG-Ace assumes nothing here. With `ha.enabled`, a release without the key and a project without an HA baseline stop the build, with the command that sets what is missing.

A project that has releases and databases already switches on in a few steps, and can switch off again: [Switching rolling upgrades on and off](/docs/switching-rolling-upgrades/).

The releases with `ha-relevant: true` from the HA baseline on are the **range**. A database can be at any of them when the upgrade starts, so `mig test` makes one **walk** for each:

1. It brings the baseline to the release, with the test rows of the snippets up to it, and remembers the schema of that state. The rows are those that the old version wrote.
2. It runs the start phase of the script. After every part it compares: does an application that was written for the remembered schema still work? The first table above is what it checks.
3. At the end of the start phase it looks at the new version: does `schema/` find what it needs in the database, by the second table above? And it inserts the test rows of the snippets that came after the release, as the new version writes them: with the columns of `schema/` and without the ones that only the old version knows. A row that the database refuses fails the proof.
4. It runs the finish phase and compares the result with `schema/`, which must be equal.

The comparison looks at the schema that the script really leaves. So it holds for native SQL too, and nothing has to guess what a statement does.

```text
$ mig test
schema A   built from schema/                               ok
1.0.0      loaded from baselines/1.0.0/                     ok
1.0.0      migrated: 10 snippets, 22 parts                  ok
1.0.0      compared: A = B                                  ok
1.0.0      run again: nothing left to do                    ok
ha 1.2.1   at 1.2.1: baseline 1.0.0, 9 snippets, 21 parts   ok
ha 1.2.1   test data up to 1.2.1: customer, order_status, … ok
ha 1.2.1   start: 1.2.1 no longer works                     FAILED
  ✗ 20260914-0900-order-note, part note-mandatory: an application of the release 1.2.1 no longer works after this part
      no-longer-empty: The column orders.note no longer takes an empty value. The application may write one.
    Instances of the release 1.2.1 run during the phase start. A part that takes from them
    what they use belongs in the phase finish: add "phase: finish" to it.

Not proven: 1 of 1 walk of a rolling upgrade failed.
```

With the part in the finish phase, the walk passes and says how long it took:

```text
ha 1.2.1   at 1.2.1: baseline 1.0.0, 9 snippets, 21 parts   ok
ha 1.2.1   test data up to 1.2.1: customer, order_status, … ok
ha 1.2.1   start: 0 snippets, 0 parts; 1.2.1 still works    ok
ha 1.2.1   start: the new version works; test data: orders  ok
ha 1.2.1   finish: 1 snippet, 1 part; A = finished          ok
ha 1.2.1   proven from 1.2.1 in 0.8 s                       ok
```

When the new version cannot work before the finish phase, the walk says why. Here a part that adds a column of `schema/` was put into the finish phase, and a mandatory column that `schema/` no longer has is dropped there with the plain form:

```text
ha 1.2.1   start: the new version does not work yet         FAILED
  ✗ schema/ does not fit the database after the phase start, in the walk from the release 1.2.1
      column-gone, column orders.gift: The column orders.gift is not there yet.
      new-mandatory-column, column orders.fax: The column orders.fax, which schema/ does not have, takes no empty value and has no default. An insert of the new version does not know the column.
  ✗ 20260914-0900-order-gift, the test row at 20260914-0900-order-gift.migql.yaml:14, table orders: the new version could not write this row before finish, in the walk from the release 1.2.1
      insert into "public"."orders" ("id", "customer_id", "note") values (...)
      ERROR: null value in column "fax" of relation "orders" violates not-null constraint
    Instances of the new version run from the phase start on, before the phase finish. What schema/ has must be there after start: a part that brings it is of the phase start.
    What only the older version has must not stop a write of the new one: a mandatory column that schema/ no longer has loses that rule in the phase start.
```

- The comparison is made after every part, not only at the end. A part that drops a column fails the proof even when a later part brings the column back: old instances run the whole time.
- The proof without phases still runs once, before the walks. It is the upgrade with the application stopped.
- The state of a release comes from the [release files](/docs/releases-and-branches/#what-a-release-keeps): its snippets in the text that was shipped, and its views, functions, procedures and triggers. A snippet that you changed afterwards runs in the walk as the release had it. A release file from before, which keeps neither, fails its walk and names `mig release <version> --at <revision>`.
- The script names the releases of the range. Its start phase refuses a database that is at another release, see [Running the two phases](#running-the-two-phases).
- Every walk costs time. With more releases in the range than `ha.max-releases`, 7 unless you set it, `mig test` warns and tells you to move the HA baseline.
- The baseline of the dumps cannot be newer than the HA baseline, because every walk starts there. `mig baseline` and `mig ha-baseline` refuse a move that would break this.
- The proof shows that the structure fits, and that the test rows of both versions are accepted. For a column under two names it relies on what keeps the two equal: [`column-rename`](#renaming-a-column) brings a trigger for it, and a list of cases proves that trigger on a real server. Two columns that you add and fill yourself are yours to keep equal.
- A row of `testdata-before` belongs to the moment before its snippet. A walk does not insert those of the later snippets: between the phases the database is at no such moment.

### Views and functions

An existing view or function is never changed in a project with rolling upgrades. It exists once, and the old version uses it while the upgrade runs. A change is a new view or function under a new name; the old one goes when no release uses it any more.

`mig release` records the name and a digest of the definition of every view and function in the release file. White space and comments do not change the digest. In the walk of a release, `mig test` checks that each of them is still as the release recorded it:

```text
ha 1.2.1   views and functions of 1.2.1: 1 changed           FAILED
  ✗ view v_order_totals has another definition than in the release 1.2.1
    In a project with rolling upgrades an existing view or function is not changed:
    instances of the release 1.2.1 use it while the upgrade runs.
    The change needs a new name: a new view or function next to the old one,
    which goes when no release uses it any more.
```

A release that was made without `ha.enabled` records no such digests. They follow from the views and functions that its release file keeps under `objects`, so this release is checked too. Only a release file of the older form, which keeps neither, is not checked, and `mig test` says so.

A view or function must not go for a time either. PostgreSQL refuses to drop a column, or to change its type, while a view or a function with a body in SQL uses it. Without rolling upgrades a run drops such an object before the part and creates it again at its end. With `ha.enabled` the application runs during that time, so `mig compile` refuses the part:

```text
migrations/20260615-0900-order-total-bigint.migql.yaml, part "widen-total": error: the views v_order_totals,
  v_top_customers go for a time: a run drops them before this part and creates them again at its end.
  In a rolling upgrade the application runs during the run and would miss them. Change the column in a way
  that leaves them, such as a new column next to the old one, or take them out of schema/ a release earlier.
  If no instance of a release without this snippet runs any more, move the HA baseline behind it:
  mig ha-baseline <release>.
```

The error is for the snippets that a rolling upgrade can run. A snippet that the HA baseline already has runs in no rolling upgrade: every database of one has it. For such a snippet the finding stays a warning. So a project that switches `ha.enabled` on is not stopped by what it shipped long ago.

`mig compile` sees the objects of `schema/`. A view that only the running release has is seen by the walk of that release, which reads from the ledger what the run took away:

```text
ha 1.2.1   start: views or functions go for a time           FAILED
  ✗ 20260615-0900-order-total-bigint, part widen-total: the views v_order_totals go before this part,
    in the walk from the release 1.2.1
    The application runs during the phase start and would miss them: a run brings back what schema/ has only at its end.
```

## Parts for the finish phase

A part that the old version cannot live with gets one more line:

```yaml
  - note-mandatory:
      phase: finish
      column-set-not-null: { table: orders, column: note }
```

It runs only in the finish phase, when the old version is gone. `mig make` writes this line itself when it generates such a part.

- The phases are for a project that says so in its project file: `ha: { enabled: true }` in `migace.yaml`. Without it, `phase: finish` is an error of the build, because every run does everything at once.
- A part without the line is of the phase `start`. You can also write `phase: start`.
- Inside one snippet the start parts come first. A start part behind a finish part is an error that names both.
- The phase is part of what a part is: moving a released part to the other phase counts as an [edit](/docs/fixing-mistakes/).

## Dropping a column

```yaml
  - drop-fax:
      do: alter table customer drop column fax
```

In a project with rolling upgrades this part needs no phase. MigQL splits it:

| Phase | What happens |
|---|---|
| Start | The column loses its mandatory rule. The new version, which does not know the column, can insert rows; the old version still reads and writes it. |
| Finish | The column is dropped. |

Written with `phase: finish`, the part is the plain drop, all of it in the finish phase. That is right for a column that may be empty or has a default. For a mandatory column without a default the proof fails, as shown above: the new version cannot insert before finish.

## Renaming a column

The bookshop wants `customer.email` instead of `customer.mail`. A plain rename would break version 1.2.0 while it is still running. In MigQL it is still one statement:

```yaml
# migrations/20260907-1000-customer-email.migql.yaml
migration: 20260907-1000-customer-email
uid: 01JH5P2R4T6V8X0Z2B4D6F8H0K
doc: The e-mail column is renamed from mail to email

parts:
  - rename-mail:
      column-rename: { table: customer, from: mail, to: email }
```

MIG-Ace splits it over the two phases:

| Phase | What happens |
|---|---|
| Start | The new column `email` is added, with the type of `mail`. A trigger of MIG-Ace keeps both in step: a write to `mail` by version 1.2.0 also arrives in `email`, and the other way round. The existing values are copied in portions. `email` becomes mandatory where `mail` is, and the unique constraints, foreign keys, check constraints and indexes of `mail` are made again on `email`. |
| Finish | The trigger is removed, the default moves to `email`, `mail` is dropped, and the constraints and indexes get the names that those of `mail` had. |

Version 1.3.0 of the application uses `email`. Version 1.2.0 keeps using `mail`. Both work until you finish. After the finish phase the table is what a plain rename leaves, so the same snippet serves a project with rolling upgrades and one without.

- **Both columns can be mandatory.** Each version inserts with its own column only, and the trigger fills the other one before the database checks the rule.
- **The trigger belongs to MIG-Ace.** Its name starts with the prefix of the ledger, `mig_sync_customer_mail`. It is in no `schema/`, the [list of your triggers](#triggers) does not know it, and no comparison reports it.
- **The proof knows the pair.** For the old version the new column is not a "mandatory column it does not know", and for the new version the old one is not.
- **Write it without a phase.** `column-rename` with `phase: finish` is an error of the build: the action is in both phases already.
- **What it cannot rename this way:** a column of the primary key, a column that a foreign key of another table refers to, an identity column, and a column that the database computes. The start phase stops at its first step and says so. Rename such a column with the application stopped, in a native part.
- **A change of a type** is not an action of its own yet. Add a column of the new type, fill it, and drop the old one in a later release; the proof tells you when a part is in the wrong phase.

What it costs, measured on PostgreSQL 14 with a table of a million rows, 111 MB, while another session wrote to the table all the time:

| Step | Time | What a write of the old version saw |
|---|---|---|
| The new column, the trigger | 14 ms | nothing |
| The copy of the values | 20 s | 63,000 writes got through; the longest waited 99 ms, for the portion that held its row |
| The mandatory rule | 0.2 s | nothing |
| The copies of a unique constraint and of an index | 1.5 s | writes waited for the whole 1.5 s: PostgreSQL builds an index under a lock that blocks writes |
| The finish phase | 50 ms | |

The table had twice its size afterwards, because the copy writes every row once; the space comes back with the next vacuum. Your own triggers on the table fire for every row that the copy writes.

## Running the two phases

```text
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main --phase start  --url ... migration-script-pg.sql
  ... roll out the new application version ...
$ java -cp migace-runner.jar:postgresql.jar org.openbrod.migace.Main --phase finish --url ... migration-script-pg.sql
```

- Until you run `finish`, you can go back to the old application version. The database still works with it.
- `finish` is the point of no return. Run it when you are sure that no old instance is left.
- An application that runs the script itself when it starts must pass the phase too, because several versions start during a rolling upgrade: `MigAce.forSchema(dataSource, "public").migrateStart()`. `finish` is never the job of an application at its start; a step of your deployment calls it, with `--phase finish` or `migrateFinish()`.
- Without a phase the script does everything in one run, as for an upgrade with the application stopped.
- In a cluster, `finish` first asks Kubernetes whether a pod of an older release is left, and stops if one is. See [Rolling upgrades in Kubernetes](/docs/kubernetes/).

The database knows how far an upgrade is, and the script refuses a step that is out of order:

| Call | Runs when the database is | Otherwise |
|---|---|---|
| `start` of release N | finished at a release that N names as compatible, or started at N already | It stops before the first part and says what the state is. Finish the upgrade before, or upgrade with the application stopped. |
| `finish` of release N | started at N | It stops and says that `start` of N has not run. |
| a run without a phase | in any state | It finishes what is pending and runs the rest. |

A call that finds its work done changes nothing, so several instances can ask for `start` at the same time: each part runs once.

Views, functions and triggers follow the same idea:

| | `start` | `finish` |
|---|---|---|
| A new view or function | created | |
| A view or function that changed | stays as the old version uses it | replaced |
| A view, function or trigger that `schema/` no longer has | stays | dropped, before the finish parts run: it may use a column that one of them drops |
| A trigger that changed | replaced | |
| A trigger with the comment `-- @migace phase finish` above it | stays | replaced |

A view or function that changes is therefore old during the whole rollout. If the new version needs the new behaviour at once, give it a new name. See [Views, functions and triggers](/docs/views-functions-triggers/).

## The application check

The database records how far the upgrade is, and the [start-up check](/docs/running-migrations/#the-check-at-application-start) of each version reads it.

| State of the database | Version 1.2.0 | Version 1.3.0 |
|---|---|---|
| finished at 1.2.0 | starts | does not start |
| `start` of 1.3.0 is running, or a part of it failed | starts | does not start; its message names the snippet and the part |
| started at 1.3.0 | starts | starts |
| `finish` of 1.3.0 has begun | does not start | starts |
| finished at 1.3.0 | does not start | starts |

So an instance of the old version that restarts during the rollout still comes up, and none can come up behind the back of `finish`.

## Triggers

MIG-Ace cannot prove that a changed trigger is compatible. It relies on you, and it recommends to have no triggers. A changed trigger is replaced in the start phase; with the comment `-- @migace phase finish` above it, in the finish phase. The comment above anything that is no trigger is an error.

With `ha.enabled`, MIG-Ace looks at every trigger in `schema/` and reports each one that you have not accepted:

```text
$ mig compile
schema/120-functions.sql:12:1: warning: the trigger trg_order_item_total on order_item is not on the list
ha.triggers.allowed. A trigger exists once and fires for the writes of the old and of the new instances alike,
so no proof shows that it is right for both during a rolling upgrade.
```

| Setting | Type | Default | Meaning |
|---|---|---|---|
| `ha.triggers.track` | `true` or `false` | `true` | MIG-Ace looks at every trigger in `schema/`. |
| `ha.triggers.allowed` | list of names | empty | The triggers you have looked at and accept. They are not reported. |
| `ha.triggers.unknown` | `ignore`, `warning`, `error` | `warning` | How a trigger that is not on the list is reported by `mig compile` and `mig test`. `error` fails them. |

A name on the list that no trigger has is a warning: perhaps the trigger was renamed, and the new one has not been looked at.

**Why a trigger can break a rolling upgrade.**

- A trigger exists once. It fires for the writes of the old and of the new instances alike, and cannot exist in two versions side by side as a view or function can.
- Its change takes effect at one moment for all instances, not with the version of the application that expects it.
- Replaced in the start phase, the new logic meets rows written by old instances that know nothing of new columns. Replaced in the finish phase, the old logic meets the writes of new instances until then.
- No comparison of schemas shows whether its body is right for both. Only you know.

**Other reasons against triggers and business logic in the database.**

- The effect is hidden: nothing in the code of the application shows that a write does more than it says.
- The logic lives in two places and two languages, and the tests of the application do not cover the half in the database.
- Hibernate does not see what a trigger changed. An entity in memory is stale until it is read again.
- Data migrations and bulk writes fire triggers row by row: slow, and with effects the migration did not ask for.
- Triggers that fire other triggers, and their order, are hard to follow and to debug.
- The code is bound to one database product and is released apart from the application.

A trigger can still be the right tool, for example an audit record that must not depend on the application, or a rule for several applications on one schema. The list of allowed triggers is for these.

## Locks: the second thing that stops a shop

A schema statement locks its table while it runs. Most statements finish in milliseconds. A few take as long as the table is large, and during that time nobody can read or write the table.

MIG-Ace handles the common cases for you:

| You write | What MIG-Ace runs |
|---|---|
| `alter column … set not null` | A sequence of steps that checks the rows without blocking readers and writers. |
| `add constraint … foreign key` | Adds the constraint first and validates the existing rows afterwards. |
| `create index concurrently …` | Builds the index while the table stays usable. |
| Any schema statement | Waits only briefly for its lock and tries again, instead of making other users queue behind it. |

For statements it cannot make safe, it warns you in the build:

```text
$ mig test
locks
  ! 20260914-1100-item-price, part widen
    "alter table order_item alter column price_cents type bigint"
    rewrites the whole table and blocks it meanwhile.
    Measured on release 1.2.0: 4.1 s for 2.4 million rows.
```

The duration is measured on your baseline, not guessed.

## When downtime is the right choice

Some changes are not worth the effort of doing them online. Say so in the snippet:

```yaml
migration: 20260914-1100-item-price
uid: 01JH7R9T1V3X5Z7B9D1F3H5K7M
requires-downtime: true
```

The script runs such a snippet only when started with `--maintenance`, and only when no application instance is connected.
