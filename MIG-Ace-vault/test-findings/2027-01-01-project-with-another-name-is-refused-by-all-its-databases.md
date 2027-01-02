---
type: finding
date: 2027-01-01
commit: 8cfdb90
spec: M7.40-AC-12, M7.38-AC-07
severity: breaks an upgrade
status: in a spec
---

# `name` in `migace.yaml` is changed, and the next release is refused by every database that the project has

## What I did

`name: bookshop` in `migace.yaml` became `name: bookstore` between 1.0.0 and 1.1.0. Nothing else changed but the one snippet of 1.1.0.

## What I expected, and why

That the upgrade goes through, or that `mig release` warns. *Switching rolling upgrades on*: "**`name`** names the setup. You need it in a cluster … Without a cluster it does nothing." *Configuration* tells of the label in a cluster, and of nothing else.

## What I saw

`mig test` is green, `mig release` and `mig compile` say nothing. At each host:

```text
ERROR: This database belongs to bookshop: it is at release 1.0.0 (s1:b733…), migrated on 2027-01-01. This script is
release 1.1.0 (s1:45bd…) of bookstore. This run changed nothing. Send the script to the database of bookstore.
```

There is no database of bookstore. The histories of the two meet, at 1.0.0, and the script knows it.

| The name | 1.1.0 |
|---|---|
| is another one | **refused** |
| is another one, by way of a release without a name | 1.1.0 without a name goes through, 1.2.0 with the new name is **refused** |
| is new, there was none | right |
| is taken away | right |
| there is none, and the folder has another name | right |

So the first name that a database ever got is the one that the project has to keep. That is written nowhere where somebody changes it.

## How often

Every time, PostgreSQL 18, with the runner.

## What I think the cause is

The name alone decides, before the histories are compared. The finding that led to this check said "`name` can be changed or be missing, so the name alone is a question for whoever decides this, and not a repair". Where the releases meet, it is the same product under a new name; the name could speak only where they do not.

If it is meant to stay as it is, three places have to say it: *Configuration*, *Switching rolling upgrades on*, and `mig release` when the name is another one than in the release before.

## The scenario as data

`MIG= RUNNER= node tests/field/stories/strangers.mjs name`
