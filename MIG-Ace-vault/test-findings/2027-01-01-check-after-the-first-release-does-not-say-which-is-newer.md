---
type: finding
date: 2027-01-01
commit: 6687ce2 (product as of c956427)
spec: T12
severity: misleads
status: corrected
---

# On a database at the first release, `check` does not say that the application is newer

## What I did

A project with two releases, 1.0.0 and 1.1.0. A database gets 1.0.0 with `migrate --install`. Then `check` with the files of 1.1.0, which is what an application of 1.1.0 asks at its start.

## What I expected, and why

*What a message means*: "This database is at release 1.0.0 (…), migrated on …. This build is release 1.1.0 (…), which is newer. Run the migration script of this build first." The other message is for two cases, neither of which is here: "the database was last migrated by a version of MIG-Ace that did not record its release, or one of the two is a build between two releases."

## What I saw

```text
The schema "public" is not at the state of this application: the database holds the fingerprint s1:1353…, and this build has s1:7f55…. Which of the two is the newer one, they do not say. If this build is newer, run its migration script first. If the database is newer, start the build that it was migrated with, or a later one.
```

`status` with the same two files knows it: "It is finished at 1.0.0", "The script is 1.1.0". After the upgrade, `check` with the files of 1.0.0 says "which is older", as it should.

## How often

Always on a database at the first release of a project. So each customer of a new application sees it at their first upgrade, which is when they know MIG-Ace least. From the second release on the right message comes.

## What I think the cause is

`mig_meta` has no row `releases` at the first release, because no older one is there to name. `MigAceCheck.anotherState` takes the missing row (`olderReleases == null`) for a ledger from before format 5. An empty row, or a look at `format`, would tell the two apart.

## The scenario as data

Any project with two releases; `migrate --install` with the first, `check` with the second.

**Tried again on a3dfa99, 2027-01-01:** corrected (53c4908). "This database is at release 1.0.0 (…). This build is release 1.1.0 (…), which is newer. Run the migration script of this build first." The other direction still says "which is older".
