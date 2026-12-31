---
type: spec
status: in work
---

# M7.31 An older script and a newer database

Two findings of the tester of 30 and 31 December, checked by the review; see the [journal](../journal/2026-12-31-the-last-round-of-the-first-tester.md). Small, and first in the order, because the first one damages a database without a word.

## An older script takes a newer database back

A database is at release 1.5.0. A script of 1.4.0 runs on it: an application of the older version that migrates at its start and comes up once more (a rollback, a pod that was not updated, an image pinned to an older tag), or a host with the wrong file. The script finds its parts done, replaces the views of 1.5.0 by its own, drops the views that only 1.5.0 has, stores its own fingerprint and release, and says "Done". The tester played it with the runner and with the Spring Boot sample: the older instance dropped a view of the newer release and started. No criterion forbade it. The check of M7.24 tells an older *build* that it is older; the *script* does not ask.

- **M7.31-AC-01** A run that would change a database first asks whether the database has been further than its script, and ends before it changes or stores anything when it has. Further means one of:
  - the database's record of the releases before it (M7.24-AC-11) names the release or the fingerprint of this script;
  - the ledger has a part done whose snippet this script does not know. For that the script carries the `uid` of every snippet it ever had, the archived ones too, as a list; a snippet of the ledger that is not in the list was run by a script of another line.
  The message names both releases with their fingerprints, says which is older, and says what to do: start the version of the application that the database is at, or a later one; MIG-Ace has no way back to an older release. Where the snippet is of another line, it says so: this database has run a snippet that this release does not have, which happens when a release of another branch was installed that was not merged into this one.
- **M7.31-AC-02** The same for the phases of a rolling upgrade, and for the objects of `schema/`: no view, function, procedure or trigger is replaced or dropped by a script that AC-01 refuses. `status`, `verify` and a dry run say the same in their first lines and end without the list of parts.
- **M7.31-AC-03** `migrateIfRequired()` of an older build on a newer database throws with that message and changes nothing; an application then does not start, as with `MigAceCheck`. The page for developers says so where it describes a rollback of an application: the database does not go back, so the older version starts only when the newer release is compatible with it (a rolling upgrade before `finish`), and then it checks and does not migrate.
- **M7.31-AC-04** In a rolling upgrade the older version of an application is meant to run on a database that the newer release has started. That stays: the start check of the older version passes there, by the compatible list. Only a *run* of the older script is refused. A test of the cluster: after `start` of the new release, a pod of the old release is deleted and comes back; with the way `init-container` its init container finds a database that has been further, changes nothing, ends well, and the pod serves. Say in the journal what "ends well" has to be for each of the three ways to run `start`, so that an old pod is not kept from starting by a refusal that is right.
- **M7.31-AC-05** Tests on a server: the two plays of the tester (two releases; two builds that differ in a view), each with the runner, with `psql` and with the library; and a database of another line. The scenarios of `tests/mistakes/` get "a rollback of the application".

## The check on a replica that is behind

- **M7.31-AC-06** The start check asks, in the one statement it may make, whether the server only reads (`pg_is_in_recovery()`). Where it does and the fingerprint of the database is not the one of the build, the message says so before anything else: this server is a replica; it may be behind its primary; the migration cannot run here; wait until it has caught up, or look at the primary. Where the server is a replica and the fingerprints agree, nothing changes. A test with a replica whose replay is paused.
