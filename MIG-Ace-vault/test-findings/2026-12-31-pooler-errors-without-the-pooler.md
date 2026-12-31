---
type: finding
date: 2026-12-31
commit: b2cf7cb (built from c53057b; no file of the product differs)
spec: T6
severity: misleads
status: in a spec
---

# Behind a pooler in transaction mode, some runs end with an error that neither names the pooler nor stands in the manual

## What I did

PostgreSQL 18.7 and PgBouncer 1.26.2 in containers (Podman), the bookshop at 1.0.0, and two runs of the same script through a pool in transaction mode, 130 tries with pools of 1, 2 and 20 sessions, quiet and with `pgbench` through the same pool:

```sh
NAME=p2 POOL=2 REPLICAS=0 tests/field/poolers/scaled.sh up 18
NAME=p2 tests/field/poolers/runs-at-once.sh 2 transaction quiet 40 <runner> <script> examples/bookshop/baselines/1.0.0/1.0.0.sql
```

## What I expected, and why

"Which address a migration takes" lists what a run says behind such a pooler: the message of MIG-Ace, or PostgreSQL's own words about a function `pg_temp.migace_…` or a parameter `migace.…`. A host who searches the page for the error finds the cause.

## What I saw

Of the 260 runs, 47 ended well, 8 were still waiting after ten seconds, and 205 ended with an error: 94 with the message of MIG-Ace, 94 with one of the two errors that the page names, and **17 with an error that the page does not name**:

```text
20260525-1100-orders-ship-by, part fill-ship-by: ERROR: schema "pg_temp" does not exist      (8 times, at different places)
ERROR: zero-length delimited identifier at or near """"                                     (5 times)
ERROR: schema "" does not exist                                                             (4 times)
```

With `migrate --install` on an empty database, in an earlier series, two more, each seen once. These send the reader to the parameters of the script, which were right:

```text
ERROR: The parameter install is named in migace.parameters, and the setting migace.install has no value. Give it one, or take the name out of migace.parameters.
ERROR: The setting migace.install has a value, and migace.parameters does not name it. A run takes the parameters that migace.parameters names, separated by commas: add install there, or take the value away. […]
```

A label such as `install, schema/101-generated.sql:5` can stand before the first of them on a database that is not empty. It names the place in the script, but reads as if the run had tried to install.

## How often

17 of 260 runs. Which error comes depends on the moment.

**The long series of the same day** (two and five runs at once, 1,127 tries, 3,835 runs, 3,170 of them with an error): **634 with an error that the page does not name**, one failed run in five.

| Times | Error |
|---|---|
| 316 | `zero-length delimited identifier at or near """"` |
| 133 | `invalid input syntax for type bigint: ""` |
| 88 | `schema "pg_temp" does not exist` |
| 84 | `schema "" does not exist` |
| 11 | `null value in column "value" of relation "mig_meta" violates not-null constraint` |
| 2 | `invalid input syntax for type integer: ""` |

The fifth is a try to write an empty state into the ledger; only the rule of the column stopped it.

**After a killed run** (`killed-run.sh transaction random 20`): in 2 of 20 tries the next run, which had done nothing wrong, met the settings of the killed one in the pooled session and ended with a message that sends the host to the parameters:

```text
ERROR: The setting migace.phase has a value, and migace.parameters does not name it. A run takes the parameters that migace.parameters names, separated by commas: add phase there, or take the value away. […]
```

## What I think the cause is

The same as for the errors that the page names: a statement lands in a session without the settings and the functions of the run. `schema "pg_temp" does not exist` is what PostgreSQL says when that session has no temporary object at all. An empty setting gives the empty names. M7.30 would refuse most of these runs at their start; a run with `psql` still ends this way.

## The scenario as data

`tests/field/poolers/runs-at-once.sh` prints one line of JSON for each try, with both errors.
