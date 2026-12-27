---
type: test-spec
status: open
---

# T4 Mistakes and repairs

## Goal

To find the mistake in a release, and the repair of it, that MIG-Ace handles wrongly: a repair that the proof calls good and that fails on a real database, an installation that ends between two states, a message that sends a host the wrong way.

## What exists

`tests/mistakes/` of the coder has nine stories as data and a page that says how to add one. Read them as examples of the form. Yours go under `tests/field/mistakes/`, in the same form where it fits, so that the review can move one over.

## The installations to play, for every story

One that never had the release with the mistake. One that had it and was lucky. One where the part failed. One where it failed and an administrator corrected the rows by hand and ran the script again. One where the administrator corrected something else than the team thinks. One that skipped the release. One where the upgrade failed twice, at two parts. One that is in the middle of a rolling upgrade when the repair arrives. Each with and without rolling upgrades, on a real PostgreSQL, the ones with rolling upgrades also on the cluster with load.

## Stories to start with

**Other mistakes than the nine.** A part that works on the test rows and takes an hour on a million. A part that is right and slow, and gets killed by a time limit of the host. A part that depends on the order of rows. A part that is right in one time zone. A data part that is not repeatable and ran half. A snippet that is right alone and wrong after another one that was merged late. A view that is right and whose replacement breaks a report of the host. A release whose `schema/` and snippets disagree in a way the proof did not see: try to make one.

**Repairs that are themselves wrong.** The repair fixes the part and not the rows it already damaged. The repair edits the part without `changed`. The repair retires the part and forgets what later parts needed from it. The repair has a `when` that is true in the wrong installations. The repair is right for the broken installations and breaks the lucky ones. Two repairs of the same part in two releases. A repair that is taken back in the next release.

**Hands in the ledger.** An administrator deletes the row of the failed part, marks it as done by hand, runs a statement of the part by hand and then the script, restores a backup of the day before and runs the newest script, copies production to a test system and upgrades the copy.

For each: what does `mig test` of the team say before the release, what does the runner say on each installation, where does each end, and does every message tell the person in front of it what to do next?

## What to write down

The table of stories against installations. Every finding. And the stories for which MIG-Ace did exactly the right thing, in one line each: they are the best candidates for tests.
