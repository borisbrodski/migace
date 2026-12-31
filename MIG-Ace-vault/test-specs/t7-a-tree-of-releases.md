---
type: test-spec
status: open
---

# T7 A tree of releases, many installations, all of it under load

Asked for by the owner on 31 December 2026. T3 upgrades one application between two releases. This spec is what a product meets after two years: several lines of releases that are maintained side by side, merges from the older lines into the newer, tens of installations that each move through the versions in their own way, every move a rolling upgrade, and clients of the old and of the new version that never stop using the very tables, columns and views that change.

## The project

A copy of the bookshop in a git repository of its own, made by a script under `tests/field/tree/`, so that it can be made again from nothing and grown further.

- **Three lines:** the branches `1.x`, `2.x` and `3.x`, each with three or four releases (`1.0.0` … `1.3.0`, `2.0.0` … `2.3.0`, `3.0.0` … `3.2.0`), with rolling upgrades switched on.
- **Every commit changes the schema,** once, twice or more: a column added, dropped, renamed, widened; a mandatory rule, a default, a check constraint, a unique constraint, a foreign key, an index; a table added, dropped, split, joined; a view changed, a view under a new name, a function, a trigger; a data part in portions; a part with a `when`. Every kind of change that MigQL has and that `mig make` writes should stand in the tree at least twice, on a small table and on a table of a million rows.
- **Merges go from the lower line into the higher,** as a team does it: a correction of `1.x` is merged into `2.x` and from there into `3.x`. Some merges are clean, some touch the same table on both sides, some bring a snippet whose time stamp sorts before snippets that the higher line has released already. At least one correction exists in `1.x` and is **not** merged into `2.x` when `2.1.0` is released, and is merged before `2.2.0`.
- **Every release is made as a team makes it:** `mig make`, the author's edits where a `todo` asks, `mig test`, `mig release` with `ha-relevant`, the HA baseline moved now and then with `mig ha-baseline`, old snippets archived with `mig archive` once on each line. Keep the artifacts of every release: the script, its fingerprint file, the description of the schema when it exists, and an image of the application of that release.
- Whatever MIG-Ace says while the tree is built that a developer would not expect is a finding of its own: a merge that `mig test` accepts and a server refuses, a proof that passes on one line and fails after the merge, a message that does not help.

## The application of a release

The Spring Boot sample knows one schema. For a tree with forty states of the schema, make a small **mock application** that is generated for each release from its `schema/` (or from the description of the schema, when `mig compile` writes one): a program that, at a rate you set, inserts a row into every table with every column, updates every column, reads every view, calls every function, and records every request with its time, its duration and its result, as the load program of T1 does. It carries the name of its release, makes the start check of MIG-Ace before it begins (`migace-runner check`, or the library), and stops serving when the check refuses, as a real application would. It talks to the database as an application does: through the pooler. In the cluster it is a container with the runner as its init container.

So the client of release 2.1.0 keeps writing the column that 2.2.0 renames, and the client of 2.2.0 writes the new one, both at the same time, between `start` and `finish`.

## The installations

Thirty or more, each a database of its own with its own rows (the small variant for most, the grown one for five), each with its own way through the tree. Among them, at least:

- one that takes every release of one line in order;
- one that jumps from the first release of a line to its last;
- one for each change of line: `1.3.0` to `2.x`, `2.3.0` to `3.x`, and `1.x` straight to `3.x`;
- one that tries to go from `1.x` with the unmerged correction to `2.1.0`, which lacks it. MIG-Ace has to refuse this with a message that names the snippet and the reason (M7.31); and to `2.2.0`, which has it, it has to work;
- one that tries to go back to an older release, and one whose application is rolled back to the older version between `start` and `finish`, and after `finish`;
- one that stays between `start` and `finish` for a long time while the next release is already started on others;
- one whose `start` fails on its rows (make rows that a part cannot take), is repaired by a later release, and goes on;
- one that an administrator changed by hand between two upgrades (an index added, an index dropped, a view of their own);
- one behind PgBouncer in transaction mode with the migration on the direct address, one where the migration wrongly takes the pooler's address;
- five in the cluster with the chart, the others moved by a host with `migace-runner start` and `finish` while their mock applications run as processes. Say in the table which is which.

## What holds for every move

Each move is a rolling upgrade under load: the clients of the old release run before and during `start` and until the old version is taken away; the clients of the new release start after `start`; `finish` runs when the old ones are gone. For every move, check and write down:

1. **The clients of the old release** had no failed request from before `start` until they were stopped, and none waited longer than the limits of T3.
2. **The clients of the new release** had no failed request from their start on.
3. **Both wrote and read the same rows** where a column or a table has two forms for a time: what the old client wrote into the old column, the new client reads in the new one, and the other way round. Check it with rows that each side writes with a mark of its own.
4. **After `finish`** the schema is the one that the release installs fresh, and the rows that no part meant to change are unchanged (counts, and a checksum of every column that the move did not touch).
5. **Whatever way an installation came,** two installations at the same release have the same schema.
6. **The ledger** tells the story that happened: which release when, which run, no run that changed the database at the same time as another.
7. **Every refusal** (a move that is not allowed, a `finish` with old pods running, an older script on a newer database) names its cause and what to do.

A move in which one of the seven does not hold is a finding, with the two releases, the path of the installation, the seed of its rows and the record of the clients around the moment.

## What to write down

The tree as a picture in text (the releases, the merges, what each commit changed). A table of the installations with their paths. For every move one line with the numbers. And at the end of a round, for the owner: which kinds of change in which kind of move never made a client fail, which did, and which MIG-Ace refused.
