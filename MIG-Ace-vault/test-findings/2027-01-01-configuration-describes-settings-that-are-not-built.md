---
type: finding
date: 2027-01-01
commit: 4cb41ac (product as of d26ea15)
spec: T12
severity: stops a developer
status: in a spec
---

# *Configuration* describes six settings that are not built, and its example of `migace.yaml` stops every command

## What I did

I copied the first example of the page *Configuration*, "The project file", into `migace.yaml` of a project and ran `mig test`. Then I set every setting of the two tables once, in each place where the page allows it.

## What I expected, and why

That the example works: it is the first `migace.yaml` that the reference of this file shows. For something that is designed and not built, I expected a word on the page or in `status.md`, as `--adopt` has one there.

## What I saw

```text
mig test: migace.yaml:13: the setting "upgrade-from" is not built yet.
```

Every command stops so, with these settings:

| Setting | Where the page shows it |
|---|---|
| `upgrade-from` | the example, the table, "What may go where" |
| `reference-tables` | the example, the table; also *New and existing databases*, "Rows a new database needs" |
| `postgresql.binaries` | the example of the user file, and the one of `migace.local.yaml`. It has no row in the table. |
| `postgresql.server` | the table, "Where PostgreSQL comes from": "`postgresql.server` points MIG-Ace at a PostgreSQL server of your own" |
| `proxy` | the example of the user file, the table |
| `batch` | the table, "Which one wins" |

`status.md` lists "the project file `migace.yaml` and the sources of the settings" as built, and names none of the six.

`postgresql.server` weighs most after the example. The page offers it as the answer for a team whose production runs another major version than the one that MIG-Ace proves on. Such a team reads that there is a way, and plans with it. There is none today: the warning stays.

Smaller things on the same page:

- `postgresql.version` is "required". It is not: without it, `mig config` shows `18   default`.
- `baselines` has the default "none". It is `baselines/`.
- `postgresql.schema` exists, in `mig config` and in the list of settings that an error prints. The table does not have it.
- "`mig config` shows …": the printed lines are not the whole output, and hold `upgrade-from` and `batch`.
- `MIGACE_BATCH` stands in the table of variables as the usual way for CI. The commands ignore it without a word, while `batch: true` in a file stops them.

## What is right

The order of the places (option, variable, `migace.local.yaml`, `migace.yaml`, user file, default), the check of every value, a key refused in `migace.yaml`, a project setting refused in the user file and as a variable, and the warning about the other major version in `test`, `compile`, `make` and `config`.

## How often

Always.

## What I think the cause is

The page describes the design. The tool knows the names and says honestly that they are not built; the page does not.

## The scenario as data

```sh
mkdir migrations schema; echo 'create table book (id bigint primary key);' > schema/101.sql
# migace.yaml: the first example of the page, as printed
node $MIG test
```
