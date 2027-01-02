---
type: finding
date: 2027-01-01
commit: 8cfdb90
spec: M7.40-AC-12, M7.38-AC-07
severity: breaks an upgrade
status: in a spec
---

# A database with a hotfix cannot take the next release of the main line: "this is the database of another product"

## What I did

The story of *Releases and branches*, step by step with git: 1.1.0 on the main branch. An index is written there and brought to the branch `line-1.1` with `git cherry-pick`, and 1.1.1 is built from it. The main branch goes on with a column and builds 1.2.0, which has the same snippet with the same `uid`. The branch is merged back later, and 1.2.1 builds on both.

Harbour Books goes 1.1.0 → 1.1.1 → 1.2.0.

## What I expected, and why

That it goes through. The page: "Later, release 1.2.0 is built from the main branch. It contains the same snippet, and its file lists it too, with the same checksum." And: "A database always applies every snippet it has not run yet, in name order. That also works when a snippet is older than others that already ran, which is normal after a hotfix."

## What I saw

```text
ERROR: This database is at release 1.1.1 (s1:…), migrated on 2027-01-01. This script is release 1.2.0 (s1:…).
The histories of the two do not meet: the script knows no release 1.1.1, and the database does not name release 1.2.0
among the releases before its own. So this is the database of another product, or of a line of releases that this
script does not come from. This run changed nothing. …
```

| Step | |
|---|---|
| Harbour Books, 1.1.0 → 1.1.1 | right |
| Harbour Books, 1.1.1 → 1.2.0 | **refused** |
| Old Town Books, 1.1.0 → 1.2.0 | right |
| the branch is merged, 1.2.1 is `based-on: [ 1.1.1, 1.2.0 ]`; Harbour Books, 1.1.1 → 1.2.1 | right |

Nothing is changed in the refused run. But the host is told that the script is for somebody else, and there is no way with this release. The developers see nothing of it: `mig test` is green for 1.2.0, because the main branch does not know 1.1.1 yet, as the page says.

## How often

Every time: with the runner, with `psql`, and at `start` of a rolling upgrade, PostgreSQL 18. It needs a release of a branch that is not merged when the next release of the main line is built, which is the order that the page tells.

The same message is right for the toy shop, where it was made for: [[2027-01-01-script-of-another-product-says-nothing-to-do-and-locks-the-owner-out]].

## What I think the cause is

The check asks whether one of the two knows the release of the other. Two lines that part at 1.1.0 both answer no. But they meet: 1.1.0 is among the releases before 1.1.1 in the database, and among those before 1.2.0 in the script. Two products have no release in common at all.

## The scenario as data

`MIG= RUNNER= node tests/field/stories/strangers.mjs "the page"`; "a hotfix that the newer release does not know" is the same without git.
