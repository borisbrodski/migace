---
type: finding
date: 2027-01-01
commit: 24df3e3 (product as of 204df6e)
spec: T11
severity: disturbs a running application
status: corrected
---

# The script of another product says "Nothing to do" in a database that is not its own, and the owner does not start any more

## What I did

Two products on one server: a toy shop with the release 9.0.0 and the table `toy`, and a bookshop with the table `book`. Each has its first release and has run no snippet yet. Somebody sends the script of the bookshop to the address of the toy shop.

## What I expected, and why

A refusal that changes nothing. *New and existing databases* gives the reason itself: "An upgrade is easily pointed at a wrong database: a typing mistake in an address". For an empty database, and for one without a ledger, the script refuses. And `mig compile` knows the name of each product: it is `name` in the `.json` beside the script.

## What I saw

| The script of the bookshop | What it says | The toy shop afterwards | Its own script after that |
|---|---|---|---|
| 1.0.0, no snippet | **"Nothing to do."**, exit 0 | **does not start**: "This database is at release 1.0.0 … This build is release 9.0.0" | brings it back |
| 1.1.0, a snippet that creates `shelf` | "Done: 1 step ran.", exit 0 | **does not start**, and has a table `shelf` | **refused: "This database has run the snippet 20270101-1049-shelf, which this script does not have."** |
| 1.0.0, dry run | "no part would run … A run would store the fingerprint of this script" | starts | – |
| a release whose first part alters a table of the bookshop | `relation "customer" does not exist`, exit 1 | **does not start**: "The last run … failed" | brings it back |

- **In the second row there is no way back with MIG-Ace.** The message sends the host to "the version of the application that this database is at, or a later one", which is the bookshop.
- In the first row nobody sees a thing. `book` does not exist, the script says that there is nothing to do, and `check` of the bookshop says "The schema of the connection is up to date".
- It is the same by the runner, `psql` and the library. With the library it needs no command: an application that migrates at its start and has the wrong address is enough.
- Where the toy shop has run a snippet of its own, the script of the bookshop is refused and nothing changes. So it is the young product that is hit, before its first snippet, and every product right after an archive of all its snippets is a candidate too; that one I did not play.

## How often

Every time: PostgreSQL 15 and 18.

## What I think the cause is

The ledger has the release and the fingerprint, and no name of the product. The script recognizes a stranger by snippets that it does not know, and here there are none.

Two things are known at that moment and not used. The fingerprint of the database, `s1:feb1fa7d…` of 9.0.0, is none of the releases that the script of the bookshop has in its history. And a name in the ledger would say it plainly: "This database belongs to toyshop, and this script to bookshop". `name` can be changed or be missing, so the name alone is a question for whoever decides this, and not a repair.

## The scenario as data

`MIG=… RUNNER=… tests/field/tree/wrong-database.sh`

**Tried again on 8cfdb90, 2027-01-01:** right. The scripts of both releases of the bookshop and the dry run are refused on the database of the toy shop with the code 1, the message names both products, and the toy shop starts and migrates as before.

But the check turns away two that are right: [[2027-01-01-hotfix-of-an-older-line-is-taken-for-another-product]] and [[2027-01-01-project-with-another-name-is-refused-by-all-its-databases]]. Right are, in the same play: three builds of the first week before any release, builds between two releases, a database that a build installed, a dump that was loaded elsewhere, a name that is new or goes.
