---
type: finding
date: 2027-01-01
commit: 22c694d
spec: M7.40-AC-09, T10
severity: disturbs a running application
status: in a spec
---

# With two users the application cannot read the large objects that the upgrade wrote, and the upgrade cannot read those of the application

## What I did

The conversion that `mig make` proposes since M7.40-AC-09, in a database with two users, set up as the page *Rights* says: `shop_owner` migrates, `shop_app` is the user of the application, and the default privileges of `shop_owner` give `shop_app` its rights on tables and sequences. Two changes, each with the `todo` taken away, as it says for a column of large objects:

- `notes varchar(200)` becomes `oid`, with `lo_from_bytea`;
- `notes oid` becomes `varchar(200)`, with `lo_get`.

## What I expected, and why

*Rights*: "The user that migrates and the user of the application can be the same one. Both ways are supported." And: "Give them once, as default privileges of the user that migrates."

## What I saw

Both are proven. Then:

| Change | The upgrade | The application afterwards |
|---|---|---|
| a text becomes a large object | goes through | `permission denied for large object 16606`, for a row that the upgrade converted |
| a large object becomes a text | stops: `part customer-change-type-notes: FAILED: permission denied for large object 16762` | was not reached |

The first is the worse one: nothing says a word until the application reads an old row.

## How often

Every time with two users, on PostgreSQL 18, with the runner. With one user all four conversions of T10 are right, 2,583 values each.

## What I think the cause is

A large object has an owner and rights of its own, apart from the table whose column holds its number. The one who makes it owns it. The privileges on tables do not reach it. The proof runs as one user and cannot see this.

What helped, each played:

| Change | Way |
|---|---|
| to a large object | after the upgrade, `grant select, update on large object … to shop_app` for each number in the column |
| to a large object, PostgreSQL 18 | before the upgrade, `alter default privileges for role shop_owner grant select, update on large objects to shop_app` |
| to a text | before the upgrade, `grant shop_app to shop_owner` |

The name of the application's user is known only to the host, so the part cannot do this by itself. The `todo` and *Rights* could say it. Neither names large objects and their rights now.

## The scenario as data

`RUNNER=<migace-runner> MIG=<mig.mjs> node tests/field/stories/lob-rights.mjs`: the first two stories are the finding, the other three the ways.
